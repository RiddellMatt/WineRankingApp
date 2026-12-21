import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * Guards issue #396: `signed_up` is claimed once per account on the server.
 * Replays supabase/migrations in filename order and checks what is live after
 * the last one. The behaviour itself (true once, false after, one winner when
 * concurrent, the 7-day guard, the direct-update lock) was checked against
 * Postgres 16 when the migration was written; see the pull request.
 */

const DIR = 'supabase/migrations'
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((file) => ({ file, sql: readFileSync(`${DIR}/${file}`, 'utf8').replace(/--[^\n]*/g, '') }))

/** The body of the last `create function <name>` across all migrations. */
function latestFunction(name: string): { file: string; header: string; body: string } {
  let found: { file: string; header: string; body: string } | null = null
  const head = new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${name.replace('.', '\\.')}\\s*\\(`, 'gi')
  for (const { file, sql } of files) {
    let match: RegExpExecArray | null
    while ((match = head.exec(sql))) {
      const rest = sql.slice(match.index)
      const open = /\bas\s+(\$[\w]*\$)/i.exec(rest)
      if (!open) continue
      const start = open.index + open[0].length
      const end = rest.indexOf(open[1], start)
      found = { file, header: rest.slice(0, open.index), body: rest.slice(start, end) }
    }
  }
  assert.ok(found, `${name} is defined`)
  return found
}

test('profiles.signup_event_sent_at is added and every existing profile is backfilled', () => {
  const migration = files.find((f) => /add\s+column\s+if\s+not\s+exists\s+signup_event_sent_at\s+timestamptz/i.test(f.sql))
  assert.ok(migration, 'a migration adds the column')
  assert.match(
    migration.sql,
    /update\s+public\.profiles\s+set\s+signup_event_sent_at\s*=\s*coalesce\(created_at,\s*now\(\)\)\s+where\s+signup_event_sent_at\s+is\s+null/i,
  )
  assert.doesNotMatch(migration.sql, /signup_event_sent_at\s+timestamptz\s+(not\s+null|default)/i, 'new profiles start null')
})

test('the app cannot set or clear the flag through a profile update', () => {
  const guard = latestFunction('private.protect_profile_entitlements')
  assert.match(guard.body, /new\.signup_event_sent_at\s*:=\s*old\.signup_event_sent_at/)
})

test('claim_signup_event claims once, for the caller only, and only for a recent account', () => {
  const claim = latestFunction('public.claim_signup_event')
  assert.match(claim.header, /returns\s+boolean/i)
  assert.match(claim.header, /security\s+definer/i)
  assert.match(claim.header, /set\s+search_path\s*=/i)
  assert.match(claim.body, /uid\s+uuid\s*:=\s*auth\.uid\(\)/i)
  assert.match(claim.body, /where\s+id\s*=\s*uid\s+and\s+signup_event_sent_at\s+is\s+null/i)
  assert.match(claim.body, /u\.created_at\s*>\s*now\(\)\s*-\s*interval\s+'7 days'/i, 'server-clock 7-day guard (CEO note)')
  assert.match(claim.body, /set_config\('decanti\.profile_guard',\s*'off',\s*true\)/i, 'guard off for this transaction only')
  const all = files.map((f) => f.sql).join('\n')
  assert.match(all, /revoke\s+execute\s+on\s+function\s+public\.claim_signup_event\(\)\s+from\s+anon,\s*public/i)
  assert.match(all, /grant\s+execute\s+on\s+function\s+public\.claim_signup_event\(\)\s+to\s+authenticated\s*;/i)
})

test('the app asks the server for the claim and passes it to analytics', () => {
  const auth = readFileSync('src/context/AuthContext.tsx', 'utf8')
  assert.match(auth, /rpc\('claim_signup_event'\)/)
  assert.match(auth, /claimSignup:\s*claimSignupEvent/)
  assert.doesNotMatch(auth, /createdAt:\s*user\.created_at/, 'the phone clock is no longer used for signed_up')
})
