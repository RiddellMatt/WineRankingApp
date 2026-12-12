-- Release hardening (docs/RELEASE_EVALUATION.md #5 and #9). Safe to run twice.

-- 1. Free scans across all accounts (#5). scan-menu and scan-label mark each
--    reservation by a free or guest account, and stop free scans for everyone
--    once FREE_SCAN_DAILY_CAP (default 400) are used in 24 hours.
alter table public.menu_scan_usage add column if not exists free boolean not null default false;
alter table public.label_scan_usage add column if not exists free boolean not null default false;
create index if not exists menu_scan_usage_free_created_idx
  on public.menu_scan_usage (created_at) where free;
create index if not exists label_scan_usage_free_created_idx
  on public.label_scan_usage (created_at) where free;

-- 2. RLS policies call auth.uid() and auth.jwt() once per query instead of
--    once per row (#9, Supabase advisor 0003_auth_rls_initplan). Rewrites every
--    public policy in place, so it also covers policies added by earlier
--    migrations that run before this one. A call already wrapped in a select
--    is left alone.
do $$
declare
  pol record;
  new_qual text;
  new_check text;
  stmt text;
begin
  for pol in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (qual ~ 'auth\.(uid|jwt)\(\)' or with_check ~ 'auth\.(uid|jwt)\(\)')
  loop
    new_qual := regexp_replace(pol.qual, '(?<!SELECT )auth\.(uid|jwt)\(\)', '(select auth.\1())', 'g');
    new_check := regexp_replace(pol.with_check, '(?<!SELECT )auth\.(uid|jwt)\(\)', '(select auth.\1())', 'g');
    if new_qual is not distinct from pol.qual and new_check is not distinct from pol.with_check then
      continue;
    end if;
    stmt := format('alter policy %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    if pol.qual is not null then
      stmt := stmt || format(' using (%s)', new_qual);
    end if;
    if pol.with_check is not null then
      stmt := stmt || format(' with check (%s)', new_check);
    end if;
    execute stmt;
  end loop;
end
$$;

-- 3. Indexes on foreign keys the advisor flagged (0001_unindexed_foreign_keys).
create index if not exists activity_milestone_reactions_target_user_idx
  on public.activity_milestone_reactions (target_user_id);
create index if not exists activity_reactions_target_wine_idx
  on public.activity_reactions (target_wine_id);
create index if not exists notifications_actor_idx
  on public.notifications (actor_id);
create index if not exists user_reports_reporter_idx
  on public.user_reports (reporter_id);
create index if not exists user_reports_wine_idx
  on public.user_reports (wine_id);
