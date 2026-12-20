-- Run once in Supabase Dashboard → SQL Editor → New query → Run
-- Decanti: profiles, wines, friendships + Row Level Security

-- ── Tables ────────────────────────────────────────────────────────────────

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  email text not null default '',
  avatar_url text,
  is_pro boolean not null default false,
  stripe_customer_id text,
  stripe_subscription_id text,
  ranking_preference text check (
    ranking_preference is null
    or ranking_preference in ('taste_first', 'balanced', 'value_first')
  ),
  -- Taste quiz result (TastePrior in src/lib/tasteQuiz.ts). Friends can read it.
  taste_prior jsonb check (
    taste_prior is null
    or (jsonb_typeof(taste_prior) = 'object' and pg_column_size(taste_prior) <= 4096)
  ),
  -- Bumped by scripts/reset-profile.sql. A newer value tells the app to drop
  -- cached cellar, badges, and journeys instead of uploading them again.
  progress_generation bigint not null default 0,
  -- Set by the same reset. Bottles logged before this time are not accepted back.
  progress_reset_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.wines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  winery text not null default '',
  vintage integer,
  type text not null,
  varietal text not null default '',
  region text not null default '',
  price numeric,
  glass_price numeric(10, 2) check (glass_price is null or glass_price >= 0),
  bottle_price numeric(10, 2) check (bottle_price is null or bottle_price >= 0),
  rating numeric not null,
  rating_enjoyment numeric,
  rating_value numeric,
  rating_buy_again numeric,
  notes text not null default '',
  purchased_at text not null default '',
  tried_on date,
  photo_urls text[] not null default '{}',
  taste jsonb not null default '{}',
  taste_source text,
  status text not null default 'tried' check (status in ('tried', 'wishlist')),
  added_at bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  addressee_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

create index wines_user_id_idx on public.wines (user_id);
create index friendships_requester_idx on public.friendships (requester_id);
create index friendships_addressee_idx on public.friendships (addressee_id);

-- ── Profile on sign-up ────────────────────────────────────────────────────

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_name text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), '')
  );
  meta_avatar text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'avatar_url'), ''),
    nullif(trim(new.raw_user_meta_data->>'picture'), '')
  );
  email_name text := nullif(split_part(coalesce(new.email, ''), '@', 1), '');
begin
  insert into public.profiles (id, display_name, email, avatar_url)
  values (
    new.id,
    coalesce(meta_name, email_name, 'Wine lover'),
    coalesce(new.email, ''),
    meta_avatar
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── Helpers ───────────────────────────────────────────────────────────────

create or replace function public.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.friendships f
    where f.status = 'accepted'
      and (
        (f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a)
      )
  );
$$;

-- Look up a user by email to send a friend request (does not expose all profiles).
create or replace function public.find_profile_by_email(lookup_email text)
returns table (id uuid, display_name text, email text, avatar_url text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.display_name, p.email, p.avatar_url
  from public.profiles p
  where lower(p.email) = lower(trim(lookup_email))
    and p.id <> auth.uid()
  limit 1;
$$;

grant execute on function public.find_profile_by_email(text) to authenticated;

-- ── Row Level Security ────────────────────────────────────────────────────

alter table public.profiles enable row level security;
alter table public.wines enable row level security;
alter table public.friendships enable row level security;

-- Profiles: read self, accepted friends, and pending friend-request parties
create or replace function public.can_view_profile(viewer uuid, profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select viewer = profile_id
    or public.are_friends(viewer, profile_id)
    or exists (
      select 1
      from public.friendships f
      where f.status = 'pending'
        and (
          (f.requester_id = viewer and f.addressee_id = profile_id)
          or (f.requester_id = profile_id and f.addressee_id = viewer)
        )
    );
$$;

create policy profiles_select on public.profiles
  for select to authenticated
  using (public.can_view_profile(auth.uid(), id));

-- Owners may update their own row. The paid and earned columns (is_pro,
-- pro_until, bonus days and scans, referral and progress columns) are kept
-- out of reach by the profiles_protect_entitlements trigger in
-- supabase/migrations (20261123_referrals.sql, 20261128_paywall_referral.sql),
-- not by this policy, so apply those too. This file alone is not a complete
-- install. A WITH CHECK that reads profiles recurses (42P17). Issue #363.
create policy profiles_update on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Wines: full access to own; read-only for friends
create policy wines_select on public.wines
  for select to authenticated
  using (
    auth.uid() = user_id
    or public.are_friends(auth.uid(), user_id)
  );

create policy wines_insert on public.wines
  for insert to authenticated
  with check (auth.uid() = user_id);

create policy wines_update on public.wines
  for update to authenticated
  using (auth.uid() = user_id);

create policy wines_delete on public.wines
  for delete to authenticated
  using (auth.uid() = user_id);

-- Friendships: visible to both parties; requester creates; addressee accepts
create policy friendships_select on public.friendships
  for select to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

create policy friendships_insert on public.friendships
  for insert to authenticated
  with check (auth.uid() = requester_id and status = 'pending');

create policy friendships_update on public.friendships
  for update to authenticated
  using (auth.uid() = addressee_id or auth.uid() = requester_id);

create policy friendships_delete on public.friendships
  for delete to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- ── Activity feed reactions ─────────────────────────────────────────────

create table public.activity_reactions (
  id uuid primary key default gen_random_uuid(),
  reactor_id uuid not null references auth.users (id) on delete cascade,
  target_user_id uuid not null references auth.users (id) on delete cascade,
  target_wine_id uuid not null references public.wines (id) on delete cascade,
  event_type text not null check (event_type in ('logged', 'saved_to_try')),
  reaction_type text not null check (reaction_type in ('cheers', 'fire', 'nice')),
  created_at timestamptz not null default now(),
  unique (reactor_id, target_user_id, target_wine_id, event_type),
  check (reactor_id <> target_user_id)
);

create index activity_reactions_target_idx
  on public.activity_reactions (target_user_id, target_wine_id, event_type);

alter table public.activity_reactions enable row level security;

create policy activity_reactions_select on public.activity_reactions
  for select to authenticated
  using (
    public.are_friends(auth.uid(), target_user_id)
    or reactor_id = auth.uid()
  );

create policy activity_reactions_insert on public.activity_reactions
  for insert to authenticated
  with check (
    reactor_id = auth.uid()
    and reactor_id <> target_user_id
    and public.are_friends(reactor_id, target_user_id)
    and exists (
      select 1
      from public.wines w
      where w.id = target_wine_id
        and w.user_id = target_user_id
    )
  );

create policy activity_reactions_update on public.activity_reactions
  for update to authenticated
  using (reactor_id = auth.uid())
  with check (reactor_id = auth.uid());

create policy activity_reactions_delete on public.activity_reactions
  for delete to authenticated
  using (reactor_id = auth.uid());

-- ── In-app notifications ────────────────────────────────────────────────

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  type text not null check (type in (
    'reaction',
    'friend_request',
    'friend_accepted',
    'friend_badge_unlock',
    'friend_journey_complete',
    'wine_with_friend'
  )),
  payload jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc);

create index notifications_recipient_unread_idx
  on public.notifications (recipient_id)
  where read_at is null;

alter table public.notifications enable row level security;

create policy notifications_select on public.notifications
  for select to authenticated
  using (recipient_id = auth.uid());

create policy notifications_update on public.notifications
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

create or replace function public.notify_activity_reaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  wine_name text;
begin
  select w.name into wine_name
  from public.wines w
  where w.id = NEW.target_wine_id;

  insert into public.notifications (recipient_id, actor_id, type, payload)
  values (
    NEW.target_user_id,
    NEW.reactor_id,
    'reaction',
    jsonb_build_object(
      'reaction_type', NEW.reaction_type,
      'wine_id', NEW.target_wine_id,
      'wine_name', coalesce(wine_name, 'a wine'),
      'event_type', NEW.event_type
    )
  );
  return NEW;
end;
$$;

create trigger activity_reactions_notify
  after insert or update of reaction_type on public.activity_reactions
  for each row
  when (pg_trigger_depth() = 0)
  execute function public.notify_activity_reaction();

create or replace function public.notify_friendship_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if TG_OP = 'INSERT' and NEW.status = 'pending' then
    insert into public.notifications (recipient_id, actor_id, type, payload)
    values (
      NEW.addressee_id,
      NEW.requester_id,
      'friend_request',
      jsonb_build_object('friendship_id', NEW.id)
    );
  elsif TG_OP = 'UPDATE' and OLD.status = 'pending' and NEW.status = 'accepted' then
    insert into public.notifications (recipient_id, actor_id, type, payload)
    values (
      NEW.requester_id,
      NEW.addressee_id,
      'friend_accepted',
      jsonb_build_object('friendship_id', NEW.id)
    );
  end if;
  return NEW;
end;
$$;

create trigger friendships_notify
  after insert or update of status on public.friendships
  for each row
  execute function public.notify_friendship_event();

-- ── Badge tiers, journeys, milestone feed ─────────────────────────────────

create table public.user_badge_tiers (
  user_id uuid not null references auth.users (id) on delete cascade,
  badge_id text not null,
  -- Builds without platinum read this column, so platinum is stored here as gold.
  tier text not null check (tier in ('locked', 'bronze', 'silver', 'gold', 'diamond')),
  -- The real tier: 0 locked, 1 bronze, 2 silver, 3 gold, 4 platinum, 5 diamond.
  tier_rank smallint check (tier_rank between 0 and 5),
  updated_at timestamptz not null default now(),
  earned_generation bigint not null default 0,
  primary key (user_id, badge_id)
);

create index user_badge_tiers_user_idx on public.user_badge_tiers (user_id);

alter table public.user_badge_tiers enable row level security;

create policy user_badge_tiers_select on public.user_badge_tiers
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.are_friends(auth.uid(), user_id)
  );

create policy user_badge_tiers_insert on public.user_badge_tiers
  for insert to authenticated
  with check (user_id = auth.uid());

create policy user_badge_tiers_update on public.user_badge_tiers
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create table public.user_journey_completions (
  user_id uuid not null references auth.users (id) on delete cascade,
  journey_id text not null,
  completed_at timestamptz not null default now(),
  earned_generation bigint not null default 0,
  primary key (user_id, journey_id)
);

create index user_journey_completions_user_idx on public.user_journey_completions (user_id);

alter table public.user_journey_completions enable row level security;

create policy user_journey_completions_select on public.user_journey_completions
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.are_friends(auth.uid(), user_id)
  );

create policy user_journey_completions_insert on public.user_journey_completions
  for insert to authenticated
  with check (user_id = auth.uid());

create schema if not exists private;

create or replace function private.reject_restored_cellar()
returns trigger
language plpgsql
security definer
set search_path = public
as $cellar$
declare
  reset_at timestamptz;
begin
  select p.progress_reset_at into reset_at
  from public.profiles p
  where p.id = NEW.user_id;

  if reset_at is null then
    return NEW;
  end if;

  if NEW.added_at is null
     or to_timestamp(NEW.added_at / 1000.0) < reset_at - interval '15 minutes' then
    raise exception 'Cellar was reset. This bottle was not added again.';
  end if;

  return NEW;
end
$cellar$;

create or replace function private.reject_restored_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $points$
declare
  current_gen bigint;
begin
  select p.progress_generation into current_gen
  from public.profiles p
  where p.id = NEW.user_id;

  if coalesce(current_gen, 0) = 0 then
    return NEW;
  end if;

  if coalesce(NEW.earned_generation, 0) < current_gen then
    raise exception 'Points were reset. Open the app again before earning more.';
  end if;

  return NEW;
end
$points$;

drop trigger if exists wines_reject_restored_cellar on public.wines;
create trigger wines_reject_restored_cellar
  before insert or update on public.wines
  for each row execute function private.reject_restored_cellar();

-- Raising a badge tier has to fit the cellar, friends, and invites that exist
-- now. Re-saving a tier that was already stored still survives deleted bottles.
create or replace function private.badge_tier_rank(tier text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case tier
    when 'bronze' then 1
    when 'silver' then 2
    when 'gold' then 3
    when 'platinum' then 4
    when 'diamond' then 5
    else 0
  end
$$;

create or replace function private.badge_tier_from_rank(tier_rank integer)
returns text
language sql
immutable
set search_path = public
as $$
  select (array['bronze', 'silver', 'gold', 'platinum', 'diamond'])[tier_rank]
$$;

-- Goals for bronze, silver, gold, platinum and diamond. Mirrors BADGE_THRESHOLDS
-- in src/lib/badges.ts (scripts/badge-goals.test.ts checks they match).
create or replace function private.badge_tier_requirement(badge_id text, tier text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case
    when private.badge_tier_rank(tier) = 0 then 0
    when badge_id = 'first_pour' then (array[1, 10, 25, 50, 100])[private.badge_tier_rank(tier)]
    when badge_id = 'explorer' then (array[2, 5, 10, 15, 20])[private.badge_tier_rank(tier)]
    when badge_id = 'curator' then (array[3, 10, 25, 35, 50])[private.badge_tier_rank(tier)]
    when badge_id = 'traveler' then (array[3, 10, 25, 35, 50])[private.badge_tier_rank(tier)]
    when badge_id = 'social' then (array[1, 5, 15, 20, 30])[private.badge_tier_rank(tier)]
    when badge_id = 'pathfinder' then (array[1, 3, 6, 8, 10])[private.badge_tier_rank(tier)]
    when badge_id = 'host' then (array[1, 3, 10, 15, 25])[private.badge_tier_rank(tier)]
    else (array[10, 25, 50, 75, 100])[private.badge_tier_rank(tier)]
  end
$$;

create or replace function private.badge_progress_upper_bound(uid uuid, badge_id text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  tried integer;
begin
  if badge_id = 'social' then
    return (
      select count(*)::integer
      from public.friendships f
      where f.status = 'accepted'
        and (f.requester_id = uid or f.addressee_id = uid)
    );
  elsif badge_id = 'host' then
    return coalesce(
      (select p.qualified_referral_count from public.profiles p where p.id = uid),
      0
    );
  elsif badge_id = 'pathfinder' then
    return (
      select count(*)::integer
      from public.user_journey_completions j
      where j.user_id = uid
    );
  elsif badge_id = 'curator' then
    return (
      select count(*)::integer
      from public.wines w
      where w.user_id = uid
        and w.status = 'wishlist'
    );
  end if;

  select count(*)::integer into tried
  from public.wines w
  where w.user_id = uid
    and w.status is distinct from 'wishlist';

  if badge_id = 'first_pour' then
    return tried;
  elsif badge_id = 'explorer' then
    return (
      select count(distinct lower(btrim(w.region)))::integer
      from public.wines w
      where w.user_id = uid
        and w.status is distinct from 'wishlist'
        and btrim(coalesce(w.region, '')) <> ''
    );
  elsif badge_id = 'traveler' then
    return (
      select count(distinct lower(btrim(w.purchased_at)))::integer
      from public.wines w
      where w.user_id = uid
        and w.status is distinct from 'wishlist'
        and btrim(coalesce(w.purchased_at, '')) <> ''
    );
  end if;

  return tried;
end
$$;

create or replace function private.reject_restored_badge_tier()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  current_gen bigint;
  previous_rank integer := 0;
  next_rank integer;
  final_rank integer;
  needed integer;
  available integer;
begin
  select p.progress_generation into current_gen
  from public.profiles p
  where p.id = NEW.user_id;

  if coalesce(current_gen, 0) > 0
     and coalesce(NEW.earned_generation, 0) < current_gen then
    raise exception 'Points were reset. Open the app again before earning more.';
  end if;

  -- tier_rank is the real tier (4 = platinum). tier is what builds without
  -- platinum read, so platinum is stored there as gold. Those builds send only
  -- tier; on an update tier_rank then still holds the stored rank.
  if TG_OP = 'UPDATE' then
    previous_rank := greatest(coalesce(OLD.tier_rank, 0), private.badge_tier_rank(OLD.tier));
  end if;
  next_rank := greatest(coalesce(NEW.tier_rank, 0), private.badge_tier_rank(NEW.tier));

  -- A stored tier is never lowered. A build that doesn't know platinum would
  -- otherwise send gold back over it. A progress reset deletes the rows instead.
  final_rank := greatest(previous_rank, next_rank);

  if final_rank > previous_rank then
    needed := private.badge_tier_requirement(NEW.badge_id, private.badge_tier_from_rank(final_rank));
    available := private.badge_progress_upper_bound(NEW.user_id, NEW.badge_id);
    if needed > available then
      raise exception 'Badge tier is ahead of this cellar.';
    end if;
  end if;

  NEW.tier_rank := final_rank;
  NEW.tier := case
    when final_rank = 0 then 'locked'
    when final_rank = 4 then 'gold'
    else private.badge_tier_from_rank(final_rank)
  end;

  return NEW;
end
$$;

revoke all on function private.badge_tier_rank(text) from public;
revoke all on function private.badge_tier_from_rank(integer) from public;
revoke all on function private.badge_tier_requirement(text, text) from public;
revoke all on function private.badge_progress_upper_bound(uuid, text) from public;
revoke all on function private.reject_restored_badge_tier() from public;

drop trigger if exists user_badge_tiers_reject_restored_points on public.user_badge_tiers;
create trigger user_badge_tiers_reject_restored_points
  before insert or update on public.user_badge_tiers
  for each row execute function private.reject_restored_badge_tier();

drop trigger if exists user_journey_completions_reject_restored_points on public.user_journey_completions;
create trigger user_journey_completions_reject_restored_points
  before insert or update on public.user_journey_completions
  for each row execute function private.reject_restored_points();

revoke all on function private.reject_restored_cellar() from public;
revoke all on function private.reject_restored_points() from public;

create table public.activity_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event_type text not null check (event_type in ('badge_unlock', 'journey_complete')),
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index activity_events_user_created_idx
  on public.activity_events (user_id, created_at desc);

create index activity_events_created_idx
  on public.activity_events (created_at desc);

alter table public.activity_events enable row level security;

create policy activity_events_select on public.activity_events
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.are_friends(auth.uid(), user_id)
  );

create policy activity_events_insert on public.activity_events
  for insert to authenticated
  with check (user_id = auth.uid());

create or replace function public.notify_friend_milestone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (recipient_id, actor_id, type, payload)
  select
    case
      when f.requester_id = NEW.user_id then f.addressee_id
      else f.requester_id
    end,
    NEW.user_id,
    case NEW.event_type
      when 'badge_unlock' then 'friend_badge_unlock'
      when 'journey_complete' then 'friend_journey_complete'
    end,
    NEW.payload
  from public.friendships f
  where f.status = 'accepted'
    and (f.requester_id = NEW.user_id or f.addressee_id = NEW.user_id);

  return NEW;
end;
$$;

create trigger activity_events_notify_friends
  after insert on public.activity_events
  for each row
  execute function public.notify_friend_milestone();

-- ── Avatar storage ────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

create policy avatars_select on storage.objects
  for select
  using (bucket_id = 'avatars');

create policy avatars_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy avatars_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy avatars_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
