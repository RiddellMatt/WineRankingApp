import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import test from 'node:test'
import { FRIEND, id, OWNER, PEOPLE_SQL, RULES_SQL, schemaFiles } from './support/friends-database.ts'

/**
 * Issue #621: the migration that clears the database's copy of Supabase's
 * sign-in log, and nothing else.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and every
 * migration before this one, then log entries, then the migration. The log
 * table is a stand-in with production's columns. Every entry is made up.
 *
 * Not covered: the dashboard setting that stops new entries. No test can see it.
 */

const MIGRATION = '20270105_clear_sign_in_log.sql'
const LOG = 'auth.audit_log_entries'
const files = schemaFiles()
/** Empty when the file isn't there, so the tests fail on the entries left behind. */
const migration = files.find(({ name }) => name === MIGRATION)?.sql ?? ''

const GONE = id(99)
// Accounts that exist, one that doesn't, with and without an IP address, and a
// row with every optional column empty.
const LOG_SQL = `
  insert into ${LOG} (id, payload, created_at, ip_address) values
    ('${id(701)}', '{"action":"login","actor_id":"${OWNER}","actor_username":"person1@example.com"}', '2026-11-10', ''),
    ('${id(702)}', '{"action":"token_refreshed","actor_id":"${FRIEND}"}', '2026-12-26', '192.0.2.1'),
    ('${id(703)}', '{"action":"login","actor_id":"${GONE}","actor_username":"gone@example.com"}', '2026-12-01', '192.0.2.2'),
    ('${id(704)}', '{"action":"user_deleted","traits":{"user_id":"${GONE}"}}', '2026-12-02', ''),
    ('${id(705)}', null, null, '');
`

const db = await PGlite.create()
test.after(() => db.close())
for (const { name, sql } of [
  ...files.filter(({ name }) => !/^\d/.test(name) || name < MIGRATION),
  { name: 'the people', sql: PEOPLE_SQL },
  { name: 'the log entries', sql: LOG_SQL },
]) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}

/** What RULES_SQL leaves out: the same facts for Supabase's own schemas, where the log table is. */
const SUPABASE_RULES_SQL = `
  select 'table' as kind, oid::regclass::text as name, concat_ws(' | ', relkind, relowner::regrole, relrowsecurity, relforcerowsecurity, relacl) as is from pg_class where relnamespace in ('auth'::regnamespace, 'storage'::regnamespace)
  union all select 'column', format('%s.%s', attrelid::regclass, attname), concat_ws(' | ', format_type(atttypid, atttypmod), attnotnull, attacl, pg_get_expr(adbin, adrelid)) from pg_attribute join pg_class c on c.oid = attrelid left join pg_attrdef on adrelid = attrelid and adnum = attnum where relnamespace in ('auth'::regnamespace, 'storage'::regnamespace) and relkind = 'r' and attnum > 0
  union all select 'constraint', format('%s %s', conrelid::regclass, conname), pg_get_constraintdef(oid) from pg_constraint where connamespace in ('auth'::regnamespace, 'storage'::regnamespace)
  union all select 'function', oid::regprocedure::text, concat_ws(' | ', pg_get_functiondef(oid), proacl) from pg_proc where pronamespace in ('auth'::regnamespace, 'storage'::regnamespace) and prokind = 'f'
  union all select 'trigger state', format('%s %s', tgrelid::regclass, tgname), tgenabled::text from pg_trigger
  union all select 'schema', nspname, nspacl::text from pg_namespace where nspname !~ '^pg_'
  order by 1, 2`

const entries = async () =>
  (await db.query<{ id: string }>(`select id from ${LOG} order by id`)).rows.map((row) => row.id)
const rules = async () => [...(await db.query(RULES_SQL)).rows, ...(await db.query(SUPABASE_RULES_SQL)).rows]
/** Every row of every other table, by table. */
async function otherTables(): Promise<Record<string, unknown[]>> {
  const { rows } = await db.query<{ name: string }>(`
    select format('%I.%I', schemaname, tablename) as name from pg_tables
    where schemaname not in ('pg_catalog', 'information_schema') order by 1`)
  const stored: Record<string, unknown[]> = {}
  for (const { name } of rows.filter((row) => row.name !== LOG)) {
    stored[name] = (await db.query(`select to_jsonb(r)::text as row from ${name} as r order by 1`)).rows
  }
  return stored
}

const before = { entries: await entries(), rules: await rules(), others: await otherTables() }
await db.exec(migration)
const after = { entries: await entries(), rules: await rules(), others: await otherTables() }

test('the database starts with entries for accounts that exist and one that is gone', () => {
  assert.deepEqual(before.entries, [id(701), id(702), id(703), id(704), id(705)])
})

test('criterion 3: no entry is left in the sign-in log', () => {
  assert.deepEqual(after.entries, [])
})

test('criterion 4: no rule, grant, function, trigger or other table changes', () => {
  assert.ok(before.others['public.profiles'].length > 0 && before.others['auth.users'].length > 0)
  assert.ok(before.rules.some((row) => (row as { name: string }).name === LOG))
  assert.deepEqual(after.rules, before.rules)
  assert.deepEqual(after.others, before.others)
})

test('a second run changes nothing', async () => {
  await db.exec(migration)
  assert.deepEqual({ entries: await entries(), rules: await rules(), others: await otherTables() }, after)
})

test('the count written in the migration sees entries, and those written since a given time', async () => {
  const check = migration.slice(migration.indexOf('--   select'), migration.indexOf('-- There is no undo'))
    .split('\n').map((line) => line.replace(/^--\s*/, '')).join('\n')
  await assert.rejects(db.query(check), /invalid input syntax/, 'it fails until the time is filled in')
  const since = check.replace('<time read before the test sign-in>', '2026-12-20')
  assert.deepEqual((await db.query(since)).rows, [{ entries: 0, written_since: 0 }])
  await db.transaction(async (tx) => {
    await tx.exec(LOG_SQL)
    assert.deepEqual((await tx.query(since)).rows, [{ entries: 5, written_since: 1 }])
    await tx.rollback()
  })
})
