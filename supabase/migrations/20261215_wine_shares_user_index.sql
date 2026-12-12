-- Index the wine_shares foreign key the advisor flagged
-- (0001_unindexed_foreign_keys). Deleting a profile cascades to its shares, and
-- the select policy filters by user_id. Safe to run twice.
create index if not exists wine_shares_user_idx
  on public.wine_shares (user_id);
