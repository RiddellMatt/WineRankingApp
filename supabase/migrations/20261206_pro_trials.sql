-- Free trials: one row per account, written only by payment webhooks.
-- Drives the trial-ending reminder push, the trial status in Settings, and
-- the one-trial-per-account rule for website checkout.

create table if not exists public.pro_trials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  store text not null check (store in ('app_store', 'play_store', 'stripe', 'other')),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  cancelled_at timestamptz,
  converted_at timestamptz,
  reminder_sent_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists pro_trials_reminder_idx
  on public.pro_trials (ends_at)
  where converted_at is null and cancelled_at is null and reminder_sent_at is null;

alter table public.pro_trials enable row level security;

drop policy if exists pro_trials_select_own on public.pro_trials;
create policy pro_trials_select_own on public.pro_trials
  for select to authenticated
  using (user_id = auth.uid());

-- No insert, update, or delete policies: only the service role writes.

comment on table public.pro_trials is
  'Pro free trials from RevenueCat (App Store, Google Play) and Stripe webhooks.';
