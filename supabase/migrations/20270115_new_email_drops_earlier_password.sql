-- Issue #1049: when a sign-up's email address is first confirmed, the account has
-- no password until one is set by someone who is signed in to it. The app sets the
-- one typed with the code right after it, or asks for one.
--
-- Needs Matt's OK in chat before it is applied. Apply it before "Confirm email" is
-- switched on, never after. While that setting is off it does nothing: no code is
-- sent, so confirmation_sent_at stays empty. It depends on no migration still
-- waiting, and it can be run twice.
--
-- How Supabase Auth writes the row (supabase/auth v2.201.0, internal/api and
-- internal/models/user.go). Each write names its own columns, so nothing puts the
-- password back after the trigger:
--   * Sign-up with the setting on: the row is made, then confirmation_sent_at is
--     set. The code, or a link, sets email_confirmed_at: the trigger acts here.
--   * Sign-up with the setting off: email_confirmed_at is set with no code sent.
--     The trigger doesn't act and the password stays.
--   * A "Forgot password?" code on an unconfirmed account: recent versions clear
--     the password themselves before they confirm; the trigger does for any other.
--   * Google or Apple on an unconfirmed account: Auth clears it itself.
--   * A guest who adds an email: email_change_sent_at is used, not
--     confirmation_sent_at, so the password they set as that guest stays.
--   * An account that is confirmed already: email_confirmed_at was not empty, so
--     nothing about it changes, whatever is written.
--
-- It can't stop a sign-in or a sign-up: it runs only in that one case, and then
-- only empties a column that may be empty, which Auth does too. It reads no table.
--
-- If "Confirm email" is ever switched off again, leave this in place. Someone who
-- never entered their code and then signs up again is signed in with no password,
-- and sets one with "Forgot password?".
--
-- Check, before and after (read-only). Before: triggers 0. After: triggers 1,
-- enabled true, callable_by_app 0. The last three are for any time before the
-- switch: nullable true, and waiting_for_a_code 0 on the day this was written.
--   select (select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'on_email_first_confirmed') as triggers,
--     (select tgenabled = 'O' from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'on_email_first_confirmed') as enabled,
--     (select count(*) from pg_proc p, unnest(array['anon', 'authenticated']) as who where p.pronamespace = 'private'::regnamespace
--       and p.proname = 'drop_password_before_email' and has_function_privilege(who, p.oid, 'execute')) as callable_by_app,
--     (select is_nullable = 'YES' from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password') as nullable,
--     (select count(*) from auth.users where email_confirmed_at is null and confirmation_sent_at is not null) as waiting_for_a_code;
--
-- Tested in scripts/first-confirmation-database.test.ts.

create or replace function private.drop_password_before_email()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  new.encrypted_password := null;
  return new;
end;
$$;

revoke all on function private.drop_password_before_email() from public, anon, authenticated;

create or replace trigger on_email_first_confirmed
  before update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null and old.confirmation_sent_at is not null)
  execute function private.drop_password_before_email();

-- To undo ("Confirm email" off first):
--   drop trigger if exists on_email_first_confirmed on auth.users;
--   drop function if exists private.drop_password_before_email();
