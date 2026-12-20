-- Issue #367: remove what is left of Stripe. Purchases are in-app only
-- (Apple and Google through RevenueCat); Stripe checkout was removed earlier.
--
-- Checked read-only on production, 2026-12-20: no function, view, policy or
-- trigger references the stripe_* columns. Their only dependents are the two
-- indexes below and column grants, which go with the columns. No pro_trials
-- row has store = 'stripe'. Safe to re-run.
--
-- Deploy the updated revenuecat-webhook first: the old one could still write
-- 'stripe', which the tightened check below rejects.

drop index if exists public.profiles_stripe_customer_id_idx;
drop index if exists public.profiles_stripe_subscription_id_idx;

alter table public.profiles
  drop column if exists stripe_customer_id,
  drop column if exists stripe_subscription_id;

alter table public.pro_trials
  drop constraint if exists pro_trials_store_check;
alter table public.pro_trials
  add constraint pro_trials_store_check
  check (store in ('app_store', 'play_store', 'other'));

comment on table public.pro_trials is
  'Pro free trials from RevenueCat webhooks (App Store, Google Play).';
