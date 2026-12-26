-- Issue #622: a reaction to a friend's badge or journey tells the friend, as a
-- reaction to a wine already does.
--
-- Needs Matt's OK in chat before it is applied. No app build or edge function
-- depends on it, so it can go in before or after either.
--
-- It replaces 20260830_milestone_reaction_notifications.sql, which production
-- never got: on 2026-12-25 the live database had neither its trigger nor its
-- function, and 0 rows in activity_milestone_reactions. Don't apply that file.
-- This one runs whether or not the old trigger and function exist, and can be
-- run twice.
--
-- What it does: after a reaction to a milestone is added or changed, it writes
-- one row to public.notifications. That row is the bell notice, and the
-- existing trigger on notifications sends the push. As for wines, there is no
-- notice when either person has blocked the other. The function also checks
-- that the event is the recipient's own badge or journey, and that the two
-- people are friends.
--
-- Installed builds read reaction_type, event_type and wine_name, so wine_name
-- carries the milestone's name ("Globetrotter badge"). milestone_event_id and
-- milestone_title are for the better wording in #691.
--
-- It changes no policy, table grant, column, constraint or existing row.
--
-- Right after applying, check (read-only): one trigger calling the private
-- function, and no function left in public.
--   select tgname, pg_get_triggerdef(oid) from pg_trigger
--   where tgrelid = 'public.activity_milestone_reactions'::regclass and not tgisinternal;
--   select oid::regprocedure, prosecdef, proconfig, proacl from pg_proc
--   where proname = 'notify_activity_milestone_reaction';
--
-- Tested in scripts/milestone-reaction-notify-database.test.ts.

drop trigger if exists activity_milestone_reactions_notify on public.activity_milestone_reactions;
drop function if exists public.notify_activity_milestone_reaction();

create or replace function private.notify_activity_milestone_reaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  milestone_type text;
  milestone_title text;
  milestone_noun text;
begin
  if private.users_are_blocked(NEW.target_user_id, NEW.reactor_id) then
    return NEW;
  end if;

  select
    ev.event_type,
    case ev.event_type
      when 'badge_unlock' then ev.payload->>'badge_title'
      else ev.payload->>'journey_title'
    end
  into milestone_type, milestone_title
  from public.activity_events ev
  where ev.id = NEW.milestone_event_id
    and ev.user_id = NEW.target_user_id
    and ev.event_type in ('badge_unlock', 'journey_complete')
    and private.are_friends(NEW.reactor_id, NEW.target_user_id);

  if not found then
    return NEW;
  end if;

  milestone_noun := case milestone_type when 'badge_unlock' then 'badge' else 'journey' end;
  -- Nothing but white space counts as no title.
  if milestone_title !~ '\S' then
    milestone_title := null;
  end if;

  insert into public.notifications (recipient_id, actor_id, type, payload)
  values (
    NEW.target_user_id,
    NEW.reactor_id,
    'reaction',
    -- Leaves milestone_title out when there is none.
    jsonb_strip_nulls(jsonb_build_object(
      'reaction_type', NEW.reaction_type,
      'event_type', milestone_type,
      'milestone_event_id', NEW.milestone_event_id,
      'milestone_title', milestone_title,
      'wine_name', coalesce(milestone_title || ' ' || milestone_noun, 'a ' || milestone_noun)
    ))
  );
  return NEW;
end;
$$;

revoke all on function private.notify_activity_milestone_reaction() from public, anon, authenticated;
grant execute on function private.notify_activity_milestone_reaction() to service_role;

create trigger activity_milestone_reactions_notify
  after insert or update of reaction_type on public.activity_milestone_reactions
  for each row
  when (pg_trigger_depth() = 0)
  execute function private.notify_activity_milestone_reaction();

-- To undo (back to no trigger and no function; notices already sent stay):
--   drop trigger if exists activity_milestone_reactions_notify on public.activity_milestone_reactions;
--   drop function if exists private.notify_activity_milestone_reaction();
