-- Issue #828: a private place for the files of a report that we have to keep as
-- evidence, and what the hold-evidence function needs to read and keep it.
-- When and how it is used: docs/REPORTS.md.
--
-- Needs Matt's OK in chat before it is applied. Apply it before the merge, and
-- deploy hold-evidence straight after it. It depends on no migration still
-- waiting, no app build uses it, and it can be run twice.
--
-- It only adds: one private bucket and four functions that only the server key
-- can call. Three only read; evidence_disown clears the owner of files in the
-- new bucket, nothing else. No policy is added, so no app user, signed in or
-- not, can list, read, write or delete in the bucket. No limit on size or type
-- is set on it: a file that can't be copied would be lost as evidence.
--
-- Check, before (private empty, functions 0, policies 0) and after (private true,
-- functions 4, open_to_app_users 0, without_empty_path 0, policies 0):
--   select (select not public from storage.buckets where id = 'evidence') as private,
--     count(*) as functions,
--     count(*) filter (where has_function_privilege('anon', oid, 'execute')
--       or has_function_privilege('authenticated', oid, 'execute')) as open_to_app_users,
--     count(*) filter (where not prosecdef or proconfig is distinct from array['search_path=""']) as without_empty_path,
--     (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
--       and concat(qual, with_check) not like '%bucket_id = %') as policies
--   from pg_proc where pronamespace = 'public'::regnamespace
--     and proname in ('evidence_held', 'evidence_rows', 'evidence_files', 'evidence_disown');
-- `policies` counts storage rules that name no bucket: one of those would reach
-- this bucket too. Before applying, this must be true as well (evidence_disown needs it):
--   select has_table_privilege('postgres', 'storage.objects', 'update');
--
-- Tested in scripts/evidence-database.test.ts.

insert into storage.buckets (id, name, public)
values ('evidence', 'evidence', false)
on conflict (id) do update set public = false;

-- What is already held for a report, and whether the bucket is there and private.
create or replace function public.evidence_held(for_report uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'private', coalesce((select not b.public from storage.buckets b where b.id = 'evidence'), false),
    'names', coalesce((
      select jsonb_agg(o.name order by o.name collate "C")
      from storage.objects o
      -- Paths compare as bytes, as the storage index has them: '0' comes right after '/'.
      where o.bucket_id = 'evidence'
        and o.name collate "C" > for_report || '/' and o.name collate "C" < for_report || '0'
    ), '[]'::jsonb)
  );
$$;

-- The rows that belong with a report. One statement, so an account deleted
-- meanwhile is either all there or not there. `for_account` is the account an
-- earlier record names, for when the report itself is gone. `share_cards` are
-- cards other people made of the reported wine: their share rows come along.
create or replace function public.evidence_rows(for_report uuid, for_account uuid default null, share_cards text[] default '{}')
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'account_id', about.id,
    'report', (select to_jsonb(r) from public.user_reports r where r.id = for_report),
    'account', (select jsonb_build_object('email', u.email, 'created_at', u.created_at) from auth.users u where u.id = about.id),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = about.id),
    'wines', coalesce((select jsonb_agg(to_jsonb(w) order by w.id) from public.wines w where w.user_id = about.id), '[]'::jsonb),
    'wine_shares', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.id) from public.wine_shares s
      where s.user_id = about.id or s.image_path = any (share_cards)
    ), '[]'::jsonb),
    'top_list_shares', coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from public.top_list_shares l where l.user_id = about.id), '[]'::jsonb)
  )
  from (
    select coalesce((select r.target_user_id from public.user_reports r where r.id = for_report), for_account) as id
  ) about;
$$;

-- Every file in the account's own folders, however deep and however many, and
-- the files named in `paths` ('<bucket>/<path>', compared whole). `version` is
-- new each time a file is replaced.
create or replace function public.evidence_files(for_account uuid, paths text[] default '{}')
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'bucket', o.bucket_id,
    'path', o.name,
    'size', (o.metadata ->> 'size')::bigint,
    'type', o.metadata ->> 'mimetype',
    'version', coalesce(to_jsonb(o) ->> 'version', o.id || ' ' || o.updated_at),
    'created_at', o.created_at,
    'updated_at', o.updated_at
  ) order by o.bucket_id, o.name collate "C"), '[]'::jsonb)
  from storage.objects o
  where o.bucket_id in ('avatars', 'wine-photos', 'share-cards', 'ai-scan-uploads')
    and (
      (o.name collate "C" > for_account || '/' and o.name collate "C" < for_account || '0')
      or (o.bucket_id || '/' || o.name) = any (paths)
    );
$$;

-- An original moved into the bucket still has the account as its owner, and
-- Supabase says it won't delete an account that owns files. Says how many it changed.
create or replace function public.evidence_disown(for_report uuid)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with changed as (
    update storage.objects o set owner = null, owner_id = null
    where o.bucket_id = 'evidence'
      and o.name collate "C" > for_report || '/' and o.name collate "C" < for_report || '0'
      and (o.owner is not null or o.owner_id is not null)
    returning 1
  )
  select count(*)::integer from changed;
$$;

revoke all on function public.evidence_held(uuid) from public, anon, authenticated;
revoke all on function public.evidence_rows(uuid, uuid, text[]) from public, anon, authenticated;
revoke all on function public.evidence_files(uuid, text[]) from public, anon, authenticated;
revoke all on function public.evidence_disown(uuid) from public, anon, authenticated;
grant execute on function public.evidence_held(uuid) to service_role;
grant execute on function public.evidence_rows(uuid, uuid, text[]) to service_role;
grant execute on function public.evidence_files(uuid, text[]) to service_role;
grant execute on function public.evidence_disown(uuid) to service_role;

-- To undo (the bucket stays, with anything held in it: an empty one can be
-- deleted in the dashboard):
--   drop function if exists public.evidence_disown(uuid);
--   drop function if exists public.evidence_files(uuid, text[]);
--   drop function if exists public.evidence_rows(uuid, uuid, text[]);
--   drop function if exists public.evidence_held(uuid);
