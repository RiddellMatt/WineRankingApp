-- ═══════════════════════════════════════════════════════════════════════════
-- Decanti — database upgrades (copy/paste into Supabase SQL Editor)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- HOW TO RUN:
--   1. Open Supabase Dashboard → SQL Editor → New query
--   2. Copy ALL of this file's contents and paste into the editor
--   3. Click Run
--
-- NOTE: Supabase cannot "load" files from your computer or GitHub.
--       You must paste the SQL text manually (or use Supabase CLI linked to
--       a local clone of this repo on branch cursor/supabase-auth-friends-29b9).
--
-- If you have NOT run any setup yet, run supabase/schema.sql first, then this.
-- Safe to run more than once, whole or one section at a time, before or after
-- the files in supabase/migrations: scripts/friend-profile-access.test.ts pastes
-- it after them and checks that no rule changes.
-- ═══════════════════════════════════════════════════════════════════════════


-- ── 1) Profiles, sign-up names and friend lookup ─────────────────────────
--
-- Nothing to paste. Who can read a profile, and how a friend is found, are in
-- supabase/migrations only: 20261226_friend_profiles_and_lookup_limit.sql and
-- 20261227_profiles_owner_only.sql (issue #593). Keep them out of this file.


-- ── 2) Profile photos (avatar_url + storage bucket) ──────────────────────

alter table public.profiles
  add column if not exists avatar_url text;

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

drop policy if exists avatars_select on storage.objects;
create policy avatars_select on storage.objects
  for select
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists avatars_insert on storage.objects;
create policy avatars_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects
  for update
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ── 3) AI menu scan (Pro flag + usage tracking) ──────────────────────────

alter table public.profiles
  add column if not exists is_pro boolean not null default false;

-- Owners may update their own row. The paid and earned columns (is_pro,
-- pro_until, bonus days and scans, referral and progress columns) are kept
-- out of reach by the profiles_protect_entitlements trigger in
-- supabase/migrations (20261123_referrals.sql, 20261128_paywall_referral.sql),
-- not by this policy, so apply those too. This file alone is not a complete
-- install. A WITH CHECK that reads profiles recurses (42P17). Issue #363.
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create table if not exists public.menu_scan_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists menu_scan_usage_user_created_idx
  on public.menu_scan_usage (user_id, created_at desc);

alter table public.menu_scan_usage enable row level security;

drop policy if exists menu_scan_usage_select on public.menu_scan_usage;
create policy menu_scan_usage_select on public.menu_scan_usage
  for select to authenticated
  using ((select auth.uid()) = user_id);


-- ── 3b) AI label scan usage tracking ─────────────────────────────────────

create table if not exists public.label_scan_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists label_scan_usage_user_created_idx
  on public.label_scan_usage (user_id, created_at desc);

alter table public.label_scan_usage enable row level security;

drop policy if exists label_scan_usage_select on public.label_scan_usage;
create policy label_scan_usage_select on public.label_scan_usage
  for select to authenticated
  using ((select auth.uid()) = user_id);


-- ── 3b-ii) AI scan photo uploads (Storage → Edge Function) ───────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ai-scan-uploads',
  'ai-scan-uploads',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists ai_scan_uploads_insert on storage.objects;
create policy ai_scan_uploads_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ai-scan-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists ai_scan_uploads_select_own on storage.objects;
create policy ai_scan_uploads_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ai-scan-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists ai_scan_uploads_delete_own on storage.objects;
create policy ai_scan_uploads_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'ai-scan-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ── 3b-iii) Tasting tags on wines ────────────────────────────────────────

alter table public.wines
  add column if not exists tasting_tags text[] not null default '{}';


-- ── 3c) Multi-dimensional ratings + ranking preference ───────────────────

alter table public.wines
  add column if not exists rating_enjoyment numeric,
  add column if not exists rating_value numeric,
  add column if not exists rating_buy_again numeric;

update public.wines
set rating_enjoyment = coalesce(rating_enjoyment, rating)
where rating_enjoyment is null;

alter table public.profiles
  add column if not exists ranking_preference text
  check (
    ranking_preference is null
    or ranking_preference in ('taste_first', 'balanced', 'value_first')
  );

-- ── 3d) Want-to-try wishlist status ───────────────────────────────────────

alter table public.wines
  add column if not exists status text not null default 'tried'
  check (status in ('tried', 'wishlist'));
