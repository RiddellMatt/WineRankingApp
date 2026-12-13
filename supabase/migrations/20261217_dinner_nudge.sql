-- Friday "Out to dinner?" push (DEVELOPMENT_PLAN #29).
-- Each device reports its time zone when it registers for push, so the hourly
-- job (send-dinner-nudges) can send at 6pm local time, once per Friday.
-- The cron job that calls the function is set up separately: its header holds
-- the push secret, which doesn't belong in the repo (see OWNER_TODO).

alter table public.push_device_tokens
  add column if not exists time_zone text,
  add column if not exists dinner_nudge_sent_on date;

alter table public.push_device_tokens
  drop constraint if exists push_device_tokens_time_zone_len;
alter table public.push_device_tokens
  add constraint push_device_tokens_time_zone_len check (time_zone is null or char_length(time_zone) <= 64);

-- The opted-in lookup filters profiles on this key.
create index if not exists profiles_dinner_nudge_idx
  on public.profiles ((push_notification_prefs->>'dinner_nudge'))
  where push_notification_prefs->>'dinner_nudge' = 'true';
