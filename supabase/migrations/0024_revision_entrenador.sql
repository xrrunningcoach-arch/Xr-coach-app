-- Record that an assigned coach has viewed a completed session without
-- requiring a star rating or written evaluation.
create table if not exists public.coach_session_reviews (
  session_id uuid not null references public.sessions(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  reviewed_at timestamptz not null default now(),
  primary key (session_id, coach_id)
);

create index if not exists coach_session_reviews_coach_reviewed_idx
  on public.coach_session_reviews (coach_id, reviewed_at desc);

alter table public.coach_session_reviews enable row level security;
revoke all on public.coach_session_reviews from anon, authenticated;
grant select, insert, update on public.coach_session_reviews to authenticated;

drop policy if exists coach_session_reviews_select_assigned on public.coach_session_reviews;
create policy coach_session_reviews_select_assigned
  on public.coach_session_reviews for select to authenticated
  using (coach_id = auth.uid() and public.my_session(session_id));

drop policy if exists coach_session_reviews_insert_assigned on public.coach_session_reviews;
create policy coach_session_reviews_insert_assigned
  on public.coach_session_reviews for insert to authenticated
  with check (coach_id = auth.uid() and public.my_session(session_id));

drop policy if exists coach_session_reviews_update_assigned on public.coach_session_reviews;
create policy coach_session_reviews_update_assigned
  on public.coach_session_reviews for update to authenticated
  using (coach_id = auth.uid() and public.my_session(session_id))
  with check (coach_id = auth.uid() and public.my_session(session_id));
