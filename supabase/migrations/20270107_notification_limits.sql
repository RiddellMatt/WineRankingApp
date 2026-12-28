-- Issue #614: limits on notices one person sends another, and on friend requests
-- waiting for an answer. The same for free and Pro.
--
-- Needs Matt's OK in chat before it is applied. No app build or edge function
-- depends on it, and it doesn't depend on an earlier migration still waiting.
--
-- What it does, in any 24 hours, before a notice is stored:
--   1. The same person, the same kind of notice about the same thing, to the
--      same recipient: once.
--   2. From one person to one recipient: 20, whatever the kind.
--   3. From one person in all: 20 friend requests, and 100 reactions and "tried
--      with you" together.
-- Past a limit the notice isn't stored, so no push is sent either, and what the
-- person did still works. Invite (referral) notices are never held back and
-- don't count. Notices already stored count from the start.
--
-- And at most 50 friend requests from one person wait for an answer at once. The
-- next is refused with HTTP 429 (PostgREST reads the status from the error
-- code). Friendships made by an invite are accepted from the start, so they are
-- not covered. A request between two people with a block, either way, doesn't
-- count, and asking someone already asked gets the usual duplicate error.
--
-- It only adds: three private functions, two triggers and one index. It changes
-- no existing policy, function, trigger, table grant, column or row. It can be
-- run twice.
--
-- Right after applying, check (read-only). Expect 2 rows, both "O":
--   select tgrelid::regclass, tgname, tgenabled from pg_trigger
--   where tgname in ('notifications_limit', 'friendships_limit_waiting');
-- Expect 3 rows, false in both columns:
--   select proname, has_function_privilege('anon', oid, 'execute') as signed_out,
--     has_function_privilege('authenticated', oid, 'execute') as signed_in
--   from pg_proc where pronamespace = 'private'::regnamespace
--     and proname in ('notification_subject', 'limit_notifications', 'limit_waiting_friend_requests');
--
-- Tested in scripts/notification-limits-database.test.ts.

create index if not exists notifications_actor_created_idx
  on public.notifications (actor_id, created_at desc);

-- What a notice is about, to tell a repeat from a new one. A friend request and
-- its answer are about the two people, so asking again is a repeat. A reaction
-- is about the post, so changing the reaction is a repeat.
create or replace function private.notification_subject(notice_type text, payload jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case notice_type
    when 'friend_request' then '{}'::jsonb
    when 'friend_accepted' then '{}'::jsonb
    when 'reaction' then jsonb_build_object(
      'wine', payload -> 'wine_id', 'milestone', payload -> 'milestone_event_id', 'event', payload -> 'event_type')
    when 'wine_with_friend' then jsonb_build_object('wine', payload -> 'wine_id')
    when 'friend_badge_unlock' then jsonb_build_object('badge', payload -> 'badge_id', 'tier', payload -> 'tier')
    when 'friend_journey_complete' then jsonb_build_object('journey', payload -> 'journey_id')
    else payload
  end;
$$;

create or replace function private.limit_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Bound by the clock, not by now(): another request that started later may
  -- have stored its notice first.
  day_ago timestamptz;
  is_repeat boolean;
  to_recipient integer;
  in_all integer;
begin
  if NEW.actor_id is null or NEW.type in ('referral_joined', 'referral_qualified') then
    return NEW;
  end if;

  -- One at a time per sender, until the request is saved, so each one is counted
  -- before the next. The count below sees what was saved while this waited.
  perform pg_advisory_xact_lock(hashtextextended('notification_limits:' || NEW.actor_id, 0));
  day_ago := clock_timestamp() - interval '24 hours';

  select
    count(*),
    coalesce(bool_or(
      n.type = NEW.type
      and private.notification_subject(n.type, n.payload) = private.notification_subject(NEW.type, NEW.payload)
    ), false)
  into to_recipient, is_repeat
  from public.notifications n
  where n.recipient_id = NEW.recipient_id
    and n.actor_id = NEW.actor_id
    and n.type not in ('referral_joined', 'referral_qualified')
    and n.created_at > day_ago
    and n.created_at <= clock_timestamp();

  if is_repeat or to_recipient >= 20 then
    return null;
  end if;

  -- In the two totals each recipient counts for at most what the limits above
  -- let through to them: one friend request, and 20 of the rest.
  if NEW.type = 'friend_request' then
    select count(distinct n.recipient_id)
    into in_all
    from public.notifications n
    where n.actor_id = NEW.actor_id
      and n.type = 'friend_request'
      and n.created_at > day_ago
      and n.created_at <= clock_timestamp();
    if in_all >= 20 then
      return null;
    end if;
  elsif NEW.type in ('reaction', 'wine_with_friend') then
    select coalesce(sum(least(each.sent, 20)), 0)
    into in_all
    from (
      select count(*) as sent
      from public.notifications n
      where n.actor_id = NEW.actor_id
        and n.type in ('reaction', 'wine_with_friend')
        and n.created_at > day_ago
        and n.created_at <= clock_timestamp()
      group by n.recipient_id
    ) each;
    if in_all >= 100 then
      return null;
    end if;
  end if;

  return NEW;
end;
$$;

create or replace function private.limit_waiting_friend_requests()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Written in someone else's name: the policy refuses it after this. No answer
  -- here about how many requests that person has.
  if auth.uid() is not null and auth.uid() <> NEW.requester_id then
    return NEW;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('notification_limits:' || NEW.requester_id, 0));

  -- Asked already, or a friend: the unique rule on the pair refuses it, and says so.
  if exists (
    select 1 from public.friendships f
    where f.requester_id = NEW.requester_id and f.addressee_id = NEW.addressee_id
  ) then
    return NEW;
  end if;

  -- A blocked request is hidden from its sender, who couldn't cancel it.
  if (
    select count(*) from public.friendships f
    where f.requester_id = NEW.requester_id and f.status = 'pending'
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = f.requester_id and b.blocked_id = f.addressee_id)
          or (b.blocker_id = f.addressee_id and b.blocked_id = f.requester_id)
      )
  ) >= 50 then
    raise exception 'You have a lot of requests waiting. Cancel some, then try again.' using errcode = 'PT429';
  end if;
  return NEW;
end;
$$;

revoke all on function private.notification_subject(text, jsonb) from public, anon, authenticated;
revoke all on function private.limit_notifications() from public, anon, authenticated;
revoke all on function private.limit_waiting_friend_requests() from public, anon, authenticated;
grant execute on function private.notification_subject(text, jsonb) to service_role;
grant execute on function private.limit_notifications() to service_role;
grant execute on function private.limit_waiting_friend_requests() to service_role;

drop trigger if exists notifications_limit on public.notifications;
create trigger notifications_limit
  before insert on public.notifications
  for each row
  execute function private.limit_notifications();

drop trigger if exists friendships_limit_waiting on public.friendships;
create trigger friendships_limit_waiting
  before insert on public.friendships
  for each row
  when (NEW.status = 'pending')
  execute function private.limit_waiting_friend_requests();

-- To undo (no limits, as before; notices that were held back don't come back):
--   drop trigger if exists friendships_limit_waiting on public.friendships;
--   drop trigger if exists notifications_limit on public.notifications;
--   drop function if exists private.limit_waiting_friend_requests();
--   drop function if exists private.limit_notifications();
--   drop function if exists private.notification_subject(text, jsonb);
--   drop index if exists public.notifications_actor_created_idx;
