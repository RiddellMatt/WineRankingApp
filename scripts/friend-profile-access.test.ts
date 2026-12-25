import { PGlite } from '@electric-sql/pglite'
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
  email,
  FRIEND,
  GUEST,
  id,
  OWNER,
  PEOPLE_SQL,
  PHOTO,
  RULES_SQL,
  schemaFiles,
  STEP_1,
  STEP_2,
  STRANGER,
  undoOf,
} from './support/friends-database.ts'

/**
 * Issue #593: who can read what of a profile, and the friend lookup limit.
 *
 * Builds a real Postgres (PGlite, in memory) from supabase/schema.sql and every
 * migration in order, and asks as each person would: with the `authenticated`
 * role and their id in the token. The auth and storage schemas are stand-ins.
 * This proves the policies, grants and functions; friend-lookup-http.test.ts
 * proves the limit through the find-friend code and a real PostgREST. One
 * connection, so not two lookups at the same moment.
 */

async function database(upTo?: string): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of schemaFiles(upTo)) {
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  await db.exec(PEOPLE_SQL)
  return db
}

/** What this person's app gets back: their role, their id, one request. `null` is a request with only the public key. */
async function as(db: PGlite, person: string | null, sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  return db.transaction(async (tx) => {
    const claims = person ? { sub: person, role: 'authenticated', is_anonymous: person === GUEST } : { role: 'anon' }
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)])
    await tx.exec(`set local role ${person ? 'authenticated' : 'anon'}`)
    return (await tx.query<Record<string, unknown>>(sql, params)).rows
  })
}

const FRIEND_PROFILES = 'select * from public.friend_profiles($1)'
const LOOKUP = 'select public.find_profile_by_email($1) as found'
/** What installed builds ask for. */
const INSTALLED_BUILD = 'select id, display_name, email, avatar_url, is_pro, ranking_preference from public.profiles where id = any($1)'
const COUNT = 'select public.count_friend_lookup($1) as allowed'
const RESULT = 'select * from public.friend_lookup_result($1, $2)'

/** The edge function's own database calls, made with the service role. */
async function asServer(db: PGlite, sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role service_role')
    return (await tx.query<Record<string, unknown>>(sql, params)).rows
  })
}

const before = await database('20261225_share_cards_bucket_limits.sql')
const step1 = await database(STEP_1)
const step2 = await database(STEP_2)
// With whatever came later, so a new migration can't quietly open this again.
const latest = await database()
test.after(async () => {
  await Promise.all([before.close(), step1.close(), step2.close(), latest.close()])
})

const everyStep = [['step 1', step1], ['step 2', step2], ['latest', latest]] as const
const ownerOnly = [['step 2', step2], ['latest', latest]] as const

for (const [when, db] of everyStep) {
  test(`${when}: friends get id, name, photo and taste; pending requests get no taste; nobody else gets anything`, async () => {
    const shared = { id: OWNER, display_name: 'Name 1', avatar_url: PHOTO }
    const full = { ...shared, taste_prior: { v: 1 } }
    const pending = { ...shared, taste_prior: null }
    const expected: [string, string, object[]][] = [
      ['owner', OWNER, [full]],
      ['friend', FRIEND, [full]],
      ['pending, they asked', ASKED_OWNER, [pending]],
      ['pending, they were asked', ASKED_BY_OWNER, [pending]],
      ['declined', DECLINED, []],
      ['stranger', STRANGER, []],
      ['blocked by the owner', BLOCKED_BY_OWNER, []],
      ['blocked the owner', BLOCKED_OWNER, []],
      ['guest', GUEST, []],
    ]
    for (const [who, person, rows] of expected) assert.deepEqual(await as(db, person, FRIEND_PROFILES, [[OWNER]]), rows, who)
  })

  test(`${when}: a list of ids returns only the people that person may see`, async () => {
    const everyone = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id)
    const seen = async (person: string) => (await as(db, person, FRIEND_PROFILES, [everyone])).map((row) => row.id).sort()
    assert.deepEqual(await seen(OWNER), [OWNER, FRIEND, ASKED_OWNER, ASKED_BY_OWNER])
    assert.deepEqual(await seen(FRIEND), [OWNER, FRIEND])
    assert.deepEqual(await seen(STRANGER), [STRANGER])
  })

  test(`${when}: the owner still reads and edits their own profile`, async () => {
    assert.equal((await as(db, OWNER, INSTALLED_BUILD, [[OWNER]]))[0].email, email(OWNER))
    const saved = await as(db, OWNER, 'update public.profiles set display_name = display_name where id = $1 returning id, email', [OWNER])
    assert.deepEqual(saved, [{ id: OWNER, email: email(OWNER) }])
    assert.deepEqual(await as(db, FRIEND, 'update public.profiles set display_name = display_name where id = $1 returning id', [OWNER]), [])
  })

  test(`${when}: friends still see each other's cellar, and nobody else does`, async () => {
    const wines = 'select id from public.wines where user_id = $1'
    await db.query(`insert into public.wines (id, user_id, name, type, status, rating, added_at) values ('${id(99)}', $1, 'Barolo', 'Red', 'tried', 9, 1) on conflict do nothing`, [OWNER])
    for (const person of [OWNER, FRIEND]) assert.equal((await as(db, person, wines, [OWNER])).length, 1)
    for (const person of [ASKED_OWNER, STRANGER, BLOCKED_BY_OWNER, BLOCKED_OWNER]) assert.equal((await as(db, person, wines, [OWNER])).length, 0)
  })

  test(`${when}: a lookup finds an account by email and returns no email`, async () => {
    const found = [{ id: OWNER, display_name: 'Name 1', avatar_url: PHOTO }]
    assert.deepEqual(await asServer(db, RESULT, [STRANGER, ` ${email(OWNER).toUpperCase()} `]), found)
    assert.deepEqual(await asServer(db, RESULT, [STRANGER, 'nobody@example.com']), [])
    assert.deepEqual(await asServer(db, RESULT, [STRANGER, email(STRANGER)]), [], 'not yourself')
    for (const nothing of ['', '  ']) assert.deepEqual(await asServer(db, RESULT, [STRANGER, nothing]), [], 'a guest has no email')
    assert.deepEqual(await asServer(db, RESULT, [BLOCKED_BY_OWNER, email(OWNER)]), [])
    assert.deepEqual(await asServer(db, RESULT, [BLOCKED_OWNER, email(OWNER)]), [])
  })

  test(`${when}: no function the app can call returns an email`, async () => {
    const { rows } = await db.query(`
      select p.oid::regprocedure::text as name from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
        and has_function_privilege('authenticated', p.oid, 'execute')
        and pg_get_function_result(p.oid) ilike '%email%'`)
    assert.deepEqual(rows, [])
  })

  test(`${when}: signed out, and as a guest, nobody can be looked up`, async () => {
    await assert.rejects(as(db, null, FRIEND_PROFILES, [[OWNER]]), /permission denied/)
    await assert.rejects(as(db, null, LOOKUP, [email(OWNER)]), /permission denied/)
    await assert.rejects(as(db, GUEST, LOOKUP, [email(OWNER)]), { code: '42501' })
  })

  test(`${when}: 20 lookups in 24 hours, per account`, async () => {
    const count = async () => (await db.query<{ n: number }>('select count(*)::int as n from public.friend_lookups where user_id = $1', [FRIEND])).rows[0].n
    const allowed = async (person: string) => (await asServer(db, COUNT, [person]))[0].allowed
    for (let n = 0; n < 20; n++) assert.equal(await allowed(FRIEND), true)
    assert.equal(await allowed(FRIEND), false)
    assert.equal(await count(), 20, 'a refused try is not counted')
    assert.equal(await allowed(ASKED_OWNER), true, 'someone else has their own 20')

    await db.query(`update public.friend_lookups set created_at = now() - interval '23 hours 59 minutes' where user_id = $1`, [FRIEND])
    assert.equal(await allowed(FRIEND), false)
    await db.query(`update public.friend_lookups set created_at = now() - interval '24 hours' where user_id = $1`, [FRIEND])
    assert.equal(await allowed(FRIEND), true)
    assert.equal(await count(), 1, 'the old ones are gone')
  })

  test(`${when}: the app can't see the count, clear it, or call the edge function's half`, async () => {
    for (const person of [FRIEND, GUEST, null]) {
      for (const sql of ['select * from public.friend_lookups', 'delete from public.friend_lookups', `insert into public.friend_lookups (user_id) values ('${OWNER}')`]) {
        await assert.rejects(as(db, person, sql), /permission denied/)
      }
      await assert.rejects(as(db, person, COUNT, [OWNER]), /permission denied/)
      await assert.rejects(as(db, person, RESULT, [person, email(OWNER)]), /permission denied/)
    }
  })
}

test('step 1: installed builds look people up with the same 20 tries, and get an error past them', async () => {
  const found = [{ id: OWNER, display_name: 'Name 1', avatar_url: PHOTO }]
  const look = async (person: string, address: string) => (await as(step1, person, LOOKUP, [address]))[0].found
  assert.deepEqual(await look(STRANGER, '  '), [], "an empty box isn't a try")
  for (let n = 0; n < 20; n++) assert.deepEqual(await look(STRANGER, n % 2 ? email(OWNER) : 'nobody@example.com'), n % 2 ? found : [])
  await assert.rejects(as(step1, STRANGER, LOOKUP, [email(OWNER)]), { code: 'PT429' })
  await assert.rejects(as(step1, STRANGER, LOOKUP, ['nobody@example.com']), { code: 'PT429' })
  assert.equal((await asServer(step1, COUNT, [STRANGER]))[0].allowed, false, 'the edge function counts the same tries')
  assert.deepEqual(await look(BLOCKED_BY_OWNER, email(OWNER)), [])
})

test('step 1 changes nothing installed builds read', async () => {
  for (const person of [OWNER, FRIEND, ASKED_OWNER, ASKED_BY_OWNER, DECLINED, STRANGER, BLOCKED_BY_OWNER, BLOCKED_OWNER, GUEST]) {
    const read = (db: PGlite) => as(db, person, INSTALLED_BUILD, [[OWNER, person]])
    assert.deepEqual(await read(step1), await read(before), person)
  }
})

for (const [when, db] of ownerOnly) {
  test(`${when}: a profile row is readable only by its owner`, async () => {
    assert.equal((await as(db, OWNER, INSTALLED_BUILD, [[OWNER]])).length, 1)
    for (const person of [FRIEND, ASKED_OWNER, ASKED_BY_OWNER, DECLINED, STRANGER, BLOCKED_BY_OWNER, BLOCKED_OWNER, GUEST]) {
      const rows = await as(db, person, 'select id from public.profiles')
      assert.deepEqual(rows, [{ id: person }], 'only their own, and no error: an old build gets an empty list')
    }
  })
}

for (const [when, db] of ownerOnly) {
  test(`${when}: nobody signed in can call the older lookup`, async () => {
    for (const person of [OWNER, FRIEND, STRANGER, GUEST]) {
      await assert.rejects(as(db, person, LOOKUP, [email(OWNER)]), /permission denied/)
      await assert.rejects(as(db, person, LOOKUP, ['nobody@example.com']), /permission denied/)
    }
  })
}

/** Every rule in the database, to compare. */
const rules = async (db: PGlite) => (await db.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows

test('step 2 refuses to run before step 1', async () => {
  await assert.rejects(before.exec(readFileSync(`${DIR}/${STEP_2}`, 'utf8')), /Apply 20261226/)
  await before.exec('rollback')
})

test("each step's written undo puts every rule back", async () => {
  const db = await database(STEP_2)
  await db.exec(undoOf(STEP_2))
  assert.deepEqual(await rules(db), await rules(step1))
  await db.exec(undoOf(STEP_1))
  const kept = (await rules(db)).filter(({ name }) => !name.startsWith('friend_profiles('))
  assert.deepEqual(kept, await rules(before))
  await db.close()
})

test('pasting the SQL editor file, whole or one section, changes no rule', async () => {
  const text = readFileSync('supabase/run-in-sql-editor.sql', 'utf8')
  const sections = text.split(/^(?=-- ── )/m).slice(1)
  assert.ok(sections.length > 5)
  const now = await rules(latest)
  for (const pasted of [text, ...sections]) {
    await latest.exec('begin')
    await latest.exec(pasted)
    assert.deepEqual(await rules(latest), now, pasted.slice(0, 60))
    await latest.exec('rollback')
  }
})

test('the reference schema and the SQL editor file have no friend lookup, and only owner-only profile reads', () => {
  for (const file of ['supabase/schema.sql', 'supabase/run-in-sql-editor.sql']) {
    const sql = readFileSync(file, 'utf8')
    assert.doesNotMatch(sql, /find_profile_by_email/, file)
    for (const [policy] of sql.matchAll(/create policy profiles_select[^;]*;/g)) assert.match(policy, /using \(\(select auth\.uid\(\)\) = id\);$/, file)
    assert.doesNotMatch(sql, /using \((?:public|private)\.can_view_profile/, file)
  }
})

test('both steps can be run twice', async () => {
  const db = await database(STEP_2)
  for (const file of [STEP_1, STEP_2]) await db.exec(readFileSync(`${DIR}/${file}`, 'utf8'))
  assert.equal((await as(db, FRIEND, FRIEND_PROFILES, [[OWNER]])).length, 1)
  await db.close()
})
