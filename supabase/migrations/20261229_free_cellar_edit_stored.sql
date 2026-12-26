-- A free account with a full cellar can edit the wines it already holds (#581).
-- The app saves with an upsert, and Postgres runs the BEFORE INSERT trigger
-- before it sees that the row exists, so every edit past the cap was refused.
-- An insert of a wine the same account already has as tried now passes, because
-- it can't raise the count. Otherwise the same as
-- 20261219_free_cellar_cap_20.sql: the cap stays 20, and a new tried wine, or
-- a wishlist bottle moved into a full cellar, is still refused. The trigger is
-- unchanged. No app code depends on this.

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

  -- An upsert of a stored wine arrives here as an insert first. It adds nothing.
  if TG_OP = 'INSERT' and exists (
    select 1 from public.wines w
    where w.id = NEW.id and w.user_id = NEW.user_id and w.status = 'tried'
  ) then
    return NEW;
  end if;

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

-- To undo: run the "create or replace function" statement in
-- 20261219_free_cellar_cap_20.sql again.
