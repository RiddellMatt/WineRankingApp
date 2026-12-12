import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  decidePushTokenClaim,
  hashInstallSecret,
  normalizeInstallSecret,
} from '../supabase/functions/_shared/pushTokenClaim.ts'

const SECRET = '3f2b8c1e-4a5d-4e6f-9a0b-1c2d3e4f5a6b'

test('a new token is inserted', () => {
  assert.equal(decidePushTokenClaim(null, 'me', null), 'insert')
})

test('the same account can always refresh its own token', () => {
  assert.equal(decidePushTokenClaim({ user_id: 'me', install_secret_hash: 'x' }, 'me', null), 'update')
})

test('a legacy row without a secret can move accounts', () => {
  assert.equal(decidePushTokenClaim({ user_id: 'other', install_secret_hash: null }, 'me', null), 'update')
})

test('another account needs the matching install secret', async () => {
  const hash = await hashInstallSecret(SECRET)
  const row = { user_id: 'other', install_secret_hash: hash }
  assert.equal(decidePushTokenClaim(row, 'me', hash), 'update')
  assert.equal(decidePushTokenClaim(row, 'me', await hashInstallSecret(SECRET.replace('3', '4'))), 'refuse')
  assert.equal(decidePushTokenClaim(row, 'me', null), 'refuse')
})

test('install secrets are normalised and validated', () => {
  assert.equal(normalizeInstallSecret(` ${SECRET.toUpperCase()} `), SECRET)
  assert.equal(normalizeInstallSecret('short'), null)
  assert.equal(normalizeInstallSecret(42), null)
  assert.equal(normalizeInstallSecret(undefined), null)
})
