-- Per-device notification categories. Existing subscriptions get every category enabled.
alter table public.push_subscriptions
  add column if not exists notification_preferences jsonb not null default '{
    "workout_new": true,
    "workout_reminder": true,
    "activity_synced": true,
    "session_reviewed": true,
    "coach_feedback": true,
    "new_message": true,
    "workout_changed": true,
    "plan_updated": true,
    "appointment_reminder": true,
    "wellness_reminder": true,
    "sync_failed": true,
    "goal_reminder": true,
    "athlete_completed": true,
    "pending_review": true,
    "athlete_skipped": true,
    "athlete_wellness": true,
    "athlete_sync_failed": true,
    "athlete_goal_updated": true,
    "athlete_workout_changed": true,
    "community_updates": true
  }'::jsonb;

-- Prevent duplicate automated push notifications when Intervals webhooks are retried.
create table if not exists public.push_event_deliveries (
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null,
  event_key text not null,
  delivered_at timestamptz not null default now(),
  primary key (user_id, endpoint, event_key)
);

create table if not exists public.push_wellness_reminder_log (
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_date date not null,
  endpoint text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, session_date, endpoint)
);

create table if not exists public.push_goal_reminder_log (
  user_id uuid not null references public.profiles(id) on delete cascade,
  reminder_date date not null,
  goal_id text not null,
  endpoint text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, reminder_date, goal_id, endpoint)
);

alter table public.push_event_deliveries enable row level security;
alter table public.push_wellness_reminder_log enable row level security;
alter table public.push_goal_reminder_log enable row level security;
revoke all on public.push_event_deliveries from anon, authenticated;
revoke all on public.push_wellness_reminder_log from anon, authenticated;
revoke all on public.push_goal_reminder_log from anon, authenticated;
grant all on public.push_event_deliveries to service_role;
grant all on public.push_wellness_reminder_log to service_role;
grant all on public.push_goal_reminder_log to service_role;
