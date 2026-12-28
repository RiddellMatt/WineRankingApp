-- Issue #617: a new report in user_reports emails info@decantiwine.com, through
-- Resend, with its ID, its reason, its time and the number of reports in the
-- last 7 days. Nothing a person typed and no name is sent. What to do with a
-- report: docs/REPORTS.md.
--
-- Needs Matt's OK in chat before it is applied. The order is in
-- docs/owner-todo/open/2026-12-28-report-alert-617.md: he saves a Resend key with
-- sending access only in Supabase Vault, named report_alert_resend_key, then this
-- file is applied, then one test report is sent between the two test accounts.
--
-- This file adds one private function and one trigger. It never creates, changes
-- or prints the key. The table, its policies and its grants stay as they are.
-- The key is read each time an email is sent. With the key missing, or if the
-- call fails or has to wait more than a second for a lock, the report is saved
-- all the same and the database log gets a warning. pg_net sends after the report is saved, so the database can't see
-- whether Resend took the email: look at Resend's own log for that.
--
-- At most one email per 15-minute window of the clock (:00, :15, :30, :45): a
-- report sends one only if no earlier report is in its window. The next email's
-- count includes those that sent none.
--
-- It can be run twice, and it runs on a database without Vault or pg_net.
--
-- Checks, before applying (one row expected) and after. Never select
-- decrypted_secret here.
--   select name from vault.secrets where name = 'report_alert_resend_key';
--   select tgname, tgfoid::regproc, tgenabled from pg_trigger
--   where tgrelid = 'public.user_reports'::regclass and not tgisinternal;
--   select role, has_function_privilege(role, 'private.email_new_report()', 'execute') as runs_it,
--     has_table_privilege(role, 'vault.decrypted_secrets', 'select') as reads_vault
--   from unnest(array['anon', 'authenticated']) as role;
--
-- Tested in scripts/report-alert-database.test.ts.

create or replace function private.email_new_report()
returns trigger
language plpgsql
security definer
set search_path = ''
-- A lock held elsewhere (on pg_net's queue, say) would otherwise hold the insert
-- until the statement timeout, which "when others" below doesn't catch: the
-- report would be lost.
set lock_timeout = '1s'
as $$
declare
  report record;
  -- The start of this report's 15-minute window.
  since timestamptz := date_bin(interval '15 minutes', now(), timestamptz 'epoch');
  recent integer;
  resend_key text;
begin
  -- The app never sends a time. The server's own is what the email and the
  -- windows go by.
  update public.user_reports r set created_at = now()
  from added a
  where r.id = a.id and r.created_at <> now();

  begin
    select a.id, a.reason into report from added a order by a.id limit 1;
    if not found then
      return null;
    end if;

    -- Two reports at the same moment can't see each other, so only one of them
    -- gets this, one lock per window. It never waits: a report must not hang on
    -- another one.
    if not pg_try_advisory_xact_lock(hashtextextended('report_alert ' || extract(epoch from since), 0)) then
      return null;
    end if;

    if exists (
      select 1 from public.user_reports r
      where r.created_at >= since and r.created_at < since + interval '15 minutes'
        and not exists (select 1 from added a where a.id = r.id)
    ) then
      return null;
    end if;

    select decrypted_secret into resend_key
    from vault.decrypted_secrets
    where name = 'report_alert_resend_key';

    -- A pasted value can end in a line break.
    resend_key := btrim(resend_key, E' \t\r\n');
    if resend_key is null or resend_key = '' then
      raise warning 'No email about a new report: the Vault secret report_alert_resend_key is missing or empty';
      return null;
    end if;

    select count(*) into recent
    from public.user_reports r
    where r.created_at > now() - interval '7 days';

    perform net.http_post(
      url := 'https://api.resend.com/emails',
      body := jsonb_build_object(
        'from', 'Decanti reports <reports@decantiwine.com>',
        'to', 'info@decantiwine.com',
        -- reports@ only sends. An answer in the thread goes to the mailbox.
        'reply_to', 'info@decantiwine.com',
        -- One subject per report, so each gets its own thread.
        'subject', format('Decanti report %s', report.id),
        'text', format(
          E'Report ID: %s\nReason: %s\nTime: %s UTC\nReports in the last 7 days: %s',
          report.id,
          report.reason,
          to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI'),
          recent
        )
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || resend_key
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- Only the error code: the message could repeat what was sent.
    raise warning 'No email about a new report: error % while reading the Vault secret report_alert_resend_key or calling pg_net', sqlstate;
  end;
  return null;
end;
$$;

revoke all on function private.email_new_report() from public, anon, authenticated, service_role;

-- Once per insert, not per row, so several reports saved together send one email.
drop trigger if exists user_reports_email on public.user_reports;
create trigger user_reports_email
  after insert on public.user_reports
  referencing new table as added
  for each statement
  execute function private.email_new_report();

-- To undo:
--   drop trigger if exists user_reports_email on public.user_reports;
--   drop function if exists private.email_new_report();
