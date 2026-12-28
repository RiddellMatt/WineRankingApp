import { PGlite, type Results } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { DIR, FRIEND, id, OWNER, PEOPLE_SQL, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'

/**
 * Issue #617: a new report emails info@decantiwine.com.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and every
 * migration. Vault and pg_net are small stand-ins that record what they are
 * asked, so these tests don't show Vault decrypting or Resend taking an email.
 * PGlite has one connection, so two reports at the same moment aren't tried.
 * Every value is made up.
 */

const MIGRATION = '20270109_report_alert.sql'
const BEFORE = readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort().filter((name) => name < MIGRATION).at(-1)
const migration = existsSync(`${DIR}/${MIGRATION}`) ? readFileSync(`${DIR}/${MIGRATION}`, 'utf8') : ''
const KEY = 'made-up-key-1'
const NOTE = 'A made-up note'

/** Argument names, order and defaults as in pg_net. Only the owner may read Vault. */
const STAND_INS = `
  create schema vault;
  create table vault.secrets (name text unique, value text);
  create view vault.decrypted_secrets as select name, value as decrypted_secret from vault.secrets;
  create schema net;
  create table net.calls (id bigint generated always as identity, url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds int);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000)
    returns bigint language sql as $$ insert into net.calls (url, body, params, headers, timeout_milliseconds) values ($1, $2, $3, $4, $5) returning id $$;
`

type Notice = { severity?: string; message?: string }
type Call = { url: string; body: Record<string, string>; params: unknown; headers: Record<string, string>; timeout_milliseconds: number }

/** Runs it and returns what the database said: 'WARNING: ...' or 'NOTICE: ...'. */
async function said(db: PGlite, sql: string): Promise<string[]> {
  const lines: string[] = []
  await db.exec(sql, { onNotice: (notice: Notice) => lines.push(`${notice.severity}: ${notice.message}`) })
  return lines
}

const rows = async <T>(db: PGlite, sql: string) => ((await db.query(sql)) as Results<T>).rows
const calls = (db: PGlite) => rows<Call>(db, 'select url, body, params, headers, timeout_milliseconds from net.calls order by id')
const rules = (db: PGlite) => rows<{ kind: string; name: string; is: string }>(db, RULES_SQL)
const reports = async (db: PGlite) => (await rows(db, 'select id from public.user_reports')).length
const saveKey = (value: string | null) =>
  `delete from vault.secrets; insert into vault.secrets values ('report_alert_resend_key', ${value === null ? 'null' : `'${value}'`});`

const values = (n: number, reason: string, at = '') => `('${id(n)}', '${OWNER}', '${FRIEND}', '${reason}', '${NOTE}'${at && `, ${at}`})`
/** As reportsDb.ts sends it: the signed-in reporter's own insert, without a time. */
const asReporter = (sql: string) => `
  select set_config('request.jwt.claims', '${JSON.stringify({ sub: OWNER, role: 'authenticated' })}', true);
  set role authenticated; ${sql}; reset role;
`
const report = (n: number, reason = 'spam') =>
  asReporter(`insert into public.user_reports (id, reporter_id, target_user_id, reason, note) values ${values(n, reason)}`)
/** The clock stands still inside a test, so the reports get older instead. */
const wait = (time: string) => `update public.user_reports set created_at = created_at - interval '${time}';`
/** The start of the 15-minute window the test's own time is in. */
const WINDOW = `date_bin(interval '15 minutes', now(), timestamptz 'epoch')`
const at = (n: number, time: string) => `update public.user_reports set created_at = ${time} where id = '${id(n)}';`
const counts = async (db: PGlite) => (await calls(db)).map(({ body }) => Number(body.text.match(/last 7 days: (\d+)$/)![1]))

const db = await PGlite.create()
for (const { name, sql } of [...schemaFiles(BEFORE), { name: 'the people', sql: PEOPLE_SQL }, { name: 'the stand-ins', sql: STAND_INS }]) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}
const before = await rules(db)
await db.exec(migration)
test.after(() => db.close())
/** Each test leaves nothing behind. */
test.beforeEach(async () => {
  await db.exec(`begin; ${saveKey(KEY)}`)
})
test.afterEach(async () => {
  await db.exec('rollback')
})

test('criterion 1: a report makes one email request, with the four fields and nothing a person typed', async () => {
  const [{ now }] = await rows<{ now: string }>(db, `select to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as now`)
  assert.deepEqual(await said(db, report(600, 'harassment')), [])
  const sent = await calls(db)
  assert.deepEqual(sent, [{
    url: 'https://api.resend.com/emails',
    body: {
      from: 'Decanti reports <reports@decantiwine.com>',
      to: 'info@decantiwine.com',
      reply_to: 'info@decantiwine.com',
      subject: `Decanti report ${id(600)}`,
      text: `Report ID: ${id(600)}\nReason: harassment\nTime: ${now} UTC\nReports in the last 7 days: 1`,
    },
    params: {},
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    timeout_milliseconds: 5000,
  }])
  for (const personal of [NOTE, OWNER, FRIEND, 'Name 1', 'Name 2', 'example.com']) {
    assert.equal(JSON.stringify(sent).includes(personal), false, personal)
  }
})

test('criterion 2: one email per 15-minute window, and the next one counts the reports that sent none', async () => {
  await db.exec(report(600) + at(600, WINDOW) + report(601))
  assert.deepEqual(await counts(db), [1])
  // The same two, now at the very end of the window before.
  await db.exec(at(600, `${WINDOW} - interval '2 microseconds'`) + at(601, `${WINDOW} - interval '1 microsecond'`) + report(602))
  assert.deepEqual(await counts(db), [1, 3])
})

test("criterion 2: a steady run of reports can't delay the next email", async () => {
  // Each less than 15 minutes after the one before, up to a second before this window.
  for (const [n, ago] of [[600, '28 minutes'], [601, '14 minutes'], [602, '1 second']] as const) {
    await db.exec(report(n) + at(n, `${WINDOW} - interval '${ago}'`))
  }
  await db.exec('delete from net.calls;' + report(603))
  assert.deepEqual(await counts(db), [4])
})

test('criterion 2: the count goes back 7 days', async () => {
  await db.exec(report(600) + wait('1 day') + report(601) + wait('6 days') + report(602))
  assert.deepEqual(await counts(db), [1, 2, 2])
})

test('criterion 2: reports saved together send one email, and an insert that saves none sends none', async () => {
  const insert = (list: string) => asReporter(`insert into public.user_reports (id, reporter_id, target_user_id, reason, note) values ${list} on conflict do nothing`)
  await db.exec(insert([values(600, 'spam'), values(601, 'hate')].join()))
  assert.deepEqual(await counts(db), [2])
  assert.deepEqual(await said(db, wait('1 hour') + insert(values(600, 'spam'))), [])
  assert.deepEqual(await counts(db), [2])
})

test("the time is the server's, whatever the request says", async () => {
  for (const [n, at] of [[600, "now() - interval '1 year'"], [601, "now() + interval '1 year'"]] as const) {
    await db.exec(asReporter(`insert into public.user_reports (id, reporter_id, target_user_id, reason, note, created_at) values ${values(n, 'spam', at)}`))
  }
  assert.deepEqual(await rows(db, 'select id from public.user_reports where created_at <> now()'), [])
  assert.deepEqual(await counts(db), [1])
})

const MISSING = 'WARNING: No email about a new report: the Vault secret report_alert_resend_key is missing or empty'
const FAILED = (code: string) =>
  `WARNING: No email about a new report: error ${code} while reading the Vault secret report_alert_resend_key or calling pg_net`
const boom = `begin raise exception 'sent % and ${KEY}', $1; end`
const NO_EMAIL: [string, string, string][] = [
  ['no key', 'delete from vault.secrets;', MISSING],
  ['a null key', saveKey(null), MISSING],
  ['an empty key', saveKey(''), MISSING],
  ['a blank key', saveKey(' \n'), MISSING],
  ['no Vault', 'drop schema vault cascade;', FAILED('42P01')],
  ['no pg_net', 'drop schema net cascade;', FAILED('3F000')],
  ['Vault raises', `create function vault.boom(text) returns text language plpgsql as $$ ${boom} $$; create or replace view vault.decrypted_secrets as select name, vault.boom(value) as decrypted_secret from vault.secrets;`, FAILED('P0001')],
  ['pg_net raises', `create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000) returns bigint language plpgsql as $$ ${boom} $$;`, FAILED('P0001')],
]

test('criterion 3: with no key, or a call that fails, the report is saved and the warning holds no key', async () => {
  for (const [what, sql, warning] of NO_EMAIL) {
    await db.exec(`savepoint start; ${sql}`)
    // The reporter's insert goes through, so the app shows its thanks.
    assert.deepEqual(await said(db, report(600)), [warning], what)
    assert.equal(warning.includes(KEY), false)
    assert.equal(await reports(db), 1, what)
    await db.exec('rollback to start')
  }
})

test('a wait for a lock is cut off after a second, so it ends in a warning and not a lost report', async () => {
  // PGlite has one connection, so no lock can be held against it. This shows the limit is on
  // while pg_net is called, and that the reporter's own setting is back afterwards.
  await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000)
    returns bigint language plpgsql as $$ begin raise warning 'lock_timeout %', current_setting('lock_timeout'); return 1; end $$;`)
  assert.deepEqual(await said(db, report(600)), ['WARNING: lock_timeout 1s'])
  assert.deepEqual(await rows(db, 'show lock_timeout'), [{ lock_timeout: '0' }])
})

test('the key is read for each email, and a pasted line break is not part of it', async () => {
  await db.exec(report(600) + wait('1 hour') + saveKey('made-up-key-2\n') + report(601))
  assert.deepEqual((await calls(db)).map(({ headers }) => headers.Authorization), [`Bearer ${KEY}`, 'Bearer made-up-key-2'])
})

test('criterion 4: no app role can run the function or read the key', async () => {
  assert.deepEqual(await rows(db, `
    select prosecdef, proconfig,
      (select array_agg(role) from unnest(array['anon', 'authenticated', 'service_role']) role where has_function_privilege(role, oid, 'execute')) as may_execute,
      exists (select 1 from aclexplode(proacl) where grantee = 0) as everyone
    from pg_proc where proname = 'email_new_report'`),
  [{ prosecdef: true, proconfig: ['search_path=""', 'lock_timeout=1s'], may_execute: null, everyone: false }])

  await db.exec(report(600))
  for (const role of ['anon', 'authenticated', 'service_role']) {
    for (const sql of ['select private.email_new_report()', 'select * from vault.decrypted_secrets', 'select * from vault.secrets']) {
      await db.exec(`savepoint start; set local role ${role}`)
      await assert.rejects(db.exec(sql), /permission denied/, `${role}: ${sql}`)
      await db.exec('rollback to start')
    }
  }
})

test('the migration adds one function and one trigger, can run twice, and its undo leaves nothing', async () => {
  const after = await rules(db)
  const name = (rule: { kind: string; name: string }) => `${rule.kind} ${rule.name}`
  const ours = ['function private.email_new_report()', 'trigger user_reports user_reports_email']
  assert.deepEqual(after.map(name).filter((rule) => ours.includes(rule)), ours)
  assert.deepEqual(after.filter((rule) => !ours.includes(name(rule))), before)

  await db.exec(migration)
  assert.deepEqual(await rules(db), after)
  await db.exec(undoOf(MIGRATION))
  assert.deepEqual(await rules(db), before)
})

test('the file holds no key and never writes to Vault', () => {
  assert.notEqual(migration, '')
  assert.doesNotMatch(migration, /\bre_\w+|eyJ|sb_secret|[0-9a-f]{32}/i)
  assert.doesNotMatch(migration, /vault\.(create|update)_secret|(insert into|update|delete from) vault/i)
})

test('every migration runs with no Vault or pg_net, and a report is still saved', async (t) => {
  const plain = await PGlite.create()
  t.after(() => plain.close())
  for (const { sql } of schemaFiles()) await plain.exec(sql)
  await plain.exec(PEOPLE_SQL)
  assert.deepEqual(await said(plain, `begin; ${report(600)} commit;`), [FAILED('42P01')])
  assert.equal(await reports(plain), 1)
})
