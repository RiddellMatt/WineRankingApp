-- Raises the free cellar from 8 to 20 tasted wines. The same number is
-- FREE_WINE_LIMIT in src/config.ts (scripts/free-cellar-cap.test.ts keeps them
-- in step). Otherwise the same as 20261129_free_cellar_cap.sql: wishlist
-- bottles are not counted, stored rows stay and can be edited, and paid Pro
-- or an unexpired invite (pro_until) is unlimited. The trigger is unchanged.

create or replace function private.enforce_free_cellar_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  paying boolean;
  until timestamptz;
  tried_count integer;
begin
  if NEW.user_id is null or NEW.status is distinct from 'tried' then
    return NEW;
  end if;

  if TG_OP = 'UPDATE' and OLD.status = 'tried' and OLD.user_id is not distinct from NEW.user_id then
    return NEW;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 0));

  select p.is_pro, p.pro_until
    into paying, until
  from public.profiles p
  where p.id = NEW.user_id;

  if coalesce(paying, false) or (until is not null and until > now()) then
    return NEW;
  end if;

  select count(*)
    into tried_count
  from public.wines w
  where w.user_id = NEW.user_id
    and w.status = 'tried'
    and w.id is distinct from NEW.id;

  if tried_count >= 20 then
    raise exception 'Free cellar is full.'
      using errcode = 'check_violation';
  end if;

  return NEW;
end;
$$;

revoke all on function private.enforce_free_cellar_cap() from public;
revoke all on function private.enforce_free_cellar_cap() from anon;
revoke all on function private.enforce_free_cellar_cap() from authenticated;
