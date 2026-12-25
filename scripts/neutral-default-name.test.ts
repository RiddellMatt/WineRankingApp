import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { DIR, id, RULES_SQL, schemaFiles } from './support/friends-database.ts'

/**
 * Issue #610: the name a new account gets when nobody gave one. Runs the real
 * schema and migrations in an in-memory Postgres (PGlite) and does to
 * auth.users what each way in does. The auth schema is a stand-in, so what
 * Apple and Google really send isn't proven here.
 */

const MIGRATION = '20261228_neutral_default_name.sql'
const BEFORE = readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort().filter((name) => name < MIGRATION).at(-1)

async function database(upTo?: string): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of schemaFiles(upTo)) {
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  return db
}

type Way = { email?: string | null; data?: Record<string, unknown> | null; guest?: boolean }

async function signUp(db: PGlite, person: string, { email = null, data = {}, guest = false }: Way): Promise<void> {
  await db.query('insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values ($1, $2, $3, $4)', [person, email, data === null ? null : JSON.stringify(data), guest])
}

async function changeLogin(db: PGlite, person: string, { email = null, data = {}, guest = false }: Way): Promise<void> {
  await db.query('update auth.users set email = $2, raw_user_meta_data = $3, is_anonymous = $4 where id = $1', [person, email, JSON.stringify(data), guest])
}

async function profile(db: PGlite, person: string): Promise<{ display_name: string; email: string }> {
  return (await db.query<{ display_name: string; email: string }>('select display_name, email from public.profiles where id = $1', [person])).rows[0]
}

const NO_NAME: [string, Way][] = [
  ['email, no name', { email: 'plum.tree@example.com' }],
  ['email, a name of spaces', { email: 'plum.tree@example.com', data: { display_name: '   ' } }],
  ['email, no details at all', { email: 'plum.tree@example.com', data: null }],
  ['Apple, name withheld', { email: 'q7f2k9z4mb@privaterelay.appleid.com', data: { iss: 'https://appleid.apple.com', sub: '001', email: 'q7f2k9z4mb@privaterelay.appleid.com', email_verified: true } }],
  ['Google, no name', { email: 'plum.tree@example.com', data: { iss: 'https://accounts.google.com', sub: '002', email: 'plum.tree@example.com', picture: 'https://lh3.googleusercontent.com/a/x' } }],
  ['guest', { guest: true }],
]

const NAMED: [string, Record<string, unknown>][] = [
  ['typed at sign-up', { display_name: 'Ada Vale' }],
  ['Google', { full_name: 'Ada Vale', name: 'Ada Vale', picture: 'https://lh3.googleusercontent.com/a/x' }],
  ['a provider that sends only name', { name: 'Ada Vale' }],
]

test('criterion 1: every way in without a name gives Wine lover, saving a guest included', async (t) => {
  const db = await database()
  t.after(() => db.close())
  for (const [n, [how, way]] of NO_NAME.entries()) {
    const person = id(100 + n)
    await signUp(db, person, way)
    assert.deepEqual(await profile(db, person), { display_name: 'Wine lover', email: way.email ?? '' }, how)
  }
  for (const [n, [how, way]] of NO_NAME.filter(([, { guest }]) => !guest).entries()) {
    const person = id(200 + n)
    await signUp(db, person, { guest: true })
    await changeLogin(db, person, way)
    assert.deepEqual(await profile(db, person), { display_name: 'Wine lover', email: way.email }, `guest, then ${how}`)
  }
  // A new address doesn't bring a name either.
  await changeLogin(db, id(100), { email: 'new.address@example.com' })
  assert.deepEqual(await profile(db, id(100)), { display_name: 'Wine lover', email: 'new.address@example.com' })
})

test('criterion 2: a typed or provider name is used, and replaces Wine lover when it arrives later', async (t) => {
  const db = await database()
  t.after(() => db.close())
  for (const [n, [how, data]] of NAMED.entries()) {
    const email = 'plum.tree@example.com'
    await signUp(db, id(100 + n), { email, data })
    assert.equal((await profile(db, id(100 + n))).display_name, 'Ada Vale', how)

    await signUp(db, id(200 + n), { guest: true })
    await changeLogin(db, id(200 + n), { email, data })
    assert.equal((await profile(db, id(200 + n))).display_name, 'Ada Vale', `guest, then ${how}`)

    await signUp(db, id(300 + n), { email })
    await changeLogin(db, id(300 + n), { email, data })
    assert.equal((await profile(db, id(300 + n))).display_name, 'Ada Vale', `no name, then ${how}`)
  }

  // Apple's first-time name on iPhone: the app sees Wine lover, saves the name as the person, then notes it on the login.
  const apple = id(400)
  const email = 'q7f2k9z4mb@privaterelay.appleid.com'
  await signUp(db, apple, { email })
  await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: apple, role: 'authenticated' })])
    await tx.exec('set local role authenticated')
    await tx.query('update public.profiles set display_name = $2 where id = $1', [apple, 'Ada Vale'])
  })
  await changeLogin(db, apple, { email, data: { full_name: 'Someone Else' } })
  assert.equal((await profile(db, apple)).display_name, 'Ada Vale', 'a chosen name is never replaced')
})

test('criterion 3: the migration changes no existing profile, and only the two sign-up functions', async (t) => {
  const db = await database(BEFORE)
  t.after(() => db.close())
  const ways = [...NO_NAME.map(([, way]) => way), ...NAMED.map(([, data]) => ({ email: 'plum.tree@example.com', data }))]
  for (const [n, way] of ways.entries()) await signUp(db, id(100 + n), way)
  await db.query(`update public.profiles set display_name = '' where id = $1`, [id(105)])
  const everything = async () => (await db.query('select xmin::text, p.* from public.profiles p order by id')).rows
  const rules = async () => new Map((await db.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows.map((row) => [`${row.kind} ${row.name}`, row.is]))
  const [rowsBefore, rulesBefore] = [await everything(), await rules()]
  assert.ok(rowsBefore.some((row) => !['', 'Wine lover', 'Ada Vale'].includes((row as { display_name: string }).display_name)), 'the old default is among them')

  const sql = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
  await db.exec(sql)
  await db.exec(sql) // Safe to run twice.
  assert.deepEqual(await everything(), rowsBefore)
  const rulesAfter = await rules()
  assert.deepEqual([...rulesAfter.keys()], [...rulesBefore.keys()])
  assert.deepEqual([...rulesAfter].filter(([key, is]) => rulesBefore.get(key) !== is).map(([key]) => key), [
    'function private.handle_new_user()',
    'function private.sync_profile_from_auth_user()',
  ])

  // Someone who already has the old default keeps it until they, or the separate step, change it.
  const old = rowsBefore[0] as { id: string; display_name: string }
  await changeLogin(db, old.id, { email: 'new.address@example.com' })
  assert.equal((await profile(db, old.id)).display_name, old.display_name)
})

test('schema.sql alone gives the same name', async (t) => {
  const db = await PGlite.create()
  t.after(() => db.close())
  for (const { sql } of schemaFiles().slice(0, 2)) await db.exec(sql)
  await signUp(db, id(1), { email: 'plum.tree@example.com' })
  assert.equal((await profile(db, id(1))).display_name, 'Wine lover')
})
