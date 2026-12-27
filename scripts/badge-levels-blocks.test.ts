import { PGlite, type Transaction } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  ASKED_BY_OWNER,
  ASKED_OWNER,
  BLOCKED_BY_OWNER,
  BLOCKED_OWNER,
  DECLINED,
  DIR,
  FRIEND,
  GUEST,
  id,
  OWNER,
  PEOPLE_SQL,
  RULES_SQL,
  schemaFiles,
  STRANGER,
  undoOf,
} from './support/friends-database.ts'

/**
 * Issue #613: a block covers badge levels, and every other read rule that lets
 * friends in.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and the
 * migrations, asked as the app asks: the `authenticated` role with the person's
 * id in the token. The auth schema is a stand-in. The people are named by what
 * they are to the owner; the two blocked ones still have an accepted friendship.
 */

const MIGRATION = '20270103_badge_levels_follow_blocks.sql'
const PEOPLE = [OWNER, FRIEND, ASKED_OWNER, ASKED_BY_OWNER, DECLINED, STRANGER, BLOCKED_BY_OWNER, BLOCKED_OWNER, GUEST]
const number = (person: string) => Number(person.slice(-3))
const EVENT = id(300)

const SETUP_SQL = [
  PEOPLE_SQL,
  // Ten tried wines each: enough for silver in First Pour, which the server checks.
  ...PEOPLE.flatMap((person) => [
    `insert into public.wines (id, user_id, name, type, rating, region, added_at)
      select ('00000000-0000-4000-8000-' || lpad((${number(person)} * 1000 + n)::text, 12, '0'))::uuid, '${person}', 'Wine ' || n, 'Red', 8, 'Region ' || n, 1798000000000
      from generate_series(1, 10) as n;`,
    `insert into public.user_badge_tiers (user_id, badge_id, tier, tier_rank) values ('${person}', 'first_pour', 'bronze', 1);`,
  ]),
  // Something of the owner's in every other table friends can read.
  `insert into public.user_journey_completions (user_id, journey_id) values ('${OWNER}', 'riesling-run');`,
  `insert into public.activity_events (id, user_id, event_type, payload) values ('${EVENT}', '${OWNER}', 'badge_unlock', '{"badge_title":"First Pour"}');`,
  `insert into public.activity_reactions (reactor_id, target_user_id, target_wine_id, event_type, reaction_type) values ('${FRIEND}', '${OWNER}', '${id(1001)}', 'logged', 'nice');`,
  `insert into public.activity_milestone_reactions (reactor_id, target_user_id, milestone_event_id, reaction_type) values ('${FRIEND}', '${OWNER}', '${EVENT}', 'nice');`,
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

const db = await database('latest')
test.after(() => db.close())

/** Runs on the shared database, then takes back everything it changed. */
async function trial(run: (tx: Transaction) => Promise<void>) {
  await db.transaction(async (tx) => {
    await run(tx)
    await tx.rollback()
  })
}

/** One request by this person's app, or by a signed-out one (null). */
async function as<T>(tx: Transaction, person: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [person ? JSON.stringify({ sub: person, role: 'authenticated' }) : ''])
  await tx.exec(`set local role ${person ? 'authenticated' : 'anon'}`)
  const { rows } = await tx.query<T>(sql, params)
  await tx.exec('reset role')
  return rows
}

type Level = { badge_id: string; tier: string; tier_rank: number }
/** What the app asks for in badgeDb.ts. */
const levels = (tx: Transaction, viewer: string | null, whose: string) =>
  as<Level>(tx, viewer, 'select badge_id, tier, tier_rank from public.user_badge_tiers where user_id = any($1) order by badge_id', [[whose]])

const BRONZE: Level[] = [{ badge_id: 'first_pour', tier: 'bronze', tier_rank: 1 }]

for (const [who, viewer, whose] of [
  ['the owner reads none of the badge levels of someone they blocked', OWNER, BLOCKED_BY_OWNER],
  ['someone the owner blocked reads none of the owner\'s', BLOCKED_BY_OWNER, OWNER],
  ['the owner reads none of the badge levels of someone who blocked them', OWNER, BLOCKED_OWNER],
  ['someone who blocked the owner reads none of the owner\'s', BLOCKED_OWNER, OWNER],
]) {
  test(`criterion 1: with an accepted friendship still stored, ${who}`, () => trial(async (tx) => {
    const { rows } = await tx.query(
      `select 1 from public.friendships where status = 'accepted' and requester_id in ($1, $2) and addressee_id in ($1, $2)`, [viewer, whose])
    assert.equal(rows.length, 1)
    assert.deepEqual(await levels(tx, viewer, whose), [])
  }))
}

for (const [who, viewer, sees] of [
  ['the owner', OWNER, true],
  ['an accepted friend', FRIEND, true],
  ['someone whose request is pending', ASKED_OWNER, false],
  ['someone the owner has asked', ASKED_BY_OWNER, false],
  ['someone whose request was declined', DECLINED, false],
  ['a stranger', STRANGER, false],
  ['a guest', GUEST, false],
  ['a signed-out request', null, false],
] as const) {
  test(`criterion 2: ${who} reads ${sees ? 'the badge levels' : 'none'}`, () => trial(async (tx) => {
    assert.deepEqual(await levels(tx, viewer, OWNER), sees ? BRONZE : [])
  }))
}

for (const [who, blocker, blocked] of [['the owner', OWNER, FRIEND], ['the friend', FRIEND, OWNER]]) {
  test(`criterion 3: a block by ${who} stops both reads, and removing it brings both back`, () => trial(async (tx) => {
    const both = async () => [await levels(tx, FRIEND, OWNER), await levels(tx, OWNER, FRIEND)]
    await as(tx, blocker, 'insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)', [blocker, blocked])
    assert.deepEqual(await both(), [[], []])
    await as(tx, blocker, 'delete from public.user_blocks where blocker_id = $1 and blocked_id = $2', [blocker, blocked])
    assert.deepEqual(await both(), [BRONZE, BRONZE])
  }))
}

/** What the data API makes of the upsert in badgeDb.ts: every column sent is set. */
const COLUMNS = ['user_id', 'badge_id', 'tier', 'tier_rank', 'updated_at', 'earned_generation']
const save = (tx: Transaction, person: string, rows: Level[]) =>
  as(tx, person, `insert into public.user_badge_tiers (${COLUMNS.join(', ')})
    values ${rows.map((_, r) => `(${COLUMNS.map((_, c) => `$${r * COLUMNS.length + c + 1}`).join(', ')})`).join(', ')}
    on conflict (user_id, badge_id) do update set ${COLUMNS.map((column) => `${column} = excluded.${column}`).join(', ')}
    returning 1`,
  rows.flatMap(({ badge_id, tier, tier_rank }) => [person, badge_id, tier, tier_rank, new Date().toISOString(), 0]))

for (const [who, person] of [['someone who has blocked and been blocked', OWNER], ['someone with no block', FRIEND]]) {
  test(`criterion 4: ${who} can add, raise and upsert their own levels`, () => trial(async (tx) => {
    await tx.query('delete from public.user_badge_tiers where user_id = $1', [person])
    assert.equal((await save(tx, person, BRONZE)).length, 1)
    assert.deepEqual(await levels(tx, person, person), BRONZE)

    // One request that adds a badge and raises another, sent twice as after a lost answer.
    const raised: Level[] = [{ badge_id: 'explorer', tier: 'silver', tier_rank: 2 }, { badge_id: 'first_pour', tier: 'silver', tier_rank: 2 }]
    for (let sent = 0; sent < 2; sent += 1) {
      assert.equal((await save(tx, person, raised)).length, 2)
      assert.deepEqual(await levels(tx, person, person), raised)
    }
  }))
}

const rules = async (on: PGlite) => (await on.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows

test('criteria 5 and 8: the migration changes only the one read rule, can run twice, touches no row, and its undo restores it', async (t) => {
  const old = await database('before')
  t.after(() => old.close())
  const stored = async () => (await old.query('select * from public.user_badge_tiers order by user_id, badge_id')).rows
  const [before, storedBefore] = [await rules(old), await stored()]
  const migration = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')

  await old.exec(migration)
  const after = await rules(old)
  assert.equal(after.length, before.length)
  const changed = after.filter((rule, i) => JSON.stringify(rule) !== JSON.stringify(before[i]))
  assert.deepEqual(changed.map(({ kind, name }) => `${kind} ${name}`), ['policy public.user_badge_tiers user_badge_tiers_select'])

  await old.exec(migration)
  assert.deepEqual(await rules(old), after, 'a second run changes nothing')
  assert.deepEqual(await stored(), storedBefore)

  await old.exec(undoOf(MIGRATION))
  assert.deepEqual(await rules(old), before)
  await old.exec(migration)
  assert.deepEqual(await rules(old), after, 'it can be applied again')
})

type Rule = { table: string; policy: string; qual: string }
/** Every read rule that uses are_friends, itself or through a function it calls. */
const friendRules = async (tx: Transaction) => (await tx.query<Rule>(`
  select tablename as table, policyname as policy, qual from pg_policies p
  where schemaname = 'public' and cmd in ('SELECT', 'ALL')
    and (qual ~ '\\mare_friends\\(' or exists (
      select 1 from pg_proc f
      where f.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
        and p.qual ~ ('\\m' || f.proname || '\\(') and f.prosrc ~ '\\mare_friends\\('))
  order by 1, 2`)).rows

/**
 * The tables where a block doesn't stop a read. It asks for rows instead of
 * reading the rules' text, in two ways:
 * - with the real functions, the two blocked people, whose friendship is still
 *   stored, ask for rows that name the owner. This finds a rule that gives the
 *   block check the wrong people, such as the same person twice.
 * - with everyone a friend and everyone blocked, someone else asks for every
 *   row. This finds a rule that lets rows through whatever the check answers.
 * The first way tries only blocks to and from the owner, on the rows in SETUP_SQL.
 */
async function readableDespiteBlock(tx: Transaction): Promise<string[]> {
  const tables = [...new Set((await friendRules(tx)).map((rule) => rule.table))]
  const ownersRows = async (viewer: string, table: string) =>
    (await as(tx, viewer, `select 1 from public.${table} as r where to_jsonb(r)::text like '%${OWNER}%'`)).length
  const found = new Set<string>()
  for (const table of tables) {
    for (const viewer of [BLOCKED_BY_OWNER, BLOCKED_OWNER]) {
      if (await ownersRows(viewer, table) > 0) found.add(table)
    }
  }

  const answer = (name: string, args: string, value: boolean) => tx.exec(
    `create or replace function private.${name}(${args}) returns boolean language sql stable security definer set search_path = public as 'select ${value}'`)
  await answer('are_friends', 'a uuid, b uuid', true)
  for (const table of tables) {
    // The stranger has wines and a badge of their own, so rows are counted against what they read as nobody's friend.
    const count = async () => (await as(tx, STRANGER, `select 1 from public.${table}`)).length
    await answer('are_friends', 'a uuid, b uuid', false)
    await answer('users_are_blocked', 'a uuid, b uuid', false)
    const own = await count()
    await answer('are_friends', 'a uuid, b uuid', true)
    assert.ok(await count() > own, `${table}: no row for a friend to read, so this proves nothing. Add one to SETUP_SQL.`)
    // Without this, a table with no row naming the owner would pass the first way unasked.
    for (const viewer of [BLOCKED_BY_OWNER, BLOCKED_OWNER]) {
      assert.ok(await ownersRows(viewer, table) > 0, `${table}: no row naming the owner. Add one to SETUP_SQL.`)
    }
    await answer('users_are_blocked', 'a uuid, b uuid', true)
    if (await count() > own) found.add(table)
  }
  return tables.filter((table) => found.has(table))
}

test('criterion 7: every read rule that uses are_friends also checks blocks', () => trial(async (tx) => {
  const tables = (await friendRules(tx)).map(({ table }) => table)
  assert.ok(tables.includes('user_badge_tiers') && tables.includes('wines'), `found ${tables}`)
  assert.deepEqual(await readableDespiteBlock(tx), [])
}))

/** A call to users_are_blocked, with brackets up to two deep inside it. */
const BLOCK_CHECK = /private\.users_are_blocked\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g
const found = await db.transaction((tx) => friendRules(tx))
for (const { table, policy, qual } of found) {
  test(`criterion 7 can fail: it names ${table} when ${policy} loses its block check`, () => trial(async (tx) => {
    const loose = qual.replace(BLOCK_CHECK, 'false')
    assert.notEqual(loose, qual)
    await tx.exec(`alter policy ${policy} on public.${table} using (${loose})`)
    assert.deepEqual(await readableDespiteBlock(tx), [table])
  }))

  test(`criterion 7 can fail: it names ${table} when ${policy} passes the block check the same person twice`, () => trial(async (tx) => {
    const wrong = qual.replace(BLOCK_CHECK, 'private.users_are_blocked(auth.uid(), auth.uid())')
    assert.notEqual(wrong, qual)
    await tx.exec(`alter policy ${policy} on public.${table} using (${wrong})`)
    assert.deepEqual(await readableDespiteBlock(tx), [table])
  }))
}

test('criterion 7 can fail: it names a table given a new, second read rule for friends without a block check', () => trial(async (tx) => {
  await tx.exec('create policy test_second_rule on public.wines for select to authenticated using (private.are_friends(auth.uid(), user_id))')
  assert.deepEqual(await readableDespiteBlock(tx), ['wines'])
}))

test('criterion 10: the check written in the migration answers yes', async () => {
  const text = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
  const check = text.slice(text.indexOf('--   select'), text.indexOf('-- Tested in')).split('\n').map((line) => line.replace(/^--\s*/, '')).join('\n')
  assert.deepEqual((await db.query(check)).rows, [{ reads: true, checks_blocks: true, same_as_journeys: true }])
})
