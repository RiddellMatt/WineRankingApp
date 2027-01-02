import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DIR, id, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'

/**
 * Issue #1136: a guest's code is checked against their own request first.
 *
 * A real Postgres (PGlite, in memory) with every migration. The writes are the ones Supabase Auth makes
 * (supabase/auth v2.201.0, internal/api/mail.go). Auth itself doesn't run here: own-email-code-auth.test.ts.
 * Calls at the same moment: own-email-code-http.test.ts.
 */

const MIGRATION = '20270119_own_email_code.sql'
const db = await PGlite.create()
for (const { name, sql } of schemaFiles()) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}
/** Columns of auth.users that only these tests write. */
await db.exec(`alter table auth.users add column email_change varchar(255), add column email_change_token_new varchar(255) default '', add column email_change_sent_at timestamptz`)
test.after(() => db.close())

let people = 0
async function guest() {
  const who = id(++people)
  await db.query('insert into auth.users (id, is_anonymous) values ($1, true)', [who])
  return who
}
let minutes = 0
/** Auth's own write when a code goes out. */
async function send(who: string, address: string, code: string, prefix = 'pkce_') {
  const hash = prefix + createHash('sha224').update(address + code).digest('hex')
  await db.query(`update auth.users set email_change = $2, email_change_token_new = $3, email_change_sent_at = timestamptz '2027-01-02' + $4 * interval '1 minute' where id = $1`, [who, address, hash, ++minutes])
}
async function as<T>(role: string, who: string | null, run: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [who ? JSON.stringify({ sub: who, role }) : ''])
  await db.exec(`set role ${role}`)
  try {
    return await run()
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claims', '', false)`)
  }
}
const ask = (who: string, code: string | null) =>
  as('authenticated', who, async () => (await db.query<{ mine: boolean }>('select public.is_my_email_code($1) as mine', [code])).rows[0]!.mine)
const tries = async (who: string) => (await db.query<{ tries: number }>('select tries from private.email_code_tries where user_id = $1', [who])).rows[0]?.tries

test("yes only for the guest's own newest code, with PKCE or without", async () => {
  for (const prefix of ['pkce_', '']) {
    const [gus, other] = [await guest(), await guest()]
    await send(gus, 'gus@example.com', '111111', prefix)
    await send(other, 'gus@example.com', '222222', prefix)
    assert.deepEqual([await ask(gus, '222222'), await ask(gus, '111111'), await ask(other, '111111'), await ask(other, '222222')], [false, true, false, true])
    await send(gus, 'gus@example.com', '333333', prefix)
    assert.deepEqual([await ask(gus, '111111'), await ask(gus, '333333')], [false, true], 'an earlier code is no use')
    await send(gus, 'gus@work.example', '444444', prefix)
    assert.deepEqual([await ask(gus, '333333'), await ask(gus, '444444')], [false, true], 'nor one for another address')
  }
})

test('nothing but the code itself is a yes', async () => {
  const gus = await guest()
  await send(gus, 'gus@example.com', '111111')
  const { rows } = await db.query<{ token: string }>('select email_change_token_new as token from auth.users where id = $1', [gus])
  for (const code of ['', ' 111111', rows[0]!.token, null]) assert.equal(await ask(gus, code), false)
})

test('no with nothing waiting for a code: never asked, used already, or an account that is gone', async () => {
  const gus = await guest()
  assert.equal(await ask(gus, '111111'), false)
  await send(gus, 'gus@example.com', '111111')
  // As Auth leaves it once the code was accepted.
  await db.query(`update auth.users set email = email_change, is_anonymous = false, email_change = '', email_change_token_new = '', email_change_sent_at = null where id = $1`, [gus])
  assert.equal(await ask(gus, '111111'), false)
  assert.equal(await ask(gus, ''), false)
  assert.equal(await ask(id(999), '111111'), false)
  assert.equal((await db.query('select 1 from private.email_code_tries where user_id = any($1)', [[gus, id(999)]])).rows.length, 0, 'and nothing is kept')
})

test('five tries for each code, right or wrong; a new code starts again', async () => {
  const [gus, other] = [await guest(), await guest()]
  await send(gus, 'gus@example.com', '111111')
  await send(other, 'cat@example.com', '222222')
  for (const code of ['000000', '111111', '000000', '000000', '111111']) assert.equal(await ask(gus, code), code === '111111')
  for (let more = 0; more < 3; more++) assert.equal(await ask(gus, '111111'), false)
  assert.equal(await tries(gus), 5)
  assert.equal(await ask(other, '222222'), true, 'each account has its own')
  await send(gus, 'gus@example.com', '333333')
  assert.deepEqual([await ask(gus, '333333'), await tries(gus)], [true, 1])
})

test('signed-out callers are refused, and no app role can read or change the tries', async () => {
  const gus = await guest()
  await send(gus, 'gus@example.com', '111111')
  await ask(gus, '111111')
  for (const role of ['anon', 'service_role']) await assert.rejects(as(role, null, () => db.query(`select public.is_my_email_code('111111')`)), /permission denied for function/)
  await assert.rejects(as('authenticated', null, () => db.query(`select public.is_my_email_code('111111')`)), /Sign in required/)
  for (const role of ['anon', 'authenticated', 'service_role'])
    for (const statement of ['select * from private.email_code_tries', 'update private.email_code_tries set tries = 0', 'delete from private.email_code_tries', `insert into private.email_code_tries values ('${gus}', now(), 0)`])
      await assert.rejects(as(role, gus, () => db.query(statement)), /permission denied/)
  assert.equal(await tries(gus), 1)
})

test('deleting the account deletes its tries, and a check changes nothing in auth.users', async () => {
  const gus = await guest()
  await send(gus, 'gus@example.com', '111111')
  const row = async () => (await db.query('select * from auth.users where id = $1', [gus])).rows
  const before = await row()
  await ask(gus, '111111')
  await ask(gus, '000000')
  assert.deepEqual(await row(), before)
  await db.query('delete from auth.users where id = $1', [gus])
  assert.equal(await tries(gus), undefined)
})

test('it can run twice, its check reads before and after, and its undo removes exactly what it added', async () => {
  const tables = `select relname, relrowsecurity from pg_class where relnamespace = 'private'::regnamespace order by 1`
  const rules = async () => [(await db.query(RULES_SQL)).rows, (await db.query(tables)).rows]
  const sql = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
  const lines = sql.split('\n').filter((line) => line.startsWith('--   ')).map((line) => line.slice(5))
  const from = lines.findIndex((line) => line.startsWith('select (select count(*)'))
  const check = lines.slice(from, lines.findIndex((line, at) => at >= from && line.endsWith(';')) + 1).join('\n')
  const good = { open_to_app_roles: 0, auth_columns: 4, codes_in_another_form: 0 }
  const added = await rules()
  const gus = await guest()
  await send(gus, 'gus@example.com', '111111')
  await ask(gus, '000000')
  await db.exec(sql)
  assert.deepEqual(await rules(), added)
  assert.equal(await tries(gus), 1, 'running it again keeps the count')
  assert.deepEqual((await db.query(check)).rows, [{ functions: 1, signed_in_only: true, tries_table: true, ...good }])

  const undo = undoOf(MIGRATION)
  assert.equal(undo.split('\n').length, 3)
  await db.exec(undo)
  const without = await rules()
  assert.deepEqual((await db.query(check)).rows, [{ functions: 0, signed_in_only: null, tries_table: false, ...good }])
  await db.exec(sql)
  assert.deepEqual(await rules(), added)
  const names = (rows: unknown[][]) => rows.flat().map((row) => JSON.stringify(row))
  const gone = names(added).filter((row) => !names(without).includes(row))
  assert.ok(gone.length >= 2 && gone.every((row) => /is_my_email_code|email_code_tries/.test(row)), gone.join('\n'))
  assert.equal(names(without).filter((row) => !names(added).includes(row)).length, 0)
  // A code Auth stored some other way shows in the check.
  await db.query(`update auth.users set email_change_token_new = '111111' where id = $1`, [gus])
  assert.equal((await db.query<{ codes_in_another_form: number }>(check)).rows[0]!.codes_in_another_form, 1)
})
