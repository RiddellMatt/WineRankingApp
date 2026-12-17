-- Every profile save from the app failed with "infinite recursion detected
-- in policy for relation profiles" (42P17): the update policy's WITH CHECK
-- read public.profiles from inside a policy on public.profiles. Display
-- names, photos, the ranking choice, taste quiz results and push settings
-- all went through it.
--
-- The checks were also redundant: the profiles_protect_entitlements trigger
-- (private.protect_profile_entitlements) copies is_pro, pro_until, bonus
-- days and scans, the referral columns and the progress columns back from
-- the old row on every client update. So owners may update their own row,
-- and the trigger keeps the paid and earned columns out of reach.

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- private.reset_profile recreated the old self-referencing policy on every
-- reset. Take that block out of the function so a reset can't bring the
-- recursion back.
do $$
declare
  def text := pg_get_functiondef('private.reset_profile(text, boolean)'::regprocedure);
  patched text;
begin
  patched := regexp_replace(
    def,
    '\n  drop policy if exists profiles_update on public\.profiles;\n  create policy profiles_update on public\.profiles.*?\n    \);\n',
    E'\n',
    's'
  );
  if patched = def then
    if position('create policy profiles_update' in def) > 0 then
      raise exception 'reset_profile still creates profiles_update; update this migration';
    end if;
    return;
  end if;
  execute patched;
end
$$;
