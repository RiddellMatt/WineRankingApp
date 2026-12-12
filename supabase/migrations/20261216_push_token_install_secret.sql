-- Push tokens remember a hash of the install's own secret, so another account
-- that learns a token can't take it over (docs/RELEASE_EVALUATION.md #8).
-- register-push-token works with or without this column. Safe to run twice.
alter table public.push_device_tokens
  add column if not exists install_secret_hash text;

-- The app reads its own token rows; the hash stays server-side.
revoke select on public.push_device_tokens from authenticated;
grant select (id, user_id, platform, token, created_at, updated_at)
  on public.push_device_tokens to authenticated;
