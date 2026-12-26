import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'
import { DIR, FRIEND, id, OWNER, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'

/**
 * Issue #608: every entry of wines.photo_urls is an address in our own
 * wine-photos bucket.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and every
 * migration, asked as the app asks: the `authenticated` role with the person's
 * id in the token. The auth and storage schemas are stand-ins.
 */

const MIGRATION = '20261230_wine_photo_urls_own_storage.sql'
const CONSTRAINT = 'wines_photo_urls_own_storage'
const BEFORE = readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort().filter((name) => name < MIGRATION).at(-1)
const migration = () => readFileSync(`${DIR}/${MIGRATION}`, 'utf8')

const HOST = 'https://wqkllahjpusemdpznxfb.supabase.co'
const BUCKET = `${HOST}/storage/v1/object/public/wine-photos`
const STORED = id(101)
const NEW = id(102)
const FILE = '3f6c2a1e-8b4d-4c1a-9e2f-7a5b6c8d9e01'
const PATH = `${OWNER}/${STORED}/${FILE}`
const GOOD = `${BUCKET}/${PATH}.jpg`
const GOOD_2 = `${BUCKET}/${OWNER}/${STORED}/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d.jpg`

type Photos = (string | null)[]

const ACCEPTED: [string, Photos][] = [
  ['no photos', []],
  ['one photo', [GOOD]],
  ['several photos', [GOOD, GOOD_2, GOOD]],
  ['ids in capitals', [`${BUCKET}/${PATH.toUpperCase()}.jpg`]],
  ["a photo in another account's folder", [`${BUCKET}/${FRIEND}/${NEW}/${FILE}.jpg`]],
  ["another account's photo beside the owner's", [GOOD, `${BUCKET}/${FRIEND}/${NEW}/${FILE}.jpg`]],
]

const REFUSED: [string, string | null][] = [
  ['another host', `https://example.com/storage/v1/object/public/wine-photos/${PATH}.jpg`],
  ['another project', `https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/wine-photos/${PATH}.jpg`],
  ['our host at the start of a longer one', `${HOST}.example.com/storage/v1/object/public/wine-photos/${PATH}.jpg`],
  ['our host with a dot changed', GOOD.replace('.supabase', 'Xsupabase')],
  ['our address inside another', `https://example.com/${GOOD}`],
  ['http', GOOD.replace('https:', 'http:')],
  ['no scheme', GOOD.replace('https:', '')],
  ['another bucket', GOOD.replace('/wine-photos/', '/avatars/')],
  ['a signed address', GOOD.replace('/public/', '/sign/')],
  ['a data address', 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='],
  ['an empty string', ''],
  ['a null entry', null],
  ['a query', `${GOOD}?v=1`],
  ['an empty query', `${GOOD}?`],
  ['a fragment', `${GOOD}#a`],
  ['.. in the path', `${BUCKET}/${OWNER}/../${PATH}.jpg`],
  ['.. as a folder', `${BUCKET}/${OWNER}/../${FILE}.jpg`],
  ['an extra segment before the file', `${BUCKET}/${OWNER}/${PATH}.jpg`],
  ['an extra segment after the file', `${GOOD}/a`],
  ['a missing folder', `${BUCKET}/${OWNER}/${FILE}.jpg`],
  ['a folder that is not an id', `${BUCKET}/${OWNER}/photos/${FILE}.jpg`],
  ['a file name that is not an id', `${BUCKET}/${OWNER}/${STORED}/photo.jpg`],
  ['a file name one character short', `${BUCKET}/${PATH.slice(0, -1)}.jpg`],
  ['a png', `${BUCKET}/${PATH}.png`],
  ['an svg', `${BUCKET}/${PATH}.svg`],
  ['no file type', `${BUCKET}/${PATH}`],
  ['a second file type', `${GOOD}.svg`],
  ['a leading space', ` ${GOOD}`],
  ['a trailing space', `${GOOD} `],
  ['a leading newline', `\n${GOOD}`],
  ['a trailing newline', `${GOOD}\n`],
  ['two addresses on two lines', `${GOOD}\n${GOOD_2}`],
]

const COLUMNS = 'id, user_id, name, type, rating, status, added_at, photo_urls'
const INSERT = `insert into public.wines (${COLUMNS}) select ${COLUMNS} from jsonb_populate_recordset(null::public.wines, $1)`
/** What the data API makes of the app's upsert: every column sent is set. */
const UPSERT = `${INSERT} on conflict (id) do update set ${COLUMNS.split(', ').map((column) => `${column} = excluded.${column}`).join(', ')}`
const UPDATE = `update public.wines w set photo_urls = sent.photo_urls from jsonb_populate_recordset(null::public.wines, $1) sent where w.id = sent.id`

const wine = (wineId: string, photos: Photos, name = 'Barolo') =>
  ({ id: wineId, user_id: OWNER, name, type: 'Red', rating: 8, status: 'tried', added_at: 1, photo_urls: photos })
type Wine = ReturnType<typeof wine>

/** Each way the app writes a wine's photos. */
const WRITES: [string, string, string][] = [
  ['insert', INSERT, NEW],
  ['update', UPDATE, STORED],
  ['upsert of a new wine', UPSERT, NEW],
  ['upsert of a stored wine', UPSERT, STORED],
]

async function database(upTo?: string): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of schemaFiles(upTo)) {
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  await db.query('insert into auth.users (id, email) values ($1, $2)', [OWNER, 'person1@example.com'])
  await db.query(INSERT, [JSON.stringify([wine(STORED, [GOOD])])])
  return db
}

const everyWine = async (db: PGlite) => (await db.query<Record<string, unknown>>('select xmin::text, w.* from public.wines w order by id')).rows
const rules = async (db: PGlite) => (await db.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows

/** One request as the owner's app. Kept, as a real save is, unless `undone`. */
async function save(db: PGlite, sql: string, wines: Wine[], undone = false): Promise<Photos | undefined> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: OWNER, role: 'authenticated' })])
    await tx.exec('set local role authenticated')
    await tx.query(sql, [JSON.stringify(wines)])
    const { rows } = await tx.query<{ photo_urls: Photos }>('select photo_urls from public.wines where id = $1', [wines[0].id])
    if (undone) await tx.rollback()
    return rows[0]?.photo_urls
  })
}

const refusal = { code: '23514', constraint: CONSTRAINT }

// With whatever came later, so a new migration can't quietly drop the rule.
const latest = await database()
test.after(() => latest.close())

for (const [how, sql, wineId] of WRITES) {
  test(`${how}: our own addresses are saved, whichever account's folder they are in`, async () => {
    for (const [what, photos] of ACCEPTED) assert.deepEqual(await save(latest, sql, [wine(wineId, photos)], true), photos, what)
  })

  test(`${how}: anything else is refused, alone or anywhere in a list, and stored wines stay as they were`, async () => {
    const stored = await everyWine(latest)
    for (const [what, url] of REFUSED) {
      for (const photos of [[url], [url, GOOD], [GOOD, url, GOOD_2], [GOOD, url]]) {
        await assert.rejects(save(latest, sql, [wine(wineId, photos, 'Changed')]), refusal, `${what}, ${photos.length} in the list`)
      }
    }
    assert.deepEqual(await everyWine(latest), stored)
  })
}

test('one refused wine in a batch saves none of it', async () => {
  const stored = await everyWine(latest)
  await assert.rejects(save(latest, UPSERT, [wine(STORED, [GOOD_2], 'Changed'), wine(NEW, [null])]), refusal)
  assert.deepEqual(await everyWine(latest), stored)
})

test('the constraint is validated, and only signed-in users and the server may run its function', async () => {
  const { rows } = await latest.query(
    `select convalidated, provolatile, prosecdef,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('service_role', p.oid, 'execute') as server,
       has_function_privilege('anon', p.oid, 'execute') as signed_out
     from pg_constraint c, pg_proc p
     where conname = $1 and conrelid = 'public.wines'::regclass and p.oid = to_regprocedure('private.wine_photo_urls_in_own_storage(text[])')`,
    [CONSTRAINT],
  )
  assert.deepEqual(rows, [{ convalidated: true, provolatile: 'i', prosecdef: false, signed_in: true, server: true, signed_out: false }])
})

test('the app saves a new photo at an address the rule accepts', async (t) => {
  const sent: Record<string, unknown>[] = []
  const uploads: string[] = []
  const realFetch = globalThis.fetch
  // Signed in as the owner: the app sends nothing to an account's data otherwise.
  const expires_at = Math.floor(Date.now() / 1000) + 3600
  const access_token = ['{"alg":"HS256"}', JSON.stringify({ exp: expires_at, sub: OWNER }), 'sig'].map((part) => Buffer.from(part).toString('base64url')).join('.')
  const session = JSON.stringify({ access_token, refresh_token: 'a-token', token_type: 'bearer', expires_in: 3600, expires_at, user: { id: OWNER, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } })
  const store = new Map([['sb-wqkllahjpusemdpznxfb-auth-token', session]])
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const page = { localStorage, document, BroadcastChannel: undefined, window: Object.assign(new EventTarget(), { localStorage, document, location: new URL('http://localhost/') }) }
  const real = Object.getOwnPropertyDescriptors(globalThis) as Record<string, PropertyDescriptor | undefined>
  for (const [name, value] of Object.entries(page)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  // No request leaves this machine: photo storage and the wine table answer here.
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.startsWith('/storage/v1/object/wine-photos/')) {
      uploads.push(url.pathname.slice('/storage/v1/object/wine-photos/'.length))
      return Response.json({ Id: FILE, Key: 'wine-photos' })
    }
    if (url.pathname === '/rest/v1/wines' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      sent.push(body)
      return Response.json([body])
    }
    return Response.json([])
  }
  const vite = await createServer({ configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', define: {
    __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(HOST), 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"',
  } })
  t.after(async () => {
    globalThis.fetch = realFetch
    for (const name of Object.keys(page)) {
      if (real[name]) Object.defineProperty(globalThis, name, real[name])
      else Reflect.deleteProperty(globalThis, name)
    }
    await vite.close()
  })
  const { upsertWine } = (await vite.ssrLoadModule('/src/lib/wineDb.ts')) as typeof import('../src/lib/wineDb.ts')
  const { normalizeWine } = (await vite.ssrLoadModule('/src/lib/ranking.ts')) as typeof import('../src/lib/ranking.ts')
  await upsertWine(OWNER, normalizeWine({ id: NEW, name: 'Barolo', status: 'tried', photos: [GOOD, 'data:image/jpeg;base64,/9j/4A=='] }))

  assert.equal(uploads.length, 1)
  assert.equal(sent.length, 1)
  const photos = sent[0].photo_urls as Photos
  assert.deepEqual(photos, [GOOD, `${BUCKET}/${uploads[0]}`])
  assert.deepEqual(await save(latest, UPSERT, [wine(NEW, photos)], true), photos)
})

test('the migration changes no wine and no other rule, can run twice, and its written undo brings back what was there', async (t) => {
  const db = await database(BEFORE)
  t.after(() => db.close())
  const [winesBefore, rulesBefore] = [await everyWine(db), await rules(db)]
  const other = wine(STORED, ['https://example.com/a.jpg'])
  assert.deepEqual(await save(db, UPDATE, [other], true), other.photo_urls)

  await db.exec(migration())
  await db.exec(migration())
  assert.deepEqual(await everyWine(db), winesBefore)
  const had = new Set(rulesBefore.map((rule) => JSON.stringify(rule)))
  const rulesAfter = await rules(db)
  assert.deepEqual(rulesAfter.filter((rule) => !had.has(JSON.stringify(rule))).map(({ kind, name }) => `${kind} ${name}`), [
    `constraint wines ${CONSTRAINT}`,
    'function private.wine_photo_urls_in_own_storage(text[])',
  ])
  assert.equal(rulesAfter.length, rulesBefore.length + 2)
  await assert.rejects(save(db, UPDATE, [other]), refusal)

  await db.exec(undoOf(MIGRATION))
  assert.deepEqual(await rules(db), rulesBefore)
  assert.deepEqual(await save(db, UPDATE, [other], true), other.photo_urls)

  await db.exec(migration())
  assert.deepEqual(await rules(db), rulesAfter)
  await assert.rejects(save(db, UPDATE, [other]), refusal)
})

test("the header's count finds the rows that don't meet the rule, and with one the migration applies nothing", async (t) => {
  const db = await database(BEFORE)
  t.after(() => db.close())
  const header = migration().split('\n').filter((line) => line.startsWith('--   ')).map((line) => line.slice(5)).join('\n')
  const query = /select count\(\*\) from public\.wines[\s\S]*?\n\);/.exec(header)?.[0]
  assert.ok(query, 'the count query is in the header')
  const count = async () => (await db.query<{ count: number }>(query)).rows[0].count
  assert.equal(await count(), 0)

  // The count and the constraint agree on every case above.
  const rows = [...ACCEPTED.map(([, photos]) => photos), ...REFUSED.map(([, url]) => [GOOD, url])]
  await db.query("update public.profiles set is_pro = true where id = $1", [OWNER])
  await db.query(INSERT, [JSON.stringify(rows.map((photos, n) => wine(id(200 + n), photos)))])
  assert.equal(await count(), REFUSED.length)

  const [winesBefore, rulesBefore] = [await everyWine(db), await rules(db)]
  await assert.rejects(db.exec(migration()), refusal)
  assert.deepEqual(await everyWine(db), winesBefore)
  assert.deepEqual(await rules(db), rulesBefore)
})
