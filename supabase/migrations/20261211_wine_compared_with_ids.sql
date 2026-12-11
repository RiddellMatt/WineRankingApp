-- Save "Which did you like more?" answers on the wine they were given for, so
-- comparisons earn ranking XP (src/lib/playerLevel.ts) the same way on every
-- device and in friends' views of your level.
--
-- Wine ids, kept as text: an id can go stale when that bottle is deleted or a
-- guest cellar moves to an account, and only the count is used.
--
-- Apply before releasing the build that writes this column. Builds without it
-- don't send the column, so an upsert from them leaves it as it was.

alter table public.wines
  add column if not exists compared_with_ids text[] not null default '{}';

alter table public.wines
  drop constraint if exists wines_compared_with_ids_max;

alter table public.wines
  add constraint wines_compared_with_ids_max
  check (cardinality(compared_with_ids) <= 20);
