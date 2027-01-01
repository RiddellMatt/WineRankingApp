import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DIR, id, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'

/**
 * Issue #1049: once a sign-up's address is confirmed, the account has no password from before that.
 *
 * A real Postgres (PGlite, in memory) with every migration. The writes are the ones Supabase Auth makes
 * (supabase/auth v2.201.0, internal/models/user.go and internal/api), each naming only its own columns. Auth
 * itself doesn't run here.
 */

const MIGRATION = '20270115_new_email_drops_earlier_password.sql'
const db = await PGlite.create()
/** Columns of auth.users that only these tests write. */
const MORE = 'alter table auth.users add column recovery_token varchar(255), add column email_change varchar(255), add column email_change_sent_at timestamptz'
for (const { name, sql } of schemaFiles()) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}
await db.exec(MORE)
test.after(() => db.close())

let people = 0
async function person(fields: { guest?: boolean; password?: string | null } = {}) {
  const who = id(++people)
  await db.query('insert into auth.users (id, email, is_anonymous, encrypted_password) values ($1, $2, $3, $4)', [who, fields.guest ? null : `${who}@example.com`, Boolean(fields.guest), fields.password === undefined ? 'first' : fields.password])
  return who
}
const sendCode = (who: string) => db.query(`update auth.users set confirmation_token = 'hash', confirmation_sent_at = now() where id = $1`, [who])
/** User.Confirm: two writes. */
async function confirm(who: string) {
  await db.query(`update auth.users set confirmation_token = '', email_confirmed_at = now() where id = $1`, [who])
  await db.query(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"email_verified":true}' where id = $1`, [who])
}
const setPassword = (who: string, password: string | null) =>
  db.query(`update auth.users set encrypted_password = $2, confirmation_token = '', confirmation_sent_at = null, recovery_token = '' where id = $1`, [who, password])
const row = async (who: string) => (await db.query<{ encrypted_password: string | null; confirmed: boolean }>('select encrypted_password, email_confirmed_at is not null as confirmed from auth.users where id = $1', [who])).rows[0]!

test('a sign-up code, or a link: no password from before it is left', async () => {
  const who = await person()
  await sendCode(who)
  assert.deepEqual(await row(who), { encrypted_password: 'first', confirmed: false })
  await confirm(who)
  assert.deepEqual(await row(who), { encrypted_password: null, confirmed: true })
})

test('a password set after the code stays, through everything Auth writes later', async () => {
  const who = await person()
  await sendCode(who)
  await confirm(who)
  await setPassword(who, 'chosen')
  await db.query(`update auth.users set recovery_token = 'hash' where id = $1`, [who])
  await db.query(`update auth.users set recovery_token = '', raw_user_meta_data = '{"a":1}' where id = $1`, [who])
  await confirm(who)
  assert.equal((await row(who)).encrypted_password, 'chosen')
})

test('with "Confirm email" off, no code was sent and the password stays', async () => {
  const who = await person()
  await confirm(who)
  assert.deepEqual(await row(who), { encrypted_password: 'first', confirmed: true })
})

test("an account that is confirmed already isn't touched", async () => {
  const who = await person()
  await confirm(who)
  await sendCode(who)
  await confirm(who)
  assert.equal((await row(who)).encrypted_password, 'first')
})

test('a reset code on an account whose address was never confirmed: no password from before it is left', async () => {
  for (const clearedByAuth of [false, true]) {
    const who = await person()
    await sendCode(who)
    await db.query(`update auth.users set recovery_token = '' where id = $1`, [who])
    if (clearedByAuth) await db.query('update auth.users set encrypted_password = null where id = $1', [who])
    await confirm(who)
    assert.deepEqual(await row(who), { encrypted_password: null, confirmed: true })
  }
})

test('a guest who saves by email keeps the password they set', async () => {
  const who = await person({ guest: true, password: null })
  await setPassword(who, 'theirs')
  await db.query(`update auth.users set email_change = 'gus@example.com', email_change_sent_at = now() where id = $1`, [who])
  await db.query('update auth.users set is_anonymous = false where id = $1', [who])
  await db.query(`update auth.users set email = email_change, email_change = '' where id = $1`, [who])
  await confirm(who)
  assert.deepEqual(await row(who), { encrypted_password: 'theirs', confirmed: true })
})

test('it needs no right of the role that writes, and the app cannot call it', async () => {
  const who = await person()
  await sendCode(who)
  await db.exec(`grant usage on schema auth to supabase_auth_admin; grant select, update on auth.users to supabase_auth_admin; set role supabase_auth_admin`)
  try {
    await db.query(`update auth.users set confirmation_token = '', email_confirmed_at = now() where id = $1`, [who])
  } finally {
    await db.exec('reset role')
  }
  assert.deepEqual(await row(who), { encrypted_password: null, confirmed: true })
  const { rows } = await db.query<{ may: boolean }>(`select has_function_privilege(who, 'private.drop_password_before_email()', 'execute') as may from unnest(array['anon', 'authenticated']) as who`)
  assert.deepEqual(rows.map(({ may }) => may), [false, false])
})

test('it can run twice, its check reads, and its undo removes exactly what it added', async () => {
  const rules = async () => (await db.query(RULES_SQL)).rows
  const sql = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
  const lines = sql.split('\n').filter((line) => line.startsWith('--   ')).map((line) => line.slice(5))
  const from = lines.findIndex((line) => line.startsWith('select (select count(*)'))
  const check = lines.slice(from, lines.findIndex((line, at) => at >= from && line.endsWith(';')) + 1).join('\n')
  const added = await rules()
  await db.exec(sql)
  assert.deepEqual(await rules(), added)
  assert.deepEqual((await db.query(check)).rows, [{ triggers: 1, enabled: true, callable_by_app: 0, nullable: true, waiting_for_a_code: 0 }])
  await db.exec(undoOf(MIGRATION))
  const before = await PGlite.create()
  for (const file of schemaFiles()) if (file.name !== MIGRATION) await before.exec(file.sql)
  await before.exec(MORE)
  assert.deepEqual(await rules(), (await before.query(RULES_SQL)).rows)
  assert.equal((await db.query<{ triggers: number }>(check)).rows[0]!.triggers, 0)
  await before.close()
})
