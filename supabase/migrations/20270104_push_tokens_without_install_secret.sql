-- Issue #619: remove push tokens saved without an install secret.
--
-- Needs Matt's OK in chat before it is applied. No app build or edge function
-- depends on it, and it doesn't depend on an earlier migration still waiting.
-- Don't apply it on a Friday: a row also remembers that week's dinner nudge, so
-- a phone that registers again the same evening could get a second one.
--
-- What it does: deletes the rows of push_device_tokens that have no install
-- secret (20261216_push_token_install_secret.sql). A phone on a current build
-- saves its token again, with a secret, the next time the app starts signed in
-- with notifications allowed. Until then it gets no pushes. Notification
-- settings are on the profile and stay.
--
-- It changes nothing else: no rule, grant, function, column or other table, and
-- no row that has a secret. It can be run twice.
--
-- Right before and right after applying, count (read-only), and write both on
-- the pull request. Expect without_secret 0 after, and with_secret no lower:
--   select count(*) filter (where install_secret_hash is null)::int as without_secret,
--     count(*) filter (where install_secret_hash is not null)::int as with_secret
--   from public.push_device_tokens;
--
-- There is no undo: the deleted rows can't be restored. Each phone makes its own again.
--
-- Tested in scripts/push-token-cleanup.test.ts.

delete from public.push_device_tokens
where install_secret_hash is null;
