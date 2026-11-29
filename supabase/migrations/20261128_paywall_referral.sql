-- Invited accounts no longer receive a free month of Pro.
-- Rating a wine grants them 3 lifetime menu scans.
-- The referrer receives 30 days once, when that account pays.
-- Existing pro_until values are left in place.

alter table public.profiles
  add column if not exists bonus_menu_scans integer not null default 0,
  add column if not exists referral_rewarded_at timestamptz;

comment on column public.profiles.bonus_menu_scans is
  'Extra lifetime AI menu scans from an invite. Added to the free allowance.';
comment on column public.profiles.referral_rewarded_at is
  'Set once, when this invited account has paid and the referrer was granted a month.';
comment on column public.profiles.referral_status is
  'pending until the invited account rates a wine. qualified records the invite. rejected is a device collision.';

create or replace function private.protect_profile_entitlements()
returns trigger
language plpgsql
as $$
begin
  if current_setting('decanti.profile_guard', true) = 'off' then
    return new;
  end if;
  if auth.uid() is null then
    return new;
  end if;

  new.is_pro := old.is_pro;
  new.pro_until := old.pro_until;
  new.bonus_pro_days := old.bonus_pro_days;
  new.bonus_menu_scans := old.bonus_menu_scans;
  new.referral_rewarded_at := old.referral_rewarded_at;
  new.referral_code := old.referral_code;
  new.referred_by := old.referred_by;
  new.referral_status := old.referral_status;
  new.signup_device_id := old.signup_device_id;
  new.qualified_referral_count := old.qualified_referral_count;
  new.progress_generation := old.progress_generation;
  new.progress_reset_at := old.progress_reset_at;
  return new;
end;
$$;

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and is_pro is not distinct from (
      select p.is_pro from public.profiles p where p.id = auth.uid()
    )
    and pro_until is not distinct from (
      select p.pro_until from public.profiles p where p.id = auth.uid()
    )
    and bonus_pro_days is not distinct from (
      select p.bonus_pro_days from public.profiles p where p.id = auth.uid()
    )
    and bonus_menu_scans is not distinct from (
      select p.bonus_menu_scans from public.profiles p where p.id = auth.uid()
    )
    and referral_rewarded_at is not distinct from (
      select p.referral_rewarded_at from public.profiles p where p.id = auth.uid()
    )
    and referral_code is not distinct from (
      select p.referral_code from public.profiles p where p.id = auth.uid()
    )
    and referred_by is not distinct from (
      select p.referred_by from public.profiles p where p.id = auth.uid()
    )
    and referral_status is not distinct from (
      select p.referral_status from public.profiles p where p.id = auth.uid()
    )
    and signup_device_id is not distinct from (
      select p.signup_device_id from public.profiles p where p.id = auth.uid()
    )
    and qualified_referral_count is not distinct from (
      select p.qualified_referral_count from public.profiles p where p.id = auth.uid()
    )
    and progress_generation is not distinct from (
      select p.progress_generation from public.profiles p where p.id = auth.uid()
    )
    and progress_reset_at is not distinct from (
      select p.progress_reset_at from public.profiles p where p.id = auth.uid()
    )
  );

create or replace function private.apply_referral_qualification(target uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles%rowtype;
  qualified_id uuid;
  blocked boolean;
begin
  perform set_config('decanti.profile_guard', 'off', true);

  select * into rec
  from public.profiles
  where id = target
  for update;

  if not found then
    return 'missing';
  end if;

  if rec.referral_status is distinct from 'pending' or rec.referred_by is null then
    return 'skipped';
  end if;

  if rec.referred_by = target then
    update public.profiles
    set referral_status = 'rejected'
    where id = target;
    return 'rejected';
  end if;

  if rec.signup_device_id is null then
    return 'waiting_for_device';
  end if;

  select exists (
    select 1
    from public.profile_devices other
    where other.device_id = rec.signup_device_id
      and other.user_id <> target
  ) into blocked;

  if blocked then
    update public.profiles
    set referral_status = 'rejected'
    where id = target;
    return 'rejected';
  end if;

  if not exists (
    select 1
    from public.wines w
    where w.user_id = target
      and w.status = 'tried'
      and w.rating > 0
  ) then
    return 'waiting_for_rating';
  end if;

  update public.profiles
  set referral_status = 'qualified'
  where id = target
    and referral_status = 'pending'
  returning id into qualified_id;

  if qualified_id is null then
    return 'skipped';
  end if;

  if rec.is_pro then
    update public.profiles
    set referral_rewarded_at = now()
    where id = target
      and referral_rewarded_at is null;
    if found then
      perform private.grant_referral_month(rec.referred_by);
    end if;
  else
    update public.profiles
    set bonus_menu_scans = bonus_menu_scans + 3
    where id = target;
  end if;

  update public.profiles
  set qualified_referral_count = qualified_referral_count + 1
  where id = rec.referred_by;

  begin
    if to_regclass('public.friendships') is not null then
      if exists (
        select 1
        from public.friendships f
        where (f.requester_id = rec.referred_by and f.addressee_id = target)
           or (f.requester_id = target and f.addressee_id = rec.referred_by)
      ) then
        update public.friendships
        set status = 'accepted'
        where (
          (requester_id = rec.referred_by and addressee_id = target)
          or (requester_id = target and addressee_id = rec.referred_by)
        )
          and status is distinct from 'accepted';
      elsif to_regclass('public.user_blocks') is null or not exists (
        select 1
        from public.user_blocks b
        where (b.blocker_id = rec.referred_by and b.blocked_id = target)
           or (b.blocker_id = target and b.blocked_id = rec.referred_by)
      ) then
        insert into public.friendships (requester_id, addressee_id, status)
        values (rec.referred_by, target, 'accepted');
      end if;
    end if;

    if to_regclass('public.notifications') is not null then
      insert into public.notifications (recipient_id, actor_id, type, payload)
      values
        (
          rec.referred_by,
          target,
          'referral_qualified',
          jsonb_build_object('role', 'referrer')
        ),
        (
          target,
          rec.referred_by,
          'referral_qualified',
          jsonb_build_object('role', 'invited')
        );
    end if;
  exception
    when others then
      raise warning 'referral side effects failed: %', sqlerrm;
  end;

  return 'qualified';
end;
$$;

create or replace function public.reward_referrer_on_payment(friend uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  referrer uuid;
begin
  perform set_config('decanti.profile_guard', 'off', true);

  update public.profiles
  set referral_rewarded_at = now()
  where id = friend
    and referral_status = 'qualified'
    and referred_by is not null
    and referral_rewarded_at is null
  returning referred_by into referrer;

  if referrer is null then
    return;
  end if;

  perform private.grant_referral_month(referrer);
end;
$$;

revoke all on function public.reward_referrer_on_payment(uuid) from public;
revoke all on function public.reward_referrer_on_payment(uuid) from anon;
revoke all on function public.reward_referrer_on_payment(uuid) from authenticated;
grant execute on function public.reward_referrer_on_payment(uuid) to service_role;
