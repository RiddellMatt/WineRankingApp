-- Issue #608: limit wines.photo_urls to our own Supabase storage, as #366 did
-- for profile photos (20261222_profiles_avatar_url_own_storage.sql).
--
-- Every entry must be a public address in the wine-photos bucket, exactly as
-- persistWinePhotos (src/lib/winePhotos.ts) writes it:
--   https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/wine-photos/<user id>/<wine id>/<photo id>.jpg
-- An empty list is fine; a null entry is not.
--
-- Unlike #366, the first folder does not have to be the row owner's: bringing a
-- guest's wines into an account, and importing a Decanti export made under
-- another account, both save addresses in the earlier account's folder.
--
-- The project ref is pinned on purpose, as in #366, so on a branch or staging
-- database with a different ref, saving a wine photo is refused.
--
-- A CHECK can't hold a subquery, so the list is checked by an immutable
-- function. Whoever writes a wine runs it, so signed-in users may execute it.
--
-- Existing rows: this changes and deletes none. On 2026-12-26 production had 54
-- wines, 5 photo addresses and 0 rows that don't meet the rule. Count again
-- right before applying (read-only, expected 0). If it isn't 0, don't apply:
-- VALIDATE would fail and, with the file run whole, nothing in it would be
-- applied. Tell Matt the count first.
--   select count(*) from public.wines
--   where exists (
--     select 1 from unnest(photo_urls) as photo(url)
--     where url is null or url !~ '^https://wqkllahjpusemdpznxfb\.supabase\.co/storage/v1/object/public/wine-photos/[0-9A-Fa-f-]{36}/[0-9A-Fa-f-]{36}/[0-9A-Fa-f-]{36}\.jpg$'
--   );
--
-- No app build is needed, and it can be applied before or after any of them.

alter table public.wines drop constraint if exists wines_photo_urls_own_storage;

create or replace function private.wine_photo_urls_in_own_storage(urls text[])
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(bool_and(
    url is not null
    and url ~ '^https://wqkllahjpusemdpznxfb\.supabase\.co/storage/v1/object/public/wine-photos/[0-9A-Fa-f-]{36}/[0-9A-Fa-f-]{36}/[0-9A-Fa-f-]{36}\.jpg$'
  ), true)
  from unnest(urls) as photo(url);
$$;

revoke all on function private.wine_photo_urls_in_own_storage(text[]) from public, anon;
grant execute on function private.wine_photo_urls_in_own_storage(text[]) to authenticated, service_role;

alter table public.wines add constraint wines_photo_urls_own_storage
  check (private.wine_photo_urls_in_own_storage(photo_urls)) not valid;

alter table public.wines validate constraint wines_photo_urls_own_storage;

-- To undo:
--   alter table public.wines drop constraint if exists wines_photo_urls_own_storage;
--   drop function if exists private.wine_photo_urls_in_own_storage(text[]);
