-- Shareable top-10 page (DEVELOPMENT_PLAN #34).
-- A share is a snapshot: the list as it stood when it was shared, so later
-- edits, deletions or a private profile never leak into an old link. Only the
-- bottle name, winery, vintage, type and score are stored, never notes,
-- places, photos or friends. The public page is rendered by the top-list edge
-- function with the service role; nobody reads this table directly.

create table if not exists public.top_list_shares (
  id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  referral_code text,
  title text not null check (char_length(title) between 1 and 80),
  items jsonb not null check (
    jsonb_typeof(items) = 'array'
    and jsonb_array_length(items) between 1 and 10
    and pg_column_size(items) <= 8192
  ),
  created_at timestamptz not null default now()
);

create index if not exists top_list_shares_user_idx on public.top_list_shares (user_id);

alter table public.top_list_shares enable row level security;

revoke all on public.top_list_shares from anon, authenticated;
grant select, insert on public.top_list_shares to authenticated;

drop policy if exists top_list_shares_select_own on public.top_list_shares;
create policy top_list_shares_select_own on public.top_list_shares
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists top_list_shares_insert_own on public.top_list_shares;
create policy top_list_shares_insert_own on public.top_list_shares
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);
