-- A daily training session can be made up of several watch uploads (for
-- example, warm-up, main set, and cool-down). Keep each activity row and link
-- multiple rows to one planned session.
alter table public.intervals_activities
  add column if not exists activity_order integer not null default 0,
  add column if not exists session_detached boolean not null default false;

alter table public.sessions
  add column if not exists max_hr_actual integer;

drop index if exists public.sessions_intervals_activity_id_uidx;

grant update (session_id, activity_order, session_detached)
  on public.intervals_activities to authenticated;

drop policy if exists intervals_activities_update_self on public.intervals_activities;
create policy intervals_activities_update_self on public.intervals_activities
  for update to authenticated
  using (profile_id = auth.uid())
  with check (
    profile_id = auth.uid()
    and (
      session_id is null
      or exists (
        select 1
        from public.sessions s
        join public.training_plans p on p.id = s.plan_id
        where s.id = intervals_activities.session_id
          and p.athlete_id = auth.uid()
      )
    )
  );

create or replace function public.refresh_session_from_intervals(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_km numeric;
  v_minutes numeric;
  v_avg_hr integer;
  v_max_hr integer;
  v_primary_id text;
  v_activity_ids jsonb;
  v_current_source text;
begin
  if p_session_id is null then return; end if;

  select count(*)::integer,
    round((coalesce(sum(distance_m), 0) / 1000.0)::numeric, 2),
    round((coalesce(sum(moving_time_s), 0) / 60.0)::numeric, 2),
    case when sum(moving_time_s) filter (where average_hr is not null and moving_time_s > 0) > 0
      then round(
        sum(average_hr::numeric * moving_time_s) filter (where average_hr is not null and moving_time_s > 0)
        / sum(moving_time_s) filter (where average_hr is not null and moving_time_s > 0)
      )::integer else null end,
    max(max_hr),
    (array_agg(provider_activity_id order by activity_order, start_date_local, provider_activity_id))[1],
    coalesce(jsonb_agg(provider_activity_id order by activity_order, start_date_local, provider_activity_id), '[]'::jsonb)
  into v_count, v_km, v_minutes, v_avg_hr, v_max_hr, v_primary_id, v_activity_ids
  from public.intervals_activities
  where session_id = p_session_id;

  select metrics_actual->>'source' into v_current_source
  from public.sessions where id = p_session_id;

  if v_count = 0 then
    update public.sessions set
      intervals_activity_id = null,
      distance_actual_km = case when v_current_source = 'Intervals.icu' then null else distance_actual_km end,
      duration_actual_min = case when v_current_source = 'Intervals.icu' then null else duration_actual_min end,
      avg_hr_actual = case when v_current_source = 'Intervals.icu' then null else avg_hr_actual end,
      max_hr_actual = case when v_current_source = 'Intervals.icu' then null else max_hr_actual end,
      status = case when v_current_source = 'Intervals.icu' and status = 'completado' then 'pendiente' else status end,
      completed_at = case when v_current_source = 'Intervals.icu' then null else completed_at end,
      metrics_actual = case when v_current_source = 'Intervals.icu' then '{}'::jsonb else metrics_actual end
    where id = p_session_id;
    return;
  end if;

  update public.sessions set
    status = 'completado',
    completed_at = coalesce(completed_at, now()),
    distance_actual_km = v_km,
    duration_actual_min = v_minutes,
    avg_hr_actual = v_avg_hr,
    max_hr_actual = v_max_hr,
    intervals_activity_id = v_primary_id,
    metrics_actual = jsonb_build_object(
      'source', 'Intervals.icu',
      'activity_count', v_count,
      'provider_activity_ids', v_activity_ids
    )
  where id = p_session_id;
end;
$$;

revoke all on function public.refresh_session_from_intervals(uuid) from public, anon, authenticated;

create or replace function public.attach_intervals_activity_to_session()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date date;
  v_session_id uuid;
  v_running_discipline uuid;
  v_can_auto_attach boolean := false;
begin
  -- Updating the session_id from inside this trigger invokes it once more;
  -- the nested invocation must not start a second attachment pass.
  if pg_trigger_depth() > 1 then return new; end if;

  v_session_id := new.session_id;
  if tg_op = 'INSERT' then
    v_can_auto_attach := true;
  else
    v_can_auto_attach := old.session_id is null;
  end if;
  v_date := coalesce(
    new.activity_local_date,
    nullif(substr(new.raw_activity->>'start_date_local', 1, 10), '')::date,
    nullif(substr(new.raw_activity->>'start_date', 1, 10), '')::date,
    new.start_date_local::date
  );

  if new.session_detached is not true
    and new.session_id is null
    and v_can_auto_attach
    and coalesce(new.activity_type, '') ~* '(run|trail)'
    and v_date is not null then
    select id into v_running_discipline
    from public.disciplines where code = 'running' limit 1;

    if v_running_discipline is not null then
      select s.id into v_session_id
      from public.sessions s
      join public.training_plans p on p.id = s.plan_id
      where p.athlete_id = new.profile_id
        and p.status in ('active', 'completed')
        and s.session_date = v_date
        and s.discipline_id = v_running_discipline
        and s.status <> 'saltado'
      order by
        (s.intervals_activity_id = new.provider_activity_id) desc nulls last,
        (p.status = 'active') desc,
        case when s.km_estimated is null or new.distance_m is null then 999999
          else abs(s.km_estimated - (
            coalesce((
              select sum(ia.distance_m) / 1000.0
              from public.intervals_activities ia
              where ia.profile_id = new.profile_id and ia.session_id = s.id
            ), 0) + new.distance_m / 1000.0
          )) end,
        exists (
          select 1 from public.intervals_activities ia
          where ia.profile_id = new.profile_id and ia.session_id = s.id
        ) desc,
        (s.status = 'pendiente') desc,
        s.id
      limit 1;

      if v_session_id is not null then
        update public.intervals_activities
        set session_id = v_session_id
        where id = new.id;
        new.session_id := v_session_id;
      end if;
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if old.session_id is distinct from new.session_id then
      perform public.refresh_session_from_intervals(old.session_id);
    end if;
  end if;
  perform public.refresh_session_from_intervals(v_session_id);
  return new;
end;
$$;

drop trigger if exists intervals_activity_attach_session on public.intervals_activities;
create trigger intervals_activity_attach_session
after insert or update of activity_type, activity_name, start_date_local, activity_local_date,
  distance_m, moving_time_s, elapsed_time_s, average_hr, max_hr, raw_activity,
  session_id, activity_order, session_detached
on public.intervals_activities
for each row execute function public.attach_intervals_activity_to_session();

-- Re-run the matching pass for activities already imported. Existing manual
-- detachments are respected by the session_detached flag.
update public.intervals_activities
set activity_local_date = coalesce(activity_local_date, start_date_local::date)
where session_detached = false;
