-- Taste quiz: the starting taste profile someone builds at sign-up and can
-- retake from settings. Written by the owner through the existing
-- profiles_update policy; read by anyone who can view the profile
-- (profiles_select), so friends see the taste summary on their profile.
-- Shape: TastePrior in src/lib/tasteQuiz.ts.

alter table public.profiles
  add column if not exists taste_prior jsonb;

alter table public.profiles
  drop constraint if exists profiles_taste_prior_shape;
alter table public.profiles
  add constraint profiles_taste_prior_shape check (
    taste_prior is null
    or (
      jsonb_typeof(taste_prior) = 'object'
      and pg_column_size(taste_prior) <= 4096
    )
  );

comment on column public.profiles.taste_prior is
  'Taste quiz result (src/lib/tasteQuiz.ts TastePrior). Owner-written; visible to whoever can view the profile.';
