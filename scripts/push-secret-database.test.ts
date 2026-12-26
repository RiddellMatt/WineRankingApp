import { PGlite, type Results } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { ASKED_BY_OWNER, DIR, FRIEND, id, OWNER, PEOPLE_SQL, RULES_SQL, schemaFiles, STRANGER, undoOf } from './support/friends-database.ts'

/**
 * Issues #694 and #618: the push trigger and the three timed jobs read the push
 * secret from Vault on each call.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and every
 * migration. Vault, pg_net, pg_cron and the dashboard webhook are small
 * stand-ins that record what they are asked, so these tests don't show Vault
 * decrypting, a request arriving or a job firing. Every value is made up.
 */

const MIGRATION = '20270101_push_secret_from_vault.sql'
const TRIGGER = 'notifications-push-dispatch'
const BEFORE = readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort().filter((name) => name < MIGRATION).at(-1)
const migration = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
const FUNCTIONS = 'https://wqkllahjpusemdpznxfb.supabase.co/functions/v1'
const OLD = 'made-up-old-value'
const VALUE = 'made-up-value-1'

const JOBS = [
  { jobname: 'clean-scan-uploads', schedule: '30 8 * * *', active: true, calls: 'clean-scan-uploads', timeout: 60000 },
  { jobname: 'dinner-nudges', schedule: '5 * * * 5,6', active: false, calls: 'send-dinner-nudges', timeout: 10000 },
  { jobname: 'trial-reminders', schedule: '0 17 * * *', active: true, calls: 'send-trial-reminders', timeout: 10000 },
]
const oldCommand = (job: (typeof JOBS)[number], secret: string) =>
  `select net.http_post(url:='${FUNCTIONS}/${job.calls}', headers:='{"x-push-dispatch-secret":"${secret}"}'::jsonb, timeout_milliseconds:=${job.timeout})`

/** Argument names, order and defaults as in pg_net and pg_cron. Only the owner may read Vault. */
const STAND_INS = `
  create schema vault;
  create table vault.secrets (name text unique, value text);
  create view vault.decrypted_secrets as select name, value as decrypted_secret from vault.secrets;
  create schema net;
  create table net.calls (id bigint generated always as identity, url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds int);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000)
    returns bigint language sql as $$ insert into net.calls (url, body, params, headers, timeout_milliseconds) values ($1, $2, $3, $4, $5) returning id $$;
  create schema cron;
  create table cron.job (jobid bigint generated always as identity (start with 7), schedule text not null, command text not null, active boolean not null default true, jobname text);
  create function cron.alter_job(job_id bigint, schedule text default null, command text default null, database text default null, username text default null, active boolean default null)
    returns void language sql as $$
      update cron.job j set schedule = coalesce($2, j.schedule), command = coalesce($3, j.command), active = coalesce($6, j.active) where jobid = $1
    $$;
  create schema supabase_functions;
  create table supabase_functions.calls (args text[]);
  create function supabase_functions.http_request() returns trigger language plpgsql security definer
    as $$ begin insert into supabase_functions.calls values (array[TG_ARGV[0], TG_ARGV[1], TG_ARGV[2], TG_ARGV[3], TG_ARGV[4]]); return NEW; end $$;
`
const OLD_SETUP = `
  create trigger "${TRIGGER}" after insert on public.notifications for each row
    execute function supabase_functions.http_request('${FUNCTIONS}/dispatch-notification-push', 'POST', '{"x-push-dispatch-secret":"${OLD}"}', '{}', '5000');
  ${JOBS.map((job) => `insert into cron.job (schedule, command, active, jobname) values ('${job.schedule}', '${oldCommand(job, OLD).replaceAll("'", "''")}', ${job.active}, '${job.jobname}');`).join('\n')}
  insert into cron.job (schedule, command, jobname) values ('0 0 * * *', 'select 1', 'someone-elses-job');
`

type Notice = { severity?: string; message?: string }
type Call = { url: string; body: Record<string, unknown>; params: unknown; headers: Record<string, string>; timeout_milliseconds: number }

/** Runs it and returns what the database said: 'WARNING: ...' or 'NOTICE: ...'. */
async function said(db: PGlite, sql: string): Promise<string[]> {
  const lines: string[] = []
  await db.exec(sql, { onNotice: (notice: Notice) => lines.push(`${notice.severity}: ${notice.message}`) })
  return lines
}

/** Everything up to this migration, then `setUp`. */
async function database(setUp: string): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of [...schemaFiles(BEFORE), { name: 'the people', sql: PEOPLE_SQL }, { name: 'the set-up', sql: setUp }]) {
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  return db
}

const rows = async <T>(db: PGlite, sql: string) => ((await db.query(sql)) as Results<T>).rows
const calls = (db: PGlite) => rows<Call>(db, 'select url, body, params, headers, timeout_milliseconds from net.calls order by id')
const jobs = (db: PGlite) => rows<{ jobid: number; schedule: string; command: string; active: boolean; jobname: string }>(db, 'select * from cron.job order by jobname')
const rules = (db: PGlite) => rows<{ kind: string; name: string; is: string }>(db, RULES_SQL)
const triggers = (db: PGlite) =>
  rows<{ name: string; is: string }>(db, `select tgname as name, pg_get_triggerdef(oid) as is from pg_trigger where tgrelid = 'public.notifications'::regclass and not tgisinternal`)
const save = (value: string | null) => `delete from vault.secrets; insert into vault.secrets values ('push_dispatch_secret', ${value === null ? 'null' : `'${value}'`});`

const NOTICE = id(500)
/** A notice written by the server's role, which can't read Vault itself. */
const insert = (noticeId = NOTICE) => `
  set role service_role;
  insert into public.notifications (id, recipient_id, actor_id, type) values ('${noticeId}', '${OWNER}', '${FRIEND}', 'friend_request');
  reset role;
`
const saved = async (db: PGlite) => (await rows(db, `select id from public.notifications where id = '${NOTICE}'`)).length

const db = await database(STAND_INS + OLD_SETUP)
const before = { rules: await rules(db), jobs: await jobs(db) }
await db.exec(migration)
test.after(() => db.close())
/** Each test leaves nothing behind. */
test.beforeEach(async () => {
  await db.exec(`begin; ${save(VALUE)}; delete from public.notifications; delete from net.calls;`)
})
test.afterEach(async () => {
  await db.exec('rollback')
})

const HEADERS = { 'Content-Type': 'application/json', 'x-push-dispatch-secret': VALUE }
const MISSING = (name: string) => `WARNING: No push call to ${name}: the Vault secret push_dispatch_secret is missing or empty`
const FAILED = (name: string, code: string) =>
  `WARNING: No push call to ${name}: error ${code} while reading the Vault secret push_dispatch_secret or calling pg_net`

test('criterion 1: one push trigger, on insert, for each row, and the old webhook is gone', async () => {
  assert.deepEqual(await triggers(db), [{
    name: TRIGGER,
    is: `CREATE TRIGGER "${TRIGGER}" AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION private.push_new_notification()`,
  }])
})

test('criterion 2: one notice makes one call, with exactly these headers and this body', async () => {
  assert.deepEqual(await said(db, insert()), [])
  assert.deepEqual(await calls(db), [{
    url: `${FUNCTIONS}/dispatch-notification-push`,
    body: { type: 'INSERT', table: 'notifications', schema: 'public', record: { id: NOTICE } },
    params: {},
    headers: HEADERS,
    timeout_milliseconds: 5000,
  }])
  assert.deepEqual(await rows(db, 'select * from supabase_functions.calls'), [])
})

test('criterion 2: a friend request sent from the app, and two notices at once, make one call each', async () => {
  await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: STRANGER, role: 'authenticated' })])
  await db.exec(`set role authenticated; insert into public.friendships (requester_id, addressee_id) values ('${STRANGER}', '${ASKED_BY_OWNER}'); reset role;`)
  const sent = await calls(db)
  const [notice] = await rows<{ id: string }>(db, 'select id from public.notifications')
  assert.deepEqual(sent.map(({ body, headers }) => [body.record, headers]), [[{ id: notice.id }, HEADERS]])

  await db.exec(`insert into public.notifications (recipient_id, type) values ('${OWNER}', 'reaction'), ('${OWNER}', 'reaction')`)
  assert.equal((await calls(db)).length, 3)
})

test('criterion 3: a new Vault value is in the next call', async () => {
  await db.exec(insert())
  await db.exec(save('made-up-value-2') + insert(id(501)))
  // A pasted line break isn't part of the value.
  await db.exec(save('made-up-value-3\n') + insert(id(502)))
  assert.deepEqual((await calls(db)).map(({ headers }) => headers['x-push-dispatch-secret']), [VALUE, 'made-up-value-2', 'made-up-value-3'])
})

const NO_VALUE: [string, string][] = [['missing', 'delete from vault.secrets;'], ['null', save(null)], ['empty', save('')], ['blank', save(' \n')]]

test('criterion 4: without a value the notice is saved, no call is made, and the log says why', async () => {
  for (const [what, sql] of NO_VALUE) {
    await db.exec(`savepoint start; ${sql}`)
    assert.deepEqual(await said(db, insert()), [MISSING('dispatch-notification-push')], what)
    assert.equal(await saved(db), 1, what)
    assert.deepEqual(await calls(db), [], what)
    await db.exec('rollback to start')
  }
})

const boom = `begin raise exception 'sent % and ${VALUE}', $1; end`
const BROKEN: [string, string, string][] = [
  ['no Vault', 'drop schema vault cascade;', '42P01'],
  ['no pg_net', 'drop schema net cascade;', '3F000'],
  ['Vault raises', `create function vault.boom(text) returns text language plpgsql as $$ ${boom} $$; create or replace view vault.decrypted_secrets as select name, vault.boom(value) as decrypted_secret from vault.secrets;`, 'P0001'],
  ['pg_net raises', `create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000) returns bigint language plpgsql as $$ ${boom} $$;`, 'P0001'],
]

test('criterion 5: with Vault or pg_net absent or failing, the notice is saved and the warning holds no value', async () => {
  for (const [what, sql, code] of BROKEN) {
    await db.exec(`savepoint start; ${sql}`)
    const lines = await said(db, insert())
    assert.deepEqual(lines, [FAILED('dispatch-notification-push', code)], what)
    assert.equal(await saved(db), 1, what)
    await db.exec('rollback to start')
  }
})

test('criterion 6: each job calls its own function, and keeps its id, schedule, name and active state', async () => {
  const after = await jobs(db)
  const settings = (list: typeof after) => list.map(({ jobid, jobname, schedule, active }) => ({ jobid, jobname, schedule, active }))
  assert.deepEqual(settings(after), settings(before.jobs))
  assert.equal(after.find(({ jobname }) => jobname === 'someone-elses-job')!.command, 'select 1')

  for (const job of JOBS) {
    await db.exec('delete from net.calls')
    const { command } = after.find(({ jobname }) => jobname === job.jobname)!
    assert.deepEqual(await said(db, command), [])
    assert.deepEqual(await calls(db), [{ url: `${FUNCTIONS}/${job.calls}`, body: {}, params: {}, headers: HEADERS, timeout_milliseconds: job.timeout }])
  }
})

test('criterion 7: without a value a job run makes no call, warns and does not fail', async () => {
  const after = await jobs(db)
  for (const job of JOBS) {
    const { command } = after.find(({ jobname }) => jobname === job.jobname)!
    for (const [what, sql] of NO_VALUE) {
      await db.exec(sql)
      assert.deepEqual(await said(db, command), [MISSING(job.calls)], `${job.jobname}, ${what}`)
    }
  }
  assert.deepEqual(await calls(db), [])
})

test('criterion 8: a job that is not there is skipped with a notice, and none is created', async (t) => {
  const skipped = (list: string[]) => list.filter((line) => line.includes('Skipped the job'))
  const line = (name: string) => `NOTICE: Skipped the job ${name}: it is not in this database`

  await db.exec(`delete from cron.job where jobname = 'dinner-nudges'`)
  assert.deepEqual(skipped(await said(db, migration)), [line('dinner-nudges')])
  assert.deepEqual((await jobs(db)).map(({ jobname }) => jobname), ['clean-scan-uploads', 'someone-elses-job', 'trial-reminders'])

  const plain = await database('')
  t.after(() => plain.close())
  assert.deepEqual(skipped(await said(plain, migration)), ['trial-reminders', 'dinner-nudges', 'clean-scan-uploads'].map(line))
})

test('criterion 9: a second run changes nothing, and the first changed no other rule', async () => {
  const after = { rules: await rules(db), jobs: await jobs(db) }
  await db.exec(migration)
  assert.deepEqual({ rules: await rules(db), jobs: await jobs(db) }, after)

  const name = (rule: { kind: string; name: string }) => `${rule.kind} ${rule.name}`
  const ours = [
    'function private.call_push_function(text,jsonb,integer)',
    'function private.push_new_notification()',
    `trigger notifications ${TRIGGER}`,
  ]
  const others = (list: typeof after.rules) => list.filter((rule) => !ours.includes(name(rule)))
  assert.deepEqual(after.rules.map(name).filter((rule) => ours.includes(rule)), ours)
  assert.deepEqual(others(after.rules), others(before.rules))
})

test('criterion 10: only the owner may execute the new functions, and their search path is empty', async () => {
  const found = await rows(db, `
    select proname, prosecdef, proconfig,
      (select array_agg(role) from unnest(array['anon', 'authenticated', 'service_role']) role where has_function_privilege(role, oid, 'execute')) as may_execute,
      exists (select 1 from aclexplode(proacl) where grantee = 0) as everyone
    from pg_proc where proname in ('call_push_function', 'push_new_notification') order by proname`)
  const locked = { proconfig: ['search_path=""'], may_execute: null, everyone: false }
  assert.deepEqual(found, [
    { proname: 'call_push_function', prosecdef: false, ...locked },
    { proname: 'push_new_notification', prosecdef: true, ...locked },
  ])
})

test('the four definitions hold no secret, and criterion 11: the file holds only placeholders and never writes to Vault', async () => {
  const definitions = JSON.stringify([await triggers(db), await jobs(db), await rules(db)])
  assert.equal(definitions.includes(OLD), false)
  assert.equal(definitions.includes(VALUE), false)

  const values = [...migration.matchAll(/"x-push-dispatch-secret":"([^"]*)"/g)].map(([, value]) => value)
  assert.deepEqual(values, Array(4).fill('<PUSH_DISPATCH_SECRET>'))
  assert.doesNotMatch(migration, /authorization|apikey|bearer|eyJ|sb_secret|[0-9a-f]{32}/i)
  assert.doesNotMatch(migration, /vault\.(create|update)_secret|(insert into|update|delete from) vault/i)
})

test('criterion 12: the gateway lets the trigger in without a sign-in token, and the function checks the secret', () => {
  assert.match(
    readFileSync('supabase/config.toml', 'utf8'),
    /# [^\n]*\n# function checks x-push-dispatch-secret\.\n\[functions\.dispatch-notification-push\]\nverify_jwt = false\n/,
  )
  assert.match(
    readFileSync('supabase/functions/dispatch-notification-push/index.ts', 'utf8'),
    /if \(req\.headers\.get\('x-push-dispatch-secret'\) !== WEBHOOK_SECRET\) \{\s*return jsonResponse\(\{ error: 'Unauthorized' \}, 401\)/,
  )
})

test('criterion 14: the undo brings back a webhook with no API key and the three commands, and the file can be applied again', async () => {
  const after = { rules: await rules(db), jobs: await jobs(db) }
  await db.exec(undoOf(MIGRATION))

  const undone = await rules(db)
  assert.deepEqual(undone.filter(({ kind }) => kind === 'function'), before.rules.filter(({ kind }) => kind === 'function'))
  assert.equal((await triggers(db)).length, 1)
  await db.exec(insert())
  const [{ args }] = await rows<{ args: string[] }>(db, 'select args from supabase_functions.calls')
  assert.deepEqual([args[0], args[1], JSON.parse(args[2]), args[3], args[4]], [
    `${FUNCTIONS}/dispatch-notification-push`, 'POST', { ...HEADERS, 'x-push-dispatch-secret': '<PUSH_DISPATCH_SECRET>' }, '{}', '5000',
  ])
  assert.deepEqual(await calls(db), [])

  const commands = new Map(JOBS.map((job) => [job.jobname, oldCommand(job, '<PUSH_DISPATCH_SECRET>')]))
  assert.deepEqual(await jobs(db), before.jobs.map((job) => ({ ...job, command: commands.get(job.jobname) ?? job.command })))

  await db.exec(migration)
  assert.deepEqual({ rules: await rules(db), jobs: await jobs(db) }, after)
})

test('criterion 15: every migration runs with no Vault, pg_net or pg_cron, and a notice is still saved', async (t) => {
  const files = schemaFiles()
  assert.ok(files.some(({ name }) => name === MIGRATION), 'not skipped')
  const plain = await PGlite.create()
  t.after(() => plain.close())
  for (const { sql } of files) await plain.exec(sql)
  await plain.exec(PEOPLE_SQL)
  assert.deepEqual(await said(plain, insert()), [FAILED('dispatch-notification-push', '42P01')])
  assert.equal(await saved(plain), 1)
})
