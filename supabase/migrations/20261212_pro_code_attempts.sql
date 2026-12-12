-- Pro unlock code attempts, so a signed-in account can't guess the fixed list
-- in PRO_UNLOCK_CODES. redeem-pro records each attempt before checking the
-- code and refuses an account's attempts after
-- REDEEM_FAILED_ATTEMPTS_PER_DAY (supabase/functions/_shared/redeemLimit.ts)
-- wrong codes in 24 hours.
--
-- Apply this before deploying the redeem-pro function that uses it. Until it
-- is applied, redeem-pro lets attempts through and reports the error.

create table if not exists public.pro_code_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  succeeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists pro_code_attempts_user_created_idx
  on public.pro_code_attempts (user_id, created_at desc);

-- Only the edge function (service role) reads or writes this table.
alter table public.pro_code_attempts enable row level security;
revoke all on public.pro_code_attempts from anon, authenticated;
