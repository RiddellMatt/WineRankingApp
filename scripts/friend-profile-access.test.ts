import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

/**
 * Issue #593: who can read what of a profile, and the friend lookup limit.
 *
 * Builds a real Postgres (PGlite, in memory) from supabase/schema.sql and every
 * migration in order, and asks as each person would: with the `authenticated`
 * role and their id in the token. The auth and storage schemas are stand-ins,
 * and PostgREST isn't here, so this proves the policies, grants and functions,
 * not the HTTP layer. One connection, so not two lookups at the same moment.
 */

const DIR = 'supabase/migrations'
const STEP_1 = '20261226_friend_profiles_and_lookup_limit.sql'
const STEP_2 = '20261227_profiles_owner_only.sql'

/**
 * Don't run here, and don't touch profiles: schema.sql already has the first
 * four, and the last two sort before the file that makes their table. Add a
 * migration only if it needs something this database lacks, such as cron.
 */
const SKIPPED = new Set([
  '20260827_activity_reactions.sql',
  '20260827_milestone_notifications.sql',
  '20260827_notifications.sql',
  '20260827_passport_journeys.sql',
  '20261122_gemini_model_sample_source.sql',
  '20261122_gemini_model_sample_unavailable.sql',
])

/** The parts of Supabase the migrations lean on, with its default grants on new tables and functions. */
const SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role supabase_auth_admin nologin;
  create schema auth;
  create schema storage;
  create table auth.users (
    id uuid primary key, email text, raw_user_meta_data jsonb default '{}',
    is_anonymous boolean not null default false, created_at timestamptz default now()
  );
  create function auth.jwt() returns jsonb language sql stable
    as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable
    as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
/** Everyone is named by what they are to the owner. */
const OWNER = id(1)
const FRIEND = id(2)
const ASKED_OWNER = id(3)
const ASKED_BY_OWNER = id(4)
const DECLINED = id(5)
const STRANGER = id(6)
const BLOCKED_BY_OWNER = id(7)
const BLOCKED_OWNER = id(8)
const GUEST = id(9)
const email = (person: string) => `person${Number(person.slice(-2))}@example.com`
const PHOTO = `https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/avatars/${OWNER}/avatar.jpg?v=1`

async function database(upTo?: string): Promise<PGlite> {
  const db = await PGlite.create()
  await db.exec(SUPABASE)
  await db.exec(readFileSync('supabase/schema.sql', 'utf8'))
  for (const file of readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort()) {
    if (!SKIPPED.has(file)) {
      await db.exec(readFileSync(`${DIR}/${file}`, 'utf8')).catch((error: Error) => {
        throw new Error(`${file} doesn't run: ${error.message}`)
      })
    }
    if (file === upTo) break
  }

  for (const person of [OWNER, FRIEND, ASKED_OWNER, ASKED_BY_OWNER, DECLINED, STRANGER, BLOCKED_BY_OWNER, BLOCKED_OWNER, GUEST]) {
    await db.query('insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values ($1, $2, $3, $4)', [
      person,
      person === GUEST ? null : email(person),
      { display_name: `Name ${Number(person.slice(-2))}` },
      person === GUEST,
    ])
  }
  await db.query(`update public.profiles set taste_prior = '{"v":1}', avatar_url = $2 where id = $1`, [OWNER, PHOTO])
  const block = 'insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)'
  await db.query(block, [OWNER, BLOCKED_BY_OWNER])
  await db.query(block, [BLOCKED_OWNER, OWNER])
  // The blocked two are still friends underneath, so only the block keeps them out.
  for (const [from, to, status] of [
    [OWNER, FRIEND, 'accepted'],
    [ASKED_OWNER, OWNER, 'pending'],
    [OWNER, ASKED_BY_OWNER, 'pending'],
    [DECLINED, OWNER, 'declined'],
    [BLOCKED_BY_OWNER, OWNER, 'accepted'],
    [OWNER, BLOCKED_OWNER, 'accepted'],
  ]) {
    await db.query('insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, $3)', [from, to, status])
  }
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
const LOOKUP = 'select * from public.find_profile_by_email($1)'
/** What builds from before #593 ask for, for themselves and for friends. */
const OLD_BUILD = 'select id, display_name, email, avatar_url, is_pro, ranking_preference from public.profiles where id = any($1)'

const step1 = await database(STEP_1)
const step2 = await database(STEP_2)
// With whatever came later, so a new migration can't quietly open this again.
const latest = await database()
test.after(async () => {
  await Promise.all([step1.close(), step2.close(), latest.close()])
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
    assert.equal((await as(db, OWNER, OLD_BUILD, [[OWNER]]))[0].email, email(OWNER))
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
    assert.deepEqual(await as(db, STRANGER, LOOKUP, [` ${email(OWNER).toUpperCase()} `]), found)
    assert.deepEqual(await as(db, STRANGER, LOOKUP, ['nobody@example.com']), [])
    assert.deepEqual(await as(db, STRANGER, LOOKUP, [email(STRANGER)]), [], 'not yourself')
    assert.deepEqual(await as(db, BLOCKED_BY_OWNER, LOOKUP, [email(OWNER)]), [])
    assert.deepEqual(await as(db, BLOCKED_OWNER, LOOKUP, [email(OWNER)]), [])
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
    // A new guest account is one tap, so a limit per account means nothing for them.
    await assert.rejects(as(db, GUEST, LOOKUP, [email(OWNER)]), { code: '42501' })
  })

  test(`${when}: 20 lookups in 24 hours, per account, found or not`, async () => {
    const count = async () => (await db.query<{ n: number }>('select count(*)::int as n from public.friend_lookups where user_id = $1', [FRIEND])).rows[0].n
    assert.deepEqual(await as(db, FRIEND, LOOKUP, ['  ']), [], 'an empty box')
    assert.equal(await count(), 0, "an empty box isn't a try")
    for (let n = 0; n < 20; n++) await as(db, FRIEND, LOOKUP, [n % 2 ? email(OWNER) : `nobody${n}@example.com`])
    await assert.rejects(as(db, FRIEND, LOOKUP, [email(OWNER)]), { code: 'PT429' })
    await assert.rejects(as(db, FRIEND, LOOKUP, ['nobody@example.com']), { code: 'PT429' })
    assert.equal(await count(), 20, 'a refused try is not counted')
    assert.equal((await as(db, ASKED_OWNER, LOOKUP, [email(OWNER)])).length, 1, 'someone else has their own 20')

    // The app can't see the count or clear it.
    for (const sql of ['select * from public.friend_lookups', 'delete from public.friend_lookups', `insert into public.friend_lookups (user_id) values ('${OWNER}')`]) {
      await assert.rejects(as(db, FRIEND, sql), /permission denied/)
    }

    await db.query(`update public.friend_lookups set created_at = now() - interval '23 hours 59 minutes' where user_id = $1`, [FRIEND])
    await assert.rejects(as(db, FRIEND, LOOKUP, [email(OWNER)]), { code: 'PT429' })
    await db.query(`update public.friend_lookups set created_at = now() - interval '24 hours' where user_id = $1`, [FRIEND])
    assert.equal((await as(db, FRIEND, LOOKUP, [email(OWNER)])).length, 1)
    assert.equal(await count(), 1, 'the old ones are gone')
  })
}

test('step 1 leaves the builds already on phones working', async () => {
  assert.equal((await as(step1, FRIEND, OLD_BUILD, [[OWNER]])).length, 1)
  assert.equal((await as(step1, ASKED_OWNER, OLD_BUILD, [[OWNER]])).length, 1)
})

for (const [when, db] of ownerOnly) {
  test(`${when}: a profile row is readable only by its owner`, async () => {
    assert.equal((await as(db, OWNER, OLD_BUILD, [[OWNER]])).length, 1)
    for (const person of [FRIEND, ASKED_OWNER, ASKED_BY_OWNER, DECLINED, STRANGER, BLOCKED_BY_OWNER, BLOCKED_OWNER, GUEST]) {
      const rows = await as(db, person, 'select id from public.profiles')
      assert.deepEqual(rows, [{ id: person }], 'only their own, and no error: an old build gets an empty list')
    }
  })
}

test('step 2 refuses to run before step 1', async () => {
  const db = await database('20261225_share_cards_bucket_limits.sql')
  await assert.rejects(db.exec(readFileSync(`${DIR}/${STEP_2}`, 'utf8')), /Apply 20261226/)
  await db.close()
})

test('both steps can be run twice', async () => {
  const db = await database(STEP_2)
  for (const file of [STEP_1, STEP_2]) await db.exec(readFileSync(`${DIR}/${file}`, 'utf8'))
  assert.equal((await as(db, FRIEND, FRIEND_PROFILES, [[OWNER]])).length, 1)
  await db.close()
})
