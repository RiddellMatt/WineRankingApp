-- Issues #694 and #618: the push trigger on notifications and the three timed
-- jobs read the push secret from Supabase Vault each time they call a function,
-- so their definitions hold no secret, and the trigger sends only what the
-- function checks.
--
-- Needs Matt's OK in chat before it is applied, with him there. The order, from
-- docs/owner-todo/open/2026-12-26-push-secret-from-vault-694.md:
--   1. Matt saves a new value in Vault, named push_dispatch_secret.
--   2. dispatch-notification-push is deployed from main with verify_jwt off.
--   3. This file is applied.
--   4. Matt sets the Edge Functions secret PUSH_DISPATCH_SECRET to the same value.
-- Pushes fail between 3 and 4 and are not sent again; the notice in the app stays.
-- Don't start near 08:30 or 17:00 UTC, or near five past the hour on a Friday or
-- Saturday (UTC), when a job runs.
--
-- This file never creates, changes or prints the Vault secret. With the secret
-- missing or empty, no call is made and the database log gets a warning.
--
-- Jobs are changed by name; their schedule, name and active state stay. A job
-- that isn't there is skipped with a notice, never created. It can be run twice,
-- and it runs on a database without Vault, pg_net or pg_cron.
--
-- The project's address is pinned, as in 20261222_profiles_avatar_url_own_storage.sql.
-- A copy of the database calls nothing unless someone saves the secret there.
--
-- Checks, before applying (one row expected) and after. They show no
-- definition; never select a trigger's definition or a job's command here.
--   select name from vault.secrets where name = 'push_dispatch_secret';
--   select tgname, tgfoid::regproc from pg_trigger
--   where tgrelid = 'public.notifications'::regclass and not tgisinternal;
--   select jobname, schedule, active,
--     command like 'select private.call_push_function(%' as reads_vault
--   from cron.job order by jobname;
--
-- Tested in scripts/push-secret-database.test.ts.

-- Runs with its caller's rights: the trigger function's below, or the job
-- owner's. Nobody but this function's owner may execute it.
create or replace function private.call_push_function(function_name text, payload jsonb, timeout_ms integer)
returns void
language plpgsql
set search_path = ''
as $$
declare
  push_secret text;
begin
  select decrypted_secret into push_secret
  from vault.decrypted_secrets
  where name = 'push_dispatch_secret';

  -- A pasted value can end in a line break; the functions trim theirs too.
  push_secret := btrim(push_secret, E' \t\r\n');
  if push_secret is null or push_secret = '' then
    raise warning 'No push call to %: the Vault secret push_dispatch_secret is missing or empty', function_name;
    return;
  end if;

  perform net.http_post(
    url := 'https://wqkllahjpusemdpznxfb.supabase.co/functions/v1/' || function_name,
    body := payload,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-dispatch-secret', push_secret
    ),
    timeout_milliseconds := timeout_ms
  );
exception when others then
  -- Only the error code: the message could repeat what was sent.
  raise warning 'No push call to %: error % while reading the Vault secret push_dispatch_secret or calling pg_net', function_name, sqlstate;
end;
$$;

revoke all on function private.call_push_function(text, jsonb, integer) from public, anon, authenticated, service_role;

create or replace function private.push_new_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The function reads the notice itself by id, so nothing else is sent.
  perform private.call_push_function(
    'dispatch-notification-push',
    jsonb_build_object(
      'type', TG_OP,
      'table', TG_TABLE_NAME,
      'schema', TG_TABLE_SCHEMA,
      'record', jsonb_build_object('id', NEW.id)
    ),
    5000
  );
  return null;
end;
$$;

revoke all on function private.push_new_notification() from public, anon, authenticated, service_role;

drop trigger if exists "notifications-push-dispatch" on public.notifications;
create trigger "notifications-push-dispatch"
  after insert on public.notifications
  for each row
  execute function private.push_new_notification();

do $$
declare
  wanted record;
  found_job bigint;
begin
  for wanted in
    select * from (values
      ('trial-reminders', 'send-trial-reminders', 10000),
      ('dinner-nudges', 'send-dinner-nudges', 10000),
      ('clean-scan-uploads', 'clean-scan-uploads', 60000)
    ) as jobs(job_name, function_name, timeout_ms)
  loop
    found_job := null;
    if to_regclass('cron.job') is not null then
      select jobid into found_job from cron.job where jobname = wanted.job_name;
    end if;
    if found_job is null then
      raise notice 'Skipped the job %: it is not in this database', wanted.job_name;
      continue;
    end if;
    perform cron.alter_job(
      job_id := found_job,
      command := format('select private.call_push_function(%L, ''{}''::jsonb, %s)', wanted.function_name, wanted.timeout_ms)
    );
  end loop;
end;
$$;

-- To undo, in an emergency only: it puts the secret back into the trigger and
-- the three jobs. If pushes fail with 401, first make the Vault secret
-- push_dispatch_secret and the Edge Functions secret PUSH_DISPATCH_SECRET the
-- same. Replace each <PUSH_DISPATCH_SECRET> by hand, and don't paste the filled
-- in text into a chat or a file. verify_jwt can stay off for
-- dispatch-notification-push: the function checks the secret itself.
--   drop trigger if exists "notifications-push-dispatch" on public.notifications;
--   create trigger "notifications-push-dispatch"
--     after insert on public.notifications
--     for each row
--     execute function supabase_functions.http_request(
--       'https://wqkllahjpusemdpznxfb.supabase.co/functions/v1/dispatch-notification-push',
--       'POST',
--       '{"Content-Type":"application/json","x-push-dispatch-secret":"<PUSH_DISPATCH_SECRET>"}',
--       '{}',
--       '5000'
--     );
--   select cron.alter_job(job_id := jobid, command := $job$select net.http_post(url:='https://wqkllahjpusemdpznxfb.supabase.co/functions/v1/send-trial-reminders', headers:='{"x-push-dispatch-secret":"<PUSH_DISPATCH_SECRET>"}'::jsonb, timeout_milliseconds:=10000)$job$)
--   from cron.job where jobname = 'trial-reminders';
--   select cron.alter_job(job_id := jobid, command := $job$select net.http_post(url:='https://wqkllahjpusemdpznxfb.supabase.co/functions/v1/send-dinner-nudges', headers:='{"x-push-dispatch-secret":"<PUSH_DISPATCH_SECRET>"}'::jsonb, timeout_milliseconds:=10000)$job$)
--   from cron.job where jobname = 'dinner-nudges';
--   select cron.alter_job(job_id := jobid, command := $job$select net.http_post(url:='https://wqkllahjpusemdpznxfb.supabase.co/functions/v1/clean-scan-uploads', headers:='{"x-push-dispatch-secret":"<PUSH_DISPATCH_SECRET>"}'::jsonb, timeout_milliseconds:=60000)$job$)
--   from cron.job where jobname = 'clean-scan-uploads';
--   drop function if exists private.push_new_notification();
--   drop function if exists private.call_push_function(text, jsonb, integer);
