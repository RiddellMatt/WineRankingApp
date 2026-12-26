import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { FREE_WINE_LIMIT } from '../src/config.ts'
import { DIR, id, schemaFiles } from './support/friends-database.ts'

/**
 * Issue #581: the free cellar cap refuses new tried wines and lets the stored
 * ones be edited, also when the app saves them with an upsert.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and every
 * migration, asked as the app asks: the `authenticated` role with the person's
 * id in the token. The auth and storage schemas are stand-ins. One connection,
 * so not two saves at the same moment.
 */

const FIX = '20261229_free_cellar_edit_stored.sql'
const OLD = '20261219_free_cellar_cap_20.sql'
const BEFORE_FIX = '20261228_neutral_default_name.sql'

/** Free, past the cap: `FREE_WINE_LIMIT + 1` tried wines and one on the wishlist. */
const OVER = id(1)
/** Free, with exactly the cap. */
const AT_CAP = id(2)
/** Free, with one tried wine. */
const ROOM = id(3)
const PRO = id(4)
const PEOPLE: [string, number][] = [[OVER, FREE_WINE_LIMIT + 1], [AT_CAP, FREE_WINE_LIMIT], [ROOM, 1], [PRO, FREE_WINE_LIMIT + 1]]

const wineId = (person: string, n: number) => id(Number(person.slice(-2)) * 1000 + n)
const WISH = 900
const NEW = 901
interface Row { id: string; user_id: string; name: string; type: string; rating: number; status: string; added_at: number }
const row = (person: string, n: number, name: string, status = 'tried'): Row => ({ id: wineId(person, n), user_id: person, name, type: 'Red', rating: 8, status, added_at: n })
const wines = (person: string, count: number, name: string) => Array.from({ length: count }, (_, n) => row(person, n + 1, name))

const COLUMNS = 'id, user_id, name, type, rating, status, added_at'
const INSERT = `insert into public.wines (${COLUMNS}) select ${COLUMNS} from jsonb_populate_recordset(null::public.wines, $1)`
/** What the data API makes of the app's upsert: every column sent is set, the ids too. */
const UPSERT = `${INSERT} on conflict (id) do update set ${COLUMNS.split(', ').map((column) => `${column} = excluded.${column}`).join(', ')}`
const UPDATE_STATUS = 'update public.wines set status = $2 where id = $1'

async function database(upTo?: string): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of schemaFiles(upTo)) {
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  for (const [person, count] of PEOPLE) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [person, `${person}@example.com`])
    // Pro while the wines go in, then free again, as when an invite month ends.
    await db.query('update public.profiles set is_pro = true where id = $1', [person])
    await db.query(INSERT, [JSON.stringify([...wines(person, count, 'stored'), row(person, WISH, 'stored', 'wishlist')])])
    if (person !== PRO) await db.query('update public.profiles set is_pro = false where id = $1', [person])
  }
  return db
}

/** One request as this person's app, undone afterwards. Returns the wines as they were left, or throws the refusal. */
async function as(db: PGlite, person: string, sql: string, params: unknown[]): Promise<Row[]> {
  let left: Row[] = []
  await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: person, role: 'authenticated' })])
    await tx.exec('set local role authenticated')
    await tx.query(sql, params)
    await tx.exec('reset role')
    left = (await tx.query<Row>(`select ${COLUMNS} from public.wines order by id`)).rows
    await tx.rollback()
  })
  return left
}
const upsert = (db: PGlite, person: string, ...rows: Row[]) => as(db, person, UPSERT, [JSON.stringify(rows)])
const triedOf = (rows: Row[], person: string) => rows.filter((wine) => wine.user_id === person && wine.status === 'tried')
const FULL = /Free cellar is full\./

const before = await database(BEFORE_FIX)
const latest = await database()
test.after(async () => {
  await Promise.all([before.close(), latest.close()])
})

test('the accounts are as meant: free ones past, at and under the cap, and one Pro', async () => {
  for (const db of [before, latest]) {
    const { rows } = await db.query<{ id: string; is_pro: boolean; tried: number }>(
      `select p.id, p.is_pro, (select count(*)::int from public.wines w where w.user_id = p.id and w.status = 'tried') as tried from public.profiles p order by p.id`,
    )
    assert.deepEqual(rows, PEOPLE.map(([person, tried]) => ({ id: person, is_pro: person === PRO, tried })))
  }
})

test('past the cap, an upsert of a stored tried wine saves it', async () => {
  const left = triedOf(await upsert(latest, OVER, row(OVER, 3, 'edited')), OVER)
  assert.deepEqual(left.filter((wine) => wine.name === 'edited').map((wine) => wine.id), [wineId(OVER, 3)])
  assert.equal(left.length, FREE_WINE_LIMIT + 1)
})

test('past the cap, the whole cellar saves in one upsert', async () => {
  const left = triedOf(await upsert(latest, OVER, ...wines(OVER, FREE_WINE_LIMIT + 1, 'edited')), OVER)
  assert.equal(left.length, FREE_WINE_LIMIT + 1)
  assert.ok(left.every((wine) => wine.name === 'edited'))
})

test('without the new migration both are refused, which is the bug', async () => {
  await assert.rejects(upsert(before, OVER, row(OVER, 3, 'edited')), FULL)
  await assert.rejects(upsert(before, OVER, ...wines(OVER, FREE_WINE_LIMIT + 1, 'edited')), FULL)
})

test('a new tried wine is refused past the cap and at it, by insert, by upsert, and along with stored ones', async () => {
  for (const person of [OVER, AT_CAP]) {
    const added = row(person, NEW, 'new')
    await assert.rejects(as(latest, person, INSERT, [JSON.stringify([added])]), FULL)
    await assert.rejects(upsert(latest, person, added), FULL)
    await assert.rejects(upsert(latest, person, row(person, 1, 'edited'), added), FULL)
  }
})

test('a wishlist wine marked as tried is refused past the cap and at it, by upsert and by update', async () => {
  for (const person of [OVER, AT_CAP]) {
    await assert.rejects(upsert(latest, person, row(person, WISH, 'edited')), FULL)
    await assert.rejects(as(latest, person, UPDATE_STATUS, [wineId(person, WISH), 'tried']), FULL)
  }
})

test("upserting another account's wine id changes nothing, whether or not the sender has room", async () => {
  const stored = await as(latest, OVER, 'select 1', [])
  const target = { ...row(OVER, 3, 'taken'), user_id: ROOM }
  await assert.rejects(upsert(latest, ROOM, target), /row-level security/)
  await assert.rejects(upsert(latest, AT_CAP, { ...target, user_id: AT_CAP }), FULL)
  await assert.rejects(upsert(latest, ROOM, { ...target, user_id: OVER }), /row-level security/)
  assert.deepEqual(await as(latest, OVER, 'select 1', []), stored)
})

test('with room, on Pro, and for the wishlist, wines are added as before', async () => {
  assert.equal(triedOf(await upsert(latest, ROOM, row(ROOM, NEW, 'new')), ROOM).length, 2)
  assert.equal(triedOf(await upsert(latest, PRO, row(PRO, NEW, 'new')), PRO).length, FREE_WINE_LIMIT + 2)
  const left = await upsert(latest, OVER, row(OVER, NEW, 'new', 'wishlist'))
  assert.equal(left.filter((wine) => wine.user_id === OVER && wine.status === 'wishlist').length, 2)
})

test('the migration is the old function plus one clause, and its undo brings the old one back', async () => {
  const statement = (file: string) => /create or replace function[\s\S]*?\n\$\$;\n/.exec(readFileSync(`${DIR}/${file}`, 'utf8'))![0]
  const clause = /\n {2}-- An upsert of a stored wine[\s\S]*?\n {2}end if;\n/
  assert.match(statement(FIX), clause)
  // Anything looser would let a new wine past the count.
  assert.match(clause.exec(statement(FIX))![0], /TG_OP = 'INSERT' and exists[\s\S]*where w\.id = NEW\.id and w\.user_id = NEW\.user_id and w\.status = 'tried'\n/)
  assert.equal(statement(FIX).replace(clause, ''), statement(OLD))

  const db = await database(FIX)
  try {
    const access = `select prosecdef, proconfig, has_function_privilege('authenticated', oid, 'execute') as app from pg_proc where oid = 'private.enforce_free_cellar_cap()'::regprocedure`
    assert.deepEqual((await db.query(access)).rows, (await before.query(access)).rows)
    await db.exec(statement(OLD))
    await assert.rejects(upsert(db, OVER, row(OVER, 3, 'edited')), FULL)
  } finally {
    await db.close()
  }
})
