import { PGlite, type Transaction } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  BLOCKED_BY_OWNER,
  BLOCKED_OWNER,
  DIR,
  email,
  FRIEND,
  OWNER,
  PEOPLE_SQL,
  RULES_SQL,
  schemaFiles,
  STRANGER,
  undoOf,
} from './support/friends-database.ts'

/**
 * Issue #794: an earned badge reaches the friends feed.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and the
 * migrations in order, asked as the app asks: the `authenticated` role with the
 * person's id in the token. The auth schema is a stand-in. The people are named
 * by what they are to the owner; the two blocked ones still have an accepted
 * friendship.
 */

const MIGRATION = '20270106_activity_guard_tier_rank_grant.sql'
const migration = () => readFileSync(`${DIR}/${MIGRATION}`, 'utf8')

/** 50 tried wines: platinum in First Pour (stored as gold with rank 4), not diamond. */
const SETUP_SQL = [
  PEOPLE_SQL,
  `update public.profiles set is_pro = true where id = '${OWNER}';`,
  `insert into public.wines (id, user_id, name, type, rating, region, added_at)
    select ('00000000-0000-4000-8000-' || lpad((1000 + n)::text, 12, '0'))::uuid, '${OWNER}', 'Wine ' || n, 'Red', 8, 'Region 1', 1798000000000
    from generate_series(1, 50) as n;`,
  `insert into public.user_badge_tiers (user_id, badge_id, tier, tier_rank) values ('${OWNER}', 'first_pour', 'gold', 4);`,
  `insert into public.user_journey_completions (user_id, journey_id) values ('${OWNER}', 'riesling');`,
  // Setting up friends sent some; only what milestones send is counted here.
  'delete from public.notifications;',
].join('\n')

async function database(state: 'before' | 'latest'): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of schemaFiles()) {
    if (state === 'before' && /^\d/.test(name) && name >= MIGRATION) continue
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  await db.exec(SETUP_SQL)
  return db
}

const before = await database('before')
const latest = await database('latest')
test.after(() => Promise.all([before.close(), latest.close()]))

/** Runs on a shared database, then takes back everything it changed. */
async function trial(run: (tx: Transaction) => Promise<void>, db = latest) {
  await db.transaction(async (tx) => {
    await run(tx)
    await tx.rollback()
  })
}

/** One request by this person's app. A refused one leaves the trial usable. */
async function as<T>(tx: Transaction, person: string, sql: string, params: unknown[] = []): Promise<T[]> {
  await tx.exec('savepoint request')
  try {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: person, role: 'authenticated' })])
    await tx.exec('set local role authenticated')
    const { rows } = await tx.query<T>(sql, params)
    await tx.exec('reset role')
    return rows
  } catch (error) {
    await tx.exec('rollback to savepoint request')
    throw error
  }
}

type Payload = Record<string, unknown>
type Event = { user_id: string; event_type: string; payload: Payload }
/** What activityEventsDb.ts sends. */
const record = (tx: Transaction, type: string, payload: Payload, { sender = OWNER, whose = sender } = {}) =>
  as(tx, sender, 'insert into public.activity_events (user_id, event_type, payload) values ($1, $2, $3)', [whose, type, JSON.stringify(payload)])
const badge = (tier: string, more: Payload = {}) => ({ badge_id: 'first_pour', badge_title: 'x', badge_icon: 'x', tier, previous_tier: 'locked', ...more })

const EVENTS = 'select user_id, event_type, payload from public.activity_events'
const stored = async (tx: Transaction) => (await tx.query<Event>(EVENTS)).rows
type Notice = { recipient_id: string; actor_id: string; type: string; payload: Payload }
const notices = async (tx: Transaction) => (await tx.query<Notice>('select recipient_id, actor_id, type, payload from public.notifications')).rows

/** The title and icon are the server's, whatever the app sent. */
const saved = (tier: string): Event => ({
  user_id: OWNER,
  event_type: 'badge_unlock',
  payload: { badge_id: 'first_pour', badge_title: 'First Pour', badge_icon: '🍷', tier, previous_tier: 'locked' },
})

test('the bug: without the migration, an earned badge is refused', () => trial(async (tx) => {
  await assert.rejects(record(tx, 'badge_unlock', badge('bronze')), { code: '42501', message: 'permission denied for function badge_tier_rank' })
  assert.deepEqual(await stored(tx), [])
}, before))

test('criterion 1: an earned badge saves one row, with title and icon from the server', () => trial(async (tx) => {
  await record(tx, 'badge_unlock', badge('bronze', { badge_title: 'Made up', badge_icon: '💥', extra: 'text' }))
  assert.deepEqual(await stored(tx), [saved('bronze')])
}))

test('criterion 2: sent again, it succeeds and adds no row and no notification', () => trial(async (tx) => {
  await record(tx, 'badge_unlock', badge('bronze'))
  const first = await notices(tx)
  assert.equal(first.length, 1)
  await record(tx, 'badge_unlock', badge('bronze'))
  assert.deepEqual(await stored(tx), [saved('bronze')])
  assert.deepEqual(await notices(tx), first)
}))

for (const [what, type, payload, message, people] of [
  ['a tier above the earned one', 'badge_unlock', badge('diamond'), 'Badge tier is not earned yet.', {}],
  ['a badge with no level at all', 'badge_unlock', badge('bronze', { badge_id: 'host' }), 'Badge tier is not earned yet.', {}],
  ["a tier only someone else has earned", 'badge_unlock', badge('bronze'), 'Badge tier is not earned yet.', { sender: FRIEND }],
  ['an unknown tier', 'badge_unlock', badge('mythic'), 'Unknown badge tier.', {}],
  ['a locked tier', 'badge_unlock', badge('locked'), 'Unknown badge tier.', {}],
  ['an unknown badge', 'badge_unlock', badge('bronze', { badge_id: 'made_up' }), 'Unknown badge.', {}],
  ["another person's user_id", 'badge_unlock', badge('bronze'), 'Milestones can only be recorded for your own account.', { sender: FRIEND, whose: OWNER }],
  ['a journey that is not complete', 'journey_complete', { journey_id: 'napa' }, 'Journey is not complete yet.', {}],
] as const) {
  test(`criterion 3: ${what} is refused, and nothing is stored or sent`, () => trial(async (tx) => {
    await assert.rejects(record(tx, type, payload, people), { code: '23514', message })
    assert.deepEqual(await stored(tx), [])
    assert.deepEqual(await notices(tx), [])
  }))
}

test('criterion 4: an earned platinum tier, stored as gold with rank 4, saves as platinum', () => trial(async (tx) => {
  const { rows } = await tx.query('select tier, tier_rank from public.user_badge_tiers where user_id = $1', [OWNER])
  assert.deepEqual(rows, [{ tier: 'gold', tier_rank: 4 }])
  await record(tx, 'badge_unlock', badge('platinum'))
  assert.deepEqual(await stored(tx), [saved('platinum')])
}))

for (const [state, db] of [['before', before], ['after', latest]] as const) {
  test(`criterion 5: a completed journey saves, ${state} the migration`, () => trial(async (tx) => {
    await record(tx, 'journey_complete', { journey_id: 'riesling', journey_title: 'x', journey_icon: 'x' })
    assert.deepEqual(await stored(tx), [
      { user_id: OWNER, event_type: 'journey_complete', payload: { journey_id: 'riesling', journey_title: 'Riesling Run', journey_icon: '🍇' } },
    ])
  }, db))
}

test('criterion 6: a friend reads the badge and gets one notice; blocked people and a stranger get neither', () => trial(async (tx) => {
  await record(tx, 'badge_unlock', badge('bronze'))
  assert.deepEqual(await as(tx, FRIEND, EVENTS), [saved('bronze')])
  for (const person of [BLOCKED_BY_OWNER, BLOCKED_OWNER, STRANGER]) assert.deepEqual(await as(tx, person, EVENTS), [], person)
  assert.deepEqual(await notices(tx), [
    { recipient_id: FRIEND, actor_id: OWNER, type: 'friend_badge_unlock', payload: saved('bronze').payload },
  ])
}))

type Rule = { kind: string; name: string; is: string }
/** Every rule, plus who may use each schema and what new objects are granted. */
const rules = async (db: Pick<PGlite, 'query'>) => [
  ...(await db.query<Rule>(RULES_SQL)).rows,
  ...(await db.query<Rule>(`
    select 'schema' as kind, nspname::text as name, coalesce(nspacl::text, '') as is from pg_namespace where nspname in ('public', 'private')
    union all select 'default grant', format('%s %s', defaclnamespace::regnamespace, defaclobjtype), defaclacl::text from pg_default_acl
    order by 1, 2`)).rows,
]

test('criterion 7: the migration adds that one grant and changes nothing else, can run twice, and its undo restores it', async (t) => {
  const db = await database('before')
  t.after(() => db.close())
  const old = await rules(db)
  await db.exec(migration())
  const after = await rules(db)
  const changed = after.filter((rule, i) => JSON.stringify(rule) !== JSON.stringify(old[i]))
  assert.equal(after.length, old.length)
  assert.deepEqual(changed.map(({ kind, name }) => `${kind} ${name}`), ['function private.badge_tier_rank(text)'])
  const was = old.find(({ name }) => name === changed[0].name)!.is
  assert.equal(changed[0].is.replace(/authenticated=X\/\w+,?/, ''), was, 'only the grant to authenticated is new')

  await db.exec(migration())
  assert.deepEqual(await rules(db), after, 'a second run changes nothing')
  await db.exec(undoOf(MIGRATION))
  assert.deepEqual(await rules(db), old)
  await db.exec(migration())
  assert.deepEqual(await rules(db), after, 'it can be applied again')
})

test('the checks written in the migration answer as it says, and store nothing', async () => {
  const text = migration()
  const lines = (from: string, to: string) =>
    text.slice(text.indexOf(from), text.indexOf(to)).split('\n').filter((line) => line.startsWith('--   ')).map((line) => line.slice(5)).join('\n')
  const mayRank = lines('-- Check 1', '-- Check 2')
  assert.deepEqual((await before.query(mayRank)).rows, [{ may_rank: false }])
  assert.deepEqual((await latest.query(mayRank)).rows, [{ may_rank: true }])

  const insert = lines('-- Check 2', '-- Tested in').replace('testdecanti@gmail.com', email(OWNER))
  const results = await latest.exec(insert)
  assert.deepEqual(results.flatMap(({ rows }) => rows).slice(1), [{ event_type: 'badge_unlock', payload: saved('bronze').payload }])
  assert.deepEqual((await latest.query(`select (select count(*)::int from public.activity_events) as events, (select count(*)::int from public.notifications) as notices`)).rows, [{ events: 0, notices: 0 }])
})

/**
 * Issue #801: pasting scripts/reset-profile.sql into the SQL editor leaves the
 * grant in place. Each test pastes the whole file after every migration.
 */
const RESET_SCRIPT = readFileSync('scripts/reset-profile.sql', 'utf8')
const MAY_RANK = `select who, has_function_privilege(who, 'private.badge_tier_rank(text)', 'execute') as may_rank from unnest(array['anon', 'authenticated']) as who order by who`
const GRANTED = [{ who: 'anon', may_rank: false }, { who: 'authenticated', may_rank: true }]

for (const times of [1, 2]) {
  test(`#801 criteria 1 to 3: reset-profile.sql pasted ${times === 1 ? 'once' : 'twice'} leaves earned badges working`, () => trial(async (tx) => {
    for (let n = 0; n < times; n++) await tx.exec(RESET_SCRIPT)
    assert.deepEqual((await tx.query(MAY_RANK)).rows, GRANTED)
    await assert.rejects(record(tx, 'badge_unlock', badge('diamond')), { code: '23514', message: 'Badge tier is not earned yet.' })
    assert.deepEqual(await stored(tx), [])
    await record(tx, 'badge_unlock', badge('bronze'))
    assert.deepEqual(await stored(tx), [saved('bronze')])
  }))
}

test('#801 criterion 4: pasting reset-profile.sql changes no function, who may call it, or any other rule', () => trial(async (tx) => {
  const old = await rules(tx)
  await tx.exec(RESET_SCRIPT)
  assert.deepEqual(await rules(tx), old)
}))

test("#801 criterion 5: reset-profile.sql still runs where the authenticated role doesn't exist", () => trial(async (tx) => {
  await tx.exec('drop owned by authenticated; drop role authenticated;')
  await tx.exec(RESET_SCRIPT)
  assert.deepEqual((await tx.query(`select to_regrole('authenticated') as role, to_regprocedure('private.reset_profile(text, boolean)') is not null as installed`)).rows, [{ role: null, installed: true }])
}))
