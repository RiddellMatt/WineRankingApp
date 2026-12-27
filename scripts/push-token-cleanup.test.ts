import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import test from 'node:test'
import { FRIEND, id, OWNER, PEOPLE_SQL, RULES_SQL, schemaFiles, STRANGER } from './support/friends-database.ts'

/**
 * Issue #619: the migration that removes push tokens saved without an install
 * secret, and nothing else.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and every
 * migration before this one, then both kinds of row, then the migration.
 * Every token and hash is made up.
 */

const MIGRATION = '20270104_push_tokens_without_install_secret.sql'
const files = schemaFiles()
/** Empty when the file isn't there, so the tests fail on the rows left behind. */
const migration = files.find(({ name }) => name === MIGRATION)?.sql ?? ''

type Row = Record<string, unknown> & { id: string; install_secret_hash: string | null }

// The owner has one of each kind. Some rows without a secret have every other
// column filled in, and some with one have the optional columns empty.
const TOKENS_SQL = `
  insert into public.push_device_tokens
    (id, user_id, platform, token, created_at, updated_at, install_secret_hash, time_zone, dinner_nudge_sent_on)
  values
    ('${id(601)}', '${OWNER}', 'ios', 'token-1', '2026-11-10', '2026-12-01', null, null, null),
    ('${id(602)}', '${FRIEND}', 'android', 'token-2', '2026-11-11', '2026-12-26', null, 'America/New_York', '2026-12-25'),
    ('${id(603)}', '${OWNER}', 'ios', 'token-3', '2026-12-17', '2026-12-26', repeat('a', 64), 'America/New_York', '2026-12-25'),
    ('${id(604)}', '${STRANGER}', 'android', 'token-4', '2026-11-10', '2026-12-01', repeat('b', 64), null, null);
`
const WITHOUT = [id(601), id(602)]
const WITH = [id(603), id(604)]

const db = await PGlite.create()
test.after(() => db.close())
for (const { name, sql } of [
  ...files.filter(({ name }) => !/^\d/.test(name) || name < MIGRATION),
  { name: 'the people', sql: PEOPLE_SQL },
  { name: 'the tokens', sql: TOKENS_SQL },
]) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}

const tokens = async () => (await db.query<Row>('select * from public.push_device_tokens order by id')).rows
const rules = async () => (await db.query(RULES_SQL)).rows
/** Every row of every other table, by table. */
async function otherTables(): Promise<Record<string, unknown[]>> {
  const { rows } = await db.query<{ name: string }>(`
    select format('%I.%I', schemaname, tablename) as name from pg_tables
    where schemaname not in ('pg_catalog', 'information_schema') and tablename <> 'push_device_tokens' order by 1`)
  const stored: Record<string, unknown[]> = {}
  for (const { name } of rows) {
    stored[name] = (await db.query(`select to_jsonb(r)::text as row from ${name} as r order by 1`)).rows
  }
  return stored
}

const before = { tokens: await tokens(), rules: await rules(), others: await otherTables() }
await db.exec(migration)
const after = { tokens: await tokens(), rules: await rules(), others: await otherTables() }

test('the database starts with both kinds of row', () => {
  const ids = (has: boolean) => before.tokens.filter((row) => (row.install_secret_hash !== null) === has).map((row) => row.id)
  assert.deepEqual(ids(false), WITHOUT)
  assert.deepEqual(ids(true), WITH)
})

test('criterion 1: no token without an install secret is left, and only those are gone', () => {
  assert.deepEqual(after.tokens.filter((row) => row.install_secret_hash === null), [])
  assert.deepEqual(after.tokens.map((row) => row.id), WITH)
})

test('criterion 2: a token with a secret keeps every column as it was', () => {
  assert.deepEqual(
    after.tokens.filter((row) => row.install_secret_hash !== null),
    before.tokens.filter((row) => row.install_secret_hash !== null),
  )
})

test('criterion 4: no rule, grant, function, column or other table changes', () => {
  assert.ok(before.others['public.profiles'].length > 0 && before.others['auth.users'].length > 0)
  assert.deepEqual(after.rules, before.rules)
  assert.deepEqual(after.others, before.others)
})

test('criterion 3: a second run changes nothing', async () => {
  await db.exec(migration)
  assert.deepEqual({ tokens: await tokens(), rules: await rules(), others: await otherTables() }, after)
})

test('criterion 6: the count written in the migration tells the two kinds apart', async () => {
  const check = migration.slice(migration.indexOf('--   select'), migration.indexOf('-- There is no undo'))
    .split('\n').map((line) => line.replace(/^--\s*/, '')).join('\n')
  assert.deepEqual((await db.query(check)).rows, [{ without_secret: 0, with_secret: 2 }])
  await db.transaction(async (tx) => {
    await tx.exec(`delete from public.push_device_tokens; ${TOKENS_SQL} delete from public.push_device_tokens where id = '${id(603)}'`)
    assert.deepEqual((await tx.query(check)).rows, [{ without_secret: 2, with_secret: 1 }])
    await tx.rollback()
  })
})
