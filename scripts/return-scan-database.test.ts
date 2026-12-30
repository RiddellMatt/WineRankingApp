import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { FREE_AI_SCANS, GUEST_AI_SCANS } from '../supabase/functions/_shared/scanQuota.ts'
import { DIR, GUEST, id, OWNER, PEOPLE_SQL, RULES_SQL, schemaFiles, STRANGER, undoOf } from './support/friends-database.ts'

/**
 * Issue #957: `return_scan` gives back a free scan the app couldn't show.
 *
 * A real Postgres (PGlite, in memory) with every migration in order, asked as the
 * app asks. Calls at the same moment, and the scan functions' own rows, are in
 * return-scan-http.test.ts.
 */

const MIGRATION = '20270111_return_unshown_scan.sql'
const migration = () => readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
type Kind = 'menu' | 'label'
type Row = { id: string; user_id: string; counted: boolean; free: boolean; client_ref: string | null; returned_at: Date | null; created_at: Date }

async function database({ without }: { without?: string } = {}): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of schemaFiles()) {
    if (name === without) continue
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  await db.exec(PEOPLE_SQL)
  return db
}

const db = await database()
test.after(() => db.close())
test.beforeEach(() =>
  db.exec(`
    delete from public.menu_scan_usage; delete from public.label_scan_usage;
    update auth.users set is_anonymous = (id = '${GUEST}');
  `),
)

async function ask(role: string, person: string | null, sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  let rows: Record<string, unknown>[] = []
  await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role, ...(person && { sub: person }) })])
    await tx.exec(`set local role ${role}`)
    rows = (await tx.query<Record<string, unknown>>(sql, params)).rows
  })
  return rows
}
const giveBack = async (person: string, scan: string | null) =>
  (await ask('authenticated', person, 'select public.return_scan($1) as answer', [scan]))[0]!.answer

let next = 1000
/** A scan as the scan functions store it. Returns the app's id for it. */
async function scan(person: string, kind: Kind = 'menu', { free = true, counted = true, ref = id(++next) as string | null } = {}): Promise<string> {
  await db.query(`insert into public.${kind}_scan_usage (user_id, free, counted, client_ref) values ($1, $2, $3, $4)`, [person, free, counted, ref])
  return ref as string
}
const rowsOf = async (kind: Kind) => (await db.query<Row>(`select * from public.${kind}_scan_usage order by created_at, client_ref, id`)).rows
const all = async () => [...(await rowsOf('menu')), ...(await rowsOf('label'))]
const countedOf = async (person: string) => (await all()).filter((row) => row.user_id === person && row.counted).length

test('criterion 6: a scan is given back once, on a menu and on a label, and only that one', async () => {
  for (const kind of ['menu', 'label'] as const) {
    const [other, mine] = [await scan(OWNER, kind), await scan(OWNER, kind)]
    assert.equal(await giveBack(OWNER, mine), 'returned', kind)
    const rows = await rowsOf(kind)
    assert.deepEqual(rows.map((row) => [row.client_ref, row.counted, row.returned_at !== null]), [[other, true, false], [mine, false, true]], kind)
    assert.equal(await giveBack(OWNER, mine), 'already', kind)
    assert.deepEqual(await rowsOf(kind), rows, `${kind}: the second call changes nothing`)
  }
})

test("criterion 6: another account's scan answers as one that doesn't exist, and nothing changes", async () => {
  const [counted, released] = [await scan(STRANGER), await scan(STRANGER, 'label', { counted: false })]
  const before = await all()
  for (const theirs of [counted, released, id(999_999), null]) assert.equal(await giveBack(OWNER, theirs), 'none')
  assert.deepEqual(await all(), before)
  assert.equal(await giveBack(STRANGER, counted), 'returned', 'its own account can')
})

test('criterion 6: a Pro scan, and one from a build that sent no id, stay as they are', async () => {
  const pro = await scan(OWNER, 'menu', { free: false })
  await scan(OWNER, 'label', { ref: null })
  const before = await all()
  assert.deepEqual([await giveBack(OWNER, pro), await giveBack(OWNER, null)], ['none', 'none'])
  assert.deepEqual(await all(), before)
})

test('criterion 6: signed out it is refused, and so is anything but a signed-in person', async () => {
  const mine = await scan(OWNER)
  for (const role of ['anon', 'service_role']) {
    await assert.rejects(ask(role, null, 'select public.return_scan($1)', [mine]), { code: '42501', message: 'permission denied for function return_scan' }, role)
  }
  await assert.rejects(ask('authenticated', null, 'select public.return_scan($1)', [mine]), { code: '42501', message: 'Sign in required.' })
  assert.equal(await countedOf(OWNER), 1)
})

test('a scan the server released answers already, and uses up no give-back', async () => {
  for (let n = 0; n < FREE_AI_SCANS + 1; n++) assert.equal(await giveBack(OWNER, await scan(OWNER, 'menu', { counted: false })), 'already')
  assert.deepEqual((await all()).filter((row) => row.returned_at), [])
  assert.equal(await giveBack(OWNER, await scan(OWNER)), 'returned')
})

test('criterion 7: the cap is the free allowance, across both tables and for good', async () => {
  for (const [person, allowance] of [[GUEST, GUEST_AI_SCANS], [OWNER, FREE_AI_SCANS]] as const) {
    for (let n = 0; n < allowance; n++) assert.equal(await giveBack(person, await scan(person, n % 2 ? 'label' : 'menu')), 'returned', `${allowance}: ${n + 1}`)
    // A year on, nothing has worn off.
    await db.exec(`update public.menu_scan_usage set created_at = created_at - interval '1 year', returned_at = returned_at - interval '1 year' where returned_at is not null`)
    for (const kind of ['menu', 'label'] as const) assert.equal(await giveBack(person, await scan(person, kind)), 'cap')
    assert.equal(await countedOf(person), 2, 'the scans past the cap stay counted')
  }
})

test("one account's give-backs don't use up another's", async () => {
  for (let n = 0; n <= GUEST_AI_SCANS; n++) await giveBack(GUEST, await scan(GUEST))
  assert.equal(await giveBack(OWNER, await scan(OWNER)), 'returned')
})

test('a guest who saves the account goes up to the saved cap, less what they had back', async () => {
  for (let n = 0; n < GUEST_AI_SCANS; n++) assert.equal(await giveBack(GUEST, await scan(GUEST)), 'returned')
  const refused = await scan(GUEST)
  assert.equal(await giveBack(GUEST, refused), 'cap')
  await db.exec(`update auth.users set is_anonymous = false where id = '${GUEST}'`)
  // The scan refused at the guest's cap can be given back now.
  assert.equal(await giveBack(GUEST, refused), 'returned')
  for (let n = GUEST_AI_SCANS + 1; n < FREE_AI_SCANS; n++) assert.equal(await giveBack(GUEST, await scan(GUEST)), 'returned')
  assert.equal(await giveBack(GUEST, await scan(GUEST)), 'cap')
})

test('several rows with one id: one is given back, however often and in whichever table', async () => {
  for (const [first, second] of [['menu', 'menu'], ['menu', 'label'], ['label', 'menu']] as const) {
    const ref = await scan(OWNER, first)
    await scan(OWNER, second, { ref })
    const before = await countedOf(OWNER)
    assert.deepEqual([await giveBack(OWNER, ref), await giveBack(OWNER, ref)], ['returned', 'already'], `${first}, ${second}`)
    assert.equal(await countedOf(OWNER), before - 1)
  }
  // One released by the server doesn't hide the one that counts.
  const ref = await scan(OWNER)
  await scan(OWNER, 'menu', { ref, counted: false })
  assert.equal(await giveBack(OWNER, ref), 'returned')
})

test('people still change no usage row themselves', async () => {
  await scan(OWNER)
  const before = await all()
  for (const kind of ['menu', 'label']) {
    await ask('authenticated', OWNER, `update public.${kind}_scan_usage set counted = false, returned_at = null, client_ref = null`)
    await ask('authenticated', OWNER, `delete from public.${kind}_scan_usage`)
    await assert.rejects(ask('authenticated', OWNER, `insert into public.${kind}_scan_usage (user_id) values ($1)`, [OWNER]), { code: '42501' })
  }
  assert.deepEqual(await all(), before)
})

test('the migration adds the columns and the function and changes nothing else, can run twice, and its undo takes it back', async (t) => {
  const copy = await database({ without: MIGRATION })
  t.after(() => copy.close())
  const rules = async () => new Map((await copy.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows.map(({ kind, name, is }) => [`${kind} ${name}`, is]))
  const check = async () => {
    const lines = migration().split('\n')
    const from = lines.findIndex((line) => line.startsWith('--   select (select'))
    const to = lines.findIndex((line, n) => n >= from && line.endsWith(';'))
    return (await copy.query(lines.slice(from, to + 1).map((line) => line.slice(5)).join('\n'))).rows[0]
  }
  const before = await rules()
  assert.deepEqual(await check(), { columns: 0, signed_in_only: null })

  await copy.exec(migration())
  const after = await rules()
  assert.deepEqual(await check(), { columns: 4, signed_in_only: true })
  assert.deepEqual([...before].filter(([rule, is]) => after.get(rule) !== is), [], 'what was there is as it was')
  assert.deepEqual([...after.keys()].filter((rule) => !before.has(rule)).sort(), [
    'column label_scan_usage.client_ref', 'column label_scan_usage.returned_at',
    'column menu_scan_usage.client_ref', 'column menu_scan_usage.returned_at',
    'function return_scan(uuid)',
  ])
  await copy.exec(migration())
  assert.deepEqual(await rules(), after, 'run twice')

  await copy.exec(undoOf(MIGRATION))
  // Postgres keeps a nameless trace of a dropped column.
  const live = (list: typeof before) => [...list].filter(([rule]) => !rule.includes('pg.dropped'))
  assert.deepEqual(live(await rules()), live(before), 'undone')
})
