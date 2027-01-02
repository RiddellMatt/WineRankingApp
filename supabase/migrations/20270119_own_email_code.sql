-- Issue #1136: a guest's code is checked against their own request first. Before the
-- app sends the code a guest typed to save their account by email, it asks this
-- function whether the code belongs to that guest's own request.
--
-- Needs Matt's OK in chat before it is applied. Apply it before the app build that
-- asks is given to anyone, and before "Confirm email" is switched on. It depends on no
-- migration still waiting, and it can be run twice. Older builds don't call it, and
-- with "Confirm email" off no build does, so applying it changes nothing for anyone.
--
-- What it adds:
--   * public.is_my_email_code(code): true or false, for the signed-in account only. It
--     changes nothing in auth.users. Signed-out callers are refused.
--   * private.email_code_tries: how often an account asked about its newest code. Five
--     tries for each code, then the answer is false until a new code is sent. One row
--     for each account, deleted with the account. No app role can read it.
--
-- It reads the code the way Supabase Auth stores it (supabase/auth v2.201.0,
-- internal/api/mail.go and internal/crypto): auth.users.email_change_token_new is the
-- hex SHA-224 of the new address followed by the code, with "pkce_" in front when the
-- app asked with PKCE, as ours does. If Auth ever stores it differently, every answer
-- is false: guests then can't save by email until this is changed, and nothing else
-- is affected.
--
-- Check, before and after (read-only). Before: functions 0, signed_in_only null,
-- tries_table false. After: functions 1, signed_in_only true, tries_table true. Both:
-- open_to_app_roles 0, auth_columns 4, codes_in_another_form 0. If one of those three
-- differs, stop: Auth doesn't store the code as described above.
--   select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'is_my_email_code') as functions,
--     (select has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')
--       from pg_proc p where p.oid = to_regprocedure('public.is_my_email_code(text)')) as signed_in_only,
--     to_regclass('private.email_code_tries') is not null as tries_table,
--     (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) as who, unnest(array['select', 'insert', 'update', 'delete']) as may
--       where has_table_privilege(who, to_regclass('private.email_code_tries'), may)) as open_to_app_roles,
--     (select count(*) from information_schema.columns where table_schema = 'auth' and table_name = 'users'
--       and column_name in ('is_anonymous', 'email_change', 'email_change_token_new', 'email_change_sent_at')) as auth_columns,
--     (select count(*) from auth.users where email_change_token_new <> '' and email_change_token_new !~ '^(pkce_)?[0-9a-f]{56}$') as codes_in_another_form;
--
-- Tested in scripts/own-email-code-database.test.ts, with calls at the same moment in
-- scripts/own-email-code-http.test.ts, and against a real Auth server in
-- scripts/own-email-code-auth.test.ts.
--
-- To undo ("Confirm email" off first: a build that asks can't save a guest by email without it):
--   drop function if exists public.is_my_email_code(text);
--   drop table if exists private.email_code_tries;
--   notify pgrst, 'reload schema';

create table if not exists private.email_code_tries (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- When the code these tries were for was sent: a new code starts them again.
  sent_at timestamptz not null,
  tries integer not null
);

alter table private.email_code_tries enable row level security;
revoke all on private.email_code_tries from public, anon, authenticated, service_role;

create or replace function public.is_my_email_code(code text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid constant uuid := auth.uid();
  mine record;
begin
  if uid is null then
    raise exception 'Sign in required.' using errcode = 'insufficient_privilege';
  end if;

  -- One at a time for each account, and before the code is read: a call that waited
  -- here sees the newest code, so it can't start the count of an older one again.
  perform pg_advisory_xact_lock(hashtextextended('is_my_email_code:' || uid, 0));

  select u.email_change as address, u.email_change_token_new as token, u.email_change_sent_at as sent_at
  into mine
  from auth.users u
  where u.id = uid;
  if code is null or coalesce(mine.address, '') = '' or coalesce(mine.token, '') = '' or mine.sent_at is null then
    return false;
  end if;

  -- Counted before the answer, right or wrong.
  insert into private.email_code_tries as t (user_id, sent_at, tries)
  values (uid, mine.sent_at, 1)
  on conflict (user_id) do update
    set sent_at = excluded.sent_at,
        tries = case when t.sent_at = excluded.sent_at then t.tries + 1 else 1 end
    where t.sent_at <> excluded.sent_at or t.tries < 5;
  if not found then
    return false;
  end if;

  return regexp_replace(mine.token, '^pkce_', '') = encode(sha224(convert_to(mine.address || code, 'UTF8')), 'hex');
end;
$$;

revoke all on function public.is_my_email_code(text) from public, anon, service_role;
grant execute on function public.is_my_email_code(text) to authenticated;

notify pgrst, 'reload schema';
