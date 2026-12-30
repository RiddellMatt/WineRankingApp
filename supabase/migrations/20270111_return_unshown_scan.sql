-- Issue #957: a free AI scan the app couldn't show doesn't count.
--
-- Needs Matt's OK in chat before it is applied. Apply it before the scan-menu and
-- scan-label functions that store the scan's id are deployed, and before the app
-- build that asks. Neither fails without it: a scan is then stored without its id,
-- and stays counted, as today.
--
-- What it does: the app makes a random id for each AI scan, and the scan functions
-- store it on the usage row (client_ref). When the app couldn't show the result, it
-- calls return_scan with that id. The row stops counting (counted = false) and gets
-- the time in returned_at. It answers:
--   returned  the scan no longer counts
--   already   it didn't count anyway: given back before, or released by the server
--   none      this account has no free scan with that id, whoever else might
--   cap       the account has had all its give-backs, so the scan stays counted
-- The cap is for good, across both tables: 2 for a guest, 5 for a saved account, as
-- GUEST_AI_SCANS and FREE_AI_SCANS in supabase/functions/_shared/scanQuota.ts. A
-- guest who saves the account keeps the same id, so what they had back still counts.
-- One id gives back one scan, however many rows carry it. The daily limits count
-- rows, not counted ones, so they don't change.
--
-- No policy or table grant changes: people can still only read their own rows, and
-- change none. It can be run twice.
--
-- Check, before and after (read-only). Expect 0, null before and 4, true after:
--   select (select count(*) from information_schema.columns
--       where table_schema = 'public' and table_name in ('menu_scan_usage', 'label_scan_usage')
--         and column_name in ('client_ref', 'returned_at')) as columns,
--     (select has_function_privilege('authenticated', p.oid, 'execute')
--         and not has_function_privilege('anon', p.oid, 'execute')
--       from pg_proc p where p.oid = to_regprocedure('public.return_scan(uuid)')) as signed_in_only;
--
-- Tested in scripts/return-scan-database.test.ts, and with calls at the same moment
-- in scripts/return-scan-http.test.ts.

alter table public.menu_scan_usage
  add column if not exists client_ref uuid,
  add column if not exists returned_at timestamptz;

alter table public.label_scan_usage
  add column if not exists client_ref uuid,
  add column if not exists returned_at timestamptz;

create or replace function public.return_scan(scan_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  scan record;
  given_back integer;
begin
  if uid is null then
    raise exception 'Sign in required.' using errcode = 'insufficient_privilege';
  end if;

  -- One at a time for each account, so the count below can't be passed.
  perform pg_advisory_xact_lock(hashtextextended('return_scan:' || uid, 0));

  -- The row given back, if this id has one; else the newest that still counts.
  select r.kind, r.id, r.counted into scan
  from (
    select 'menu' as kind, m.id, m.counted, m.returned_at, m.created_at
    from public.menu_scan_usage m
    where m.user_id = uid and m.client_ref = scan_id and m.free
    union all
    select 'label', l.id, l.counted, l.returned_at, l.created_at
    from public.label_scan_usage l
    where l.user_id = uid and l.client_ref = scan_id and l.free
  ) r
  order by (r.returned_at is not null) desc, r.counted desc, r.created_at desc
  limit 1;

  if not found then
    return 'none';
  end if;
  if not scan.counted then
    return 'already';
  end if;

  select (select count(*) from public.menu_scan_usage m where m.user_id = uid and m.returned_at is not null)
    + (select count(*) from public.label_scan_usage l where l.user_id = uid and l.returned_at is not null)
  into given_back;
  if given_back >= (case when private.user_is_anonymous(uid) then 2 else 5 end) then
    return 'cap';
  end if;

  -- "and counted": the server may have released it since.
  if scan.kind = 'menu' then
    update public.menu_scan_usage set counted = false, returned_at = now() where id = scan.id and counted;
  else
    update public.label_scan_usage set counted = false, returned_at = now() where id = scan.id and counted;
  end if;
  return case when found then 'returned' else 'already' end;
end;
$$;

-- Supabase lets everyone run a new function. Only signed-in people need this one.
revoke all on function public.return_scan(uuid) from public, anon, service_role;
grant execute on function public.return_scan(uuid) to authenticated;

notify pgrst, 'reload schema';

-- To undo. Scans already given back stay so. The columns can also stay: without them,
-- which scans were given back is forgotten, and so is each account's count of them.
--   drop function if exists public.return_scan(uuid);
--   alter table public.menu_scan_usage drop column if exists client_ref, drop column if exists returned_at;
--   alter table public.label_scan_usage drop column if exists client_ref, drop column if exists returned_at;
--   notify pgrst, 'reload schema';
