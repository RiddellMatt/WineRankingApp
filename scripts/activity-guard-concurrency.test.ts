import { PGlite } from '@electric-sql/pglite'
import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { DECLINED, DIR, FRIEND, OWNER, PEOPLE_SQL, RULES_SQL, schemaFiles, STRANGER } from './support/friends-database.ts'
import { missingPrograms, startApi, token, type Api } from './support/postgrest.ts'

/**
 * Issue #802: the same badge or journey, sent twice at the same moment, is saved
 * once and tells each friend once.
 *
 * The first request is a psql session that holds its transaction open. The second
 * is supabase-js through PostgREST, as the app sends it, while the first is still
 * open. So the overlap is certain, not a matter of timing. Needs the programs
 * scripts/support/postgrest.ts names. The two tests of the migration file itself
 * run in memory, everywhere.
 */

const MIGRATION = '20270110_activity_guard_lock.sql'
const PREVIOUS = '20270106_activity_guard_tier_rank_grant.sql'
const migration = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')

/** The undo the migration names: the function as it was. */
const original = (() => {
  const text = readFileSync(`${DIR}/20261213_security_audit_fixes.sql`, 'utf8')
  const start = text.indexOf('create or replace function private.guard_activity_event()')
  return text.slice(start, text.indexOf('$$;', start) + 3)
})()

/**
 * The owner has two friends. The stranger has none, so nothing but the guard can
 * make their requests wait: storing a notice may take a lock of its own (#614).
 */
const SETUP_SQL = [
  PEOPLE_SQL,
  `update public.friendships set status = 'accepted' where requester_id = '${DECLINED}';`,
  ...[OWNER, STRANGER, FRIEND].flatMap((person, p) => [
    `update public.profiles set is_pro = true where id = '${person}';`,
    `insert into public.wines (id, user_id, name, type, rating, region, added_at)
      select ('00000000-0000-4000-8000-' || lpad((${(p + 1) * 1000} + n)::text, 12, '0'))::uuid, '${person}', 'Wine ' || n, 'Red', 8, 'Region 1', 1798000000000
      from generate_series(1, 10) as n;`,
    `insert into public.user_badge_tiers (user_id, badge_id, tier, tier_rank) values ('${person}', 'first_pour', 'silver', 2);`,
    `insert into public.user_journey_completions (user_id, journey_id) values ('${person}', 'riesling'), ('${person}', 'napa');`,
  ]),
].join('\n')

interface Entry { person: string; type: 'badge_unlock' | 'journey_complete'; payload: Record<string, string> }
const badge = (person: string, tier = 'bronze'): Entry => ({ person, type: 'badge_unlock', payload: { badge_id: 'first_pour', badge_title: 'x', badge_icon: 'x', tier, previous_tier: 'locked' } })
const journey = (person: string, id = 'riesling'): Entry => ({ person, type: 'journey_complete', payload: { journey_id: id, journey_title: 'x', journey_icon: 'x' } })

const pause = () => new Promise((resolve) => setTimeout(resolve, 50))
async function until(ready: () => boolean, what: string) {
  for (const end = Date.now() + 30_000; Date.now() < end; await pause()) if (ready()) return
  throw new Error(`${what}: not in 30 seconds`)
}

/** A request on its own connection, its entry stored but not saved until it ends. */
async function openRequest(api: Api, { person, type, payload }: Entry) {
  const [port, bin] = [api.sql('show port'), api.sql(`select setting from pg_config where name = 'BINDIR'`)]
  const psql = spawn(join(bin, 'psql'), ['-h', '127.0.0.1', '-p', port, '-U', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1'])
  let [out, problems] = ['', '']
  psql.stdout.on('data', (text) => (out += text))
  psql.stderr.on('data', (text) => (problems += text))
  psql.stdin.on('error', () => undefined)
  const closed = new Promise<number | null>((resolve) => psql.on('close', resolve))
  psql.stdin.write(`begin;
    select set_config('request.jwt.claims', '{"sub":"${person}","role":"authenticated"}', true);
    set local role authenticated;
    insert into public.activity_events (user_id, event_type, payload) values ('${person}', '${type}', '${JSON.stringify(payload)}');
    select 'stored';\n`)
  try {
    await until(() => out.includes('stored') || psql.exitCode !== null, 'the first request')
    // With push not set up here, warnings are expected; a refusal ends the session.
    assert.match(out, /stored/, problems)
  } catch (error) {
    psql.kill()
    throw error
  }
  return {
    kill: () => psql.kill(),
    end: async (how: 'commit' | 'rollback') => {
      psql.stdin.end(`${how};\n`)
      assert.equal(await closed, 0, problems)
    },
  }
}

/** What activityEventsDb.ts sends. */
const send = async (api: Api, { person, type, payload }: Entry) => {
  const app = createClient(api.url, token({ role: 'authenticated', sub: person }), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(String(input).replace('/rest/v1', ''), init) },
  })
  const { error, status } = await app.from('activity_events').insert({ user_id: person, event_type: type, payload })
  return { error, status }
}

/** Sends the second while the first is open, then ends the first. */
async function overlap(api: Api, first: Entry, second: Entry, how: 'commit' | 'rollback' = 'commit') {
  api.sql('delete from public.activity_events; delete from public.notifications;')
  const open = await openRequest(api, first)
  try {
    let answered = false
    const answer = send(api, second).finally(() => (answered = true))
    const waiting = () => api.sql(`select count(*) from pg_stat_activity where wait_event_type = 'Lock' and wait_event = 'advisory'`) === '1'
    let waited = false
    await until(() => answered || (waited = waiting()), 'the second request')
    await open.end(how)
    assert.deepEqual(await answer, { error: null, status: 201 })
    return {
      waited,
      entries: Number(api.sql('select count(*) from public.activity_events')),
      notified: api.sql('select recipient_id from public.notifications order by 1').split('\n').filter(Boolean),
    }
  } finally {
    open.kill()
  }
}

const skip = missingPrograms()

test('the bug: without the migration, two at once are both saved, and friends are told twice', { skip }, async (t) => {
  const api = await startApi([...schemaFiles(PREVIOUS).map(({ sql }) => sql), SETUP_SQL])
  t.after(() => api.stop())
  for (const entry of [badge(OWNER), journey(OWNER)]) {
    assert.deepEqual(await overlap(api, entry, entry), { waited: false, entries: 2, notified: [FRIEND, FRIEND, DECLINED, DECLINED] }, entry.type)
  }
})

test('two requests at once, with every migration', { skip }, async (t) => {
  const api = await startApi([...schemaFiles().map(({ sql }) => sql), SETUP_SQL])
  t.after(() => api.stop())

  for (const [what, entry] of [['criterion 2: the same badge', badge(OWNER)], ['criterion 3: the same journey', journey(OWNER)]] as const) {
    await t.test(`${what} is saved once, each friend is told once, and neither request fails`, async () => {
      assert.deepEqual(await overlap(api, entry, entry), { waited: true, entries: 1, notified: [FRIEND, DECLINED] })
    })
    await t.test(`${what}: when the first is not saved after all, the second is`, async () => {
      assert.deepEqual(await overlap(api, entry, entry, 'rollback'), { waited: true, entries: 1, notified: [FRIEND, DECLINED] })
    })
  }

  for (const [what, first, second] of [
    ['a different tier', badge(STRANGER), badge(STRANGER, 'silver')],
    ['a different journey', journey(STRANGER), journey(STRANGER, 'napa')],
    ['a journey next to a badge', badge(STRANGER), journey(STRANGER)],
    ["another person's same badge", badge(STRANGER), badge(FRIEND)],
    ["another person's same journey", journey(STRANGER), journey(FRIEND)],
  ] as const) {
    await t.test(`criterion 4: ${what} is saved without waiting`, async () => {
      const { waited, entries } = await overlap(api, first, second)
      assert.deepEqual({ waited, entries }, { waited: false, entries: 2 })
    })
  }
})

type Rule = { kind: string; name: string; is: string }
const rules = async (db: PGlite) => (await db.query<Rule>(RULES_SQL)).rows

test('criteria 1 and 6: only the guard changes, only by the lock; it can run twice, and the undo and the check work', async (t) => {
  const db = await PGlite.create()
  t.after(() => db.close())
  for (const { sql } of schemaFiles(PREVIOUS)) await db.exec(sql)
  const lines = migration.split('\n')
  const from = lines.findIndex((line) => line.startsWith('-- Check, before and after'))
  const check = lines.slice(from + 1, lines.findIndex((line, i) => i > from && !line.startsWith('--   '))).map((line) => line.slice(5)).join('\n')
  const [bodyBefore, bodyAfter] = migration.match(/\b[0-9a-f]{32}\b/g)!
  type Answer = { body: string; definer: boolean; config: string[]; grants: string }
  const answer = async () => (await db.query<Answer>(check)).rows[0]

  const old = await rules(db)
  const was = await answer()
  assert.deepEqual({ ...was, grants: '' }, { body: bodyBefore, definer: false, config: ['search_path=public'], grants: '' })

  await db.exec(migration)
  const after = await rules(db)
  assert.equal(after.length, old.length)
  assert.deepEqual(after.filter((rule, i) => JSON.stringify(rule) !== JSON.stringify(old[i])).map(({ kind, name }) => `${kind} ${name}`), ['function private.guard_activity_event()'])
  assert.deepEqual(await answer(), { ...was, body: bodyAfter })

  await db.exec(migration)
  assert.deepEqual(await rules(db), after, 'a second run changes nothing')
  await db.exec(original)
  assert.deepEqual(await rules(db), old, 'the undo puts back what was there')
})

test('the new function is the old one plus the two locks', () => {
  const code = (text: string) => text.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim()
  const locks = / perform pg_advisory_xact_lock\(hashtextextended\( 'activity_event:' .*?, 0\)\);/g
  assert.equal(code(migration).match(locks)?.length, 2)
  assert.equal(code(migration).replace(locks, ''), code(original))
})
