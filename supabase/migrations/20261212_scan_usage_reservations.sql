-- AI scans reserve a usage row before Gemini is called, so a burst of
-- parallel requests can't all pass the quota check (scan-menu, scan-label).
-- A scan that fails or finds nothing keeps its row with counted = false:
-- it doesn't use up the quota, but it still counts toward the daily attempt
-- cap (DAILY_SCAN_ATTEMPTS in supabase/functions/_shared/scanQuota.ts).
--
-- Apply this before deploying the scan-menu and scan-label functions that
-- use it. Existing rows were all real scans, so they default to counted.

alter table public.menu_scan_usage
  add column if not exists counted boolean not null default true;

alter table public.label_scan_usage
  add column if not exists counted boolean not null default true;
