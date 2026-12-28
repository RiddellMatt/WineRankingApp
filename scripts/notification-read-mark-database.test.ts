import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DIR, FRIEND, id, OWNER, PEOPLE_SQL, RULES_SQL, schemaFiles, STRANGER, undoOf } from './support/friends-database.ts'

/**
 * Issue #817: the app can change only a notice's read mark.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and the
 * migrations in order, asked as the app asks: the `authenticated` role with the
 * person's id in the token. The app's own code, over HTTP, is in
 * notification-read-mark-http.test.ts.
 */

const MIGRATION = '20270108_notification_read_mark.sql'
const migration = () => readFileSync(`${DIR}/${MIGRATION}`, 'utf8')

const FIRST = id(101)
const SECOND = id(102)
const FRIENDS_OWN = id(103)
const WINE = id(201)
const READ = '2027-01-01T10:00:00.000Z'

const SETUP_SQL = `
  ${PEOPLE_SQL}
  insert into public.wines (id, user_id, name, type, rating, region, added_at) values ('${WINE}', '${OWNER}', 'Barolo', 'Red', 8, 'Piedmont', 1798000000000);
`
const NOTICES_SQL = `
  delete from public.notifications;
  insert into public.notifications (id, recipient_id, actor_id, type, payload, created_at) values
    ('${FIRST}', '${OWNER}', '${FRIEND}', 'reaction', '{"wine_name":"Barolo"}', '2027-01-01'),
    ('${SECOND}', '${OWNER}', '${FRIEND}', 'friend_accepted', '{}', '2027-01-01'),
    ('${FRIENDS_OWN}', '${FRIEND}', '${OWNER}', 'friend_accepted', '{}', '2027-01-01');
`

async function database({ without }: { without?: string } = {}): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of schemaFiles()) {
    if (name === without) continue
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  await db.exec(SETUP_SQL)
  return db
}

const db = await database()
test.after(() => db.close())
test.beforeEach(() => db.exec(NOTICES_SQL))

/** One request as this role; returns how many rows it changed. */
async function as(role: string, person: string | null, sql: string, params: unknown[] = []): Promise<number> {
  let changed = 0
  await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role, ...(person && { sub: person }) })])
    await tx.exec(`set local role ${role}`)
    changed = (await tx.query(sql, params)).affectedRows ?? 0
  })
  return changed
}

type Notice = Record<string, unknown> & { id: string; read_at: Date | null }
const stored = async () => (await db.query<Notice>('select * from public.notifications order by id')).rows
const readIds = async () => (await stored()).filter((row) => row.read_at).map((row) => row.id)
const rules = async (from: PGlite) => (await from.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows
const REFUSED = { code: '42501', message: 'permission denied for table notifications' }

test('criterion 1: a person marks one notice as read, and nothing else about it changes', async () => {
  const [first, ...others] = await stored()
  assert.equal(await as('authenticated', OWNER, 'update public.notifications set read_at = $1 where id = $2', [READ, FIRST]), 1)
  assert.deepEqual(await stored(), [{ ...first, read_at: new Date(READ) }, ...others])
})

test('criterion 1: a person marks all their notices as read, and only theirs', async () => {
  assert.equal(await as('authenticated', OWNER, 'update public.notifications set read_at = $1 where read_at is null', [READ]), 2)
  assert.deepEqual(await readIds(), [FIRST, SECOND])
})

test("a person can't mark another person's notice as read", async () => {
  assert.equal(await as('authenticated', OWNER, 'update public.notifications set read_at = $1 where id = $2', [READ, FRIENDS_OWN]), 0)
  assert.deepEqual(await readIds(), [])
})

test('criterion 2: the read mark is the only field the app can change', async (t) => {
  const before = await stored()
  const fields = Object.keys(before[0])
  assert.ok(fields.length >= 7 && fields.includes('read_at'), String(fields))
  // Every field the table has, so a new one is covered too.
  for (const field of fields.filter((name) => name !== 'read_at')) {
    await t.test(`${field} is refused, alone and next to the read mark`, async () => {
      await assert.rejects(as('authenticated', OWNER, `update public.notifications set ${field} = ${field} where id = $1`, [FIRST]), REFUSED)
      await assert.rejects(as('authenticated', OWNER, `update public.notifications set read_at = now(), ${field} = ${field} where id = $1`, [FIRST]), REFUSED)
      assert.deepEqual(await stored(), before)
    })
  }
})

test('criterion 2: signed out, no field can be changed', async () => {
  const before = await stored()
  for (const field of Object.keys(before[0])) {
    await assert.rejects(as('anon', null, `update public.notifications set ${field} = ${field}`), REFUSED, field)
  }
  assert.deepEqual(await stored(), before)
})

test('criterion 3: the server role still writes, changes and removes notices', async () => {
  const added = id(104)
  assert.equal(await as('service_role', null, `insert into public.notifications (id, recipient_id, type) values ($1, $2, 'reaction')`, [added, OWNER]), 1)
  assert.equal(await as('service_role', null, `update public.notifications set payload = '{"a":1}', type = 'friend_request', read_at = now() where id = $1`, [added]), 1)
  assert.equal(await as('service_role', null, 'delete from public.notifications where id = $1', [added]), 1)
})

test('criterion 3: a friend request, its answer and a reaction still write their notices', async () => {
  await db.exec('delete from public.notifications')
  await as('authenticated', STRANGER, `insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [STRANGER, OWNER])
  await as('authenticated', OWNER, `update public.friendships set status = 'accepted' where requester_id = $1 and addressee_id = $2`, [STRANGER, OWNER])
  await as('authenticated', FRIEND, `insert into public.activity_reactions (reactor_id, target_user_id, target_wine_id, event_type, reaction_type) values ($1, $2, $3, 'logged', 'cheers')`, [FRIEND, OWNER, WINE])
  const sent = (await stored()).map(({ recipient_id, actor_id, type }) => ({ recipient_id, actor_id, type }))
  const expected = [
    { recipient_id: OWNER, actor_id: STRANGER, type: 'friend_request' },
    { recipient_id: STRANGER, actor_id: OWNER, type: 'friend_accepted' },
    { recipient_id: OWNER, actor_id: FRIEND, type: 'reaction' },
  ]
  const byType = (a: { type: unknown }, b: { type: unknown }) => String(a.type).localeCompare(String(b.type))
  assert.deepEqual(sent.sort(byType), expected.sort(byType))
})

test('criterion 4: the migration changes that one permission and nothing else, can run twice, and its undo takes it back', async (t) => {
  const copy = await database({ without: MIGRATION })
  t.after(() => copy.close())
  const before = await rules(copy)

  await copy.exec(migration())
  const after = await rules(copy)
  const changed = after.filter((rule, n) => rule.is !== before[n].is)
  assert.deepEqual(after.map(({ kind, name }) => `${kind} ${name}`), before.map(({ kind, name }) => `${kind} ${name}`))
  assert.deepEqual(changed.map(({ kind, name }) => `${kind} ${name}`), ['column notifications.read_at', 'table notifications'])
  // Each role's letters, in Postgres's short form: w is update, and only it goes.
  const grants = (list: typeof before) => list.find(({ kind, name }) => kind === 'table' && name === 'notifications')!.is
  assert.equal(grants(after), grants(before).replace(/\b(anon|authenticated)=(\w+)/g, (_, role, letters) => `${role}=${letters.replace('w', '')}`))
  assert.match(changed[0].is, /\{authenticated=w\/postgres\}$/)

  await copy.exec(migration())
  assert.deepEqual(await rules(copy), after, 'run twice')
  await copy.exec(undoOf(MIGRATION))
  assert.deepEqual(await rules(copy), before, 'undone')
})
