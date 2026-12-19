-- Promo codes with a redemption cap and an optional expiry date. Until now
-- redeem-pro accepted any code in PRO_UNLOCK_CODES for any number of accounts,
-- so one code posted publicly would unlock Pro for everyone, for good.
--
-- Codes now live in public.promo_codes (one row per code, stored upper case).
-- Each account can redeem a code once; a code stops working once
-- redemptions reach max_redemptions (null means no cap) or after expires_at.
-- private.redeem_promo_code locks the code's row, so a burst of parallel
-- redemptions can't go past the cap.
--
-- Order (docs/OWNER_TODO.md): apply this, add the current codes to
-- promo_codes, then deploy the redeem-pro function that calls it.

create table if not exists public.promo_codes (
  code text primary key check (code = upper(code) and length(code) between 3 and 64),
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  redeemed_count integer not null default 0 check (redeemed_count >= 0),
  expires_at timestamptz,
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.promo_code_redemptions (
  code text not null references public.promo_codes (code) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (code, user_id)
);

create index if not exists promo_code_redemptions_user_idx
  on public.promo_code_redemptions (user_id);

-- Only the edge function (service role) reads or writes these tables.
alter table public.promo_codes enable row level security;
alter table public.promo_code_redemptions enable row level security;
revoke all on public.promo_codes from anon, authenticated;
revoke all on public.promo_code_redemptions from anon, authenticated;

-- Returns one of: 'ok' (redeemed now), 'already' (this account redeemed it
-- before), 'invalid' (no such code, or switched off), 'expired', 'used_up'.
-- Does not touch profiles: redeem-pro sets is_pro after 'ok' or 'already'.
create or replace function private.redeem_promo_code(p_code text, p_user uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.promo_codes%rowtype;
begin
  select * into c from public.promo_codes
    where code = upper(trim(p_code))
    for update;
  if not found or not c.active then
    return 'invalid';
  end if;

  if exists (
    select 1 from public.promo_code_redemptions
    where code = c.code and user_id = p_user
  ) then
    return 'already';
  end if;

  if c.expires_at is not null and c.expires_at <= now() then
    return 'expired';
  end if;
  if c.max_redemptions is not null and c.redeemed_count >= c.max_redemptions then
    return 'used_up';
  end if;

  insert into public.promo_code_redemptions (code, user_id) values (c.code, p_user);
  update public.promo_codes set redeemed_count = redeemed_count + 1 where code = c.code;
  return 'ok';
end;
$$;

revoke all on function private.redeem_promo_code(text, uuid) from public, anon, authenticated;
grant execute on function private.redeem_promo_code(text, uuid) to service_role;

-- PostgREST only exposes the public schema, so the edge function calls this
-- thin wrapper. Service role only.
create or replace function public.redeem_promo_code(p_code text, p_user uuid)
returns text
language sql
security definer
set search_path = public
as $$ select private.redeem_promo_code(p_code, p_user) $$;

revoke all on function public.redeem_promo_code(text, uuid) from public, anon, authenticated;
grant execute on function public.redeem_promo_code(text, uuid) to service_role;
