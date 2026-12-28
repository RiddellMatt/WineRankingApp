import { PGlite } from '@electric-sql/pglite'
import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { id, schemaFiles } from './support/friends-database.ts'

/**
 * Issue #395: a badge announced on the phone reaches the account.
 *
 * The app's upload code and supabase-js, answered by a real Postgres (PGlite, in
 * memory) with supabase/schema.sql and every migration, so the guards on tiers,
 * journeys and feed entries are the real ones. `asBefore` is the order and the
 * one-statement save the app used until this issue: criteria 1 to 4 show it failing.
 */

const ME = id(1)
const OTHER = id(2)

const db = await PGlite.create()
for (const { name, sql } of schemaFiles()) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}
// The guard on feed entries runs as the person and calls this, which they may not (found with #395, in
// production too): it refuses every badge entry. Allowed here, so what the app sends can be checked.
await db.exec('grant execute on function private.badge_tier_rank(text) to authenticated')
for (const person of [ME, OTHER]) await db.query('insert into auth.users (id, email) values ($1, $2)', [person, `${person}@example.com`])

/** Who the requests are signed in as. */
let signedIn = ME
/** Every request, as "METHOD table" and, for a write, what about. */
let requests: string[] = []
/** When true, no request arrives. */
let offline = false
/** The next request of this kind does its work, and its answer is lost. */
let loseAnswerTo: string | null = null
/** Requests of this kind wait for the promise first. */
let holdUp: { kind: string; until: Promise<void> } | null = null
/** Requests of this kind do their work at once, and their answer waits for the promise. */
let holdAnswer: { kind: string; until: Promise<void> } | null = null
/** Every request gets this error. */
let failWith: { code: string; message: string } | null = null

type Row = Record<string, unknown>

/** What the data API makes of the app's reads and writes. */
async function dataApi(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await answerTo(input, init)
  const kind = `${init?.method ?? 'GET'} ${new URL(String(input)).pathname.replace('/rest/v1/', '')}`
  if (holdAnswer?.kind === kind) await holdAnswer.until
  return response
}

async function answerTo(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const table = url.pathname.replace('/rest/v1/', '')
  const method = init?.method ?? 'GET'
  const rows = init?.body ? ([JSON.parse(String(init.body))].flat() as Row[]) : []
  const about = rows.map((row) => row.badge_id ?? row.journey_id ?? (row.payload as Row | undefined)?.badge_id ?? (row.payload as Row | undefined)?.journey_id)
  const kind = `${method} ${table}`
  requests.push([kind, ...about].join(' '))
  const person = signedIn
  if (offline) throw new TypeError('Failed to fetch')
  if (failWith) return Response.json({ ...failWith, details: null, hint: null }, { status: 404 })
  if (holdUp?.kind === kind) await holdUp.until
  try {
    const answer = await db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: person, role: 'authenticated' })])
      await tx.exec('set local role authenticated')
      if (method === 'GET') {
        return (await tx.query(`select ${url.searchParams.get('select')} from public.${table} where user_id = $1`, [url.searchParams.get('user_id')!.replace('eq.', '')])).rows
      }
      const columns = Object.keys(rows[0]!)
      const conflict = url.searchParams.get('on_conflict')
      const prefer = new Headers(init?.headers).get('prefer') ?? ''
      const onConflict = !conflict ? '' : `on conflict (${conflict}) do ${prefer.includes('ignore-duplicates') ? 'nothing' : `update set ${columns.map((c) => `${c} = excluded.${c}`).join(', ')}`}`
      await tx.query(
        `insert into public.${table} (${columns.join(', ')}) select ${columns.join(', ')} from json_populate_recordset(null::public.${table}, $1::json) ${onConflict}`,
        [JSON.stringify(rows)],
      )
      return null
    })
    if (loseAnswerTo === kind) {
      loseAnswerTo = null
      throw new TypeError('Failed to fetch')
    }
    return answer ? Response.json(answer) : new Response(null, { status: 201 })
  } catch (error) {
    if (error instanceof TypeError) throw error
    const { code, message } = error as { code: string; message: string }
    return Response.json({ code, message, details: null, hint: null }, { status: 400 })
  }
}

const g = globalThis as Record<string, unknown>
const stored = new Map<string, string>()
g.localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k), key: (n: number) => [...stored.keys()][n] ?? null, get length() { return stored.size } }
g.__supabase = createClient('https://example.test', 'public-key', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: dataApi } })

const vite = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  plugins: [{
    name: 'fake-supabase',
    enforce: 'pre',
    load: (file) => (file.endsWith('/src/lib/supabase.ts') ? 'export const isSupabaseConfigured = true\nexport const getSupabase = () => globalThis.__supabase' : undefined),
  }],
})
const { createProgressUpload } = await vite.ssrLoadModule('/src/lib/progressUpload.ts')
const badgeDb = await vite.ssrLoadModule('/src/lib/badgeDb.ts')
const journeyDb = await vite.ssrLoadModule('/src/lib/journeyDb.ts')
const events = await vite.ssrLoadModule('/src/lib/activityEventsDb.ts')
const { STORAGE_PREFIX } = await vite.ssrLoadModule('/src/brand.ts')

await db.exec('update public.profiles set is_pro = true') // No free limits here.

test.after(async () => {
  await vite.close()
  await db.close()
})
test.beforeEach(async () => {
  await db.exec(`delete from public.activity_events; delete from public.user_badge_tiers; delete from public.user_journey_completions; delete from public.wines;
    update public.profiles set progress_generation = 0;`)
  signedIn = ME
  requests = []
  offline = false
  loseAnswerTo = null
  holdUp = null
  holdAnswer = null
  failWith = null
  stored.clear()
})

let wineCount = 0
const addWines = async (count: number, status: 'tried' | 'wishlist', person = ME) => {
  for (let n = 0; n < count; n++) {
    wineCount++
    await db.query(`insert into public.wines (id, user_id, name, type, rating, status, added_at) values ($1, $2, $3, 'Red', 7, $4, $5)`, [id(1000 + wineCount), person, `Wine ${wineCount}`, status, Date.now()])
  }
}
const tiers = async (person = ME) =>
  (await db.query<{ row: string }>(`select badge_id || ' ' || tier || ' ' || tier_rank as row from public.user_badge_tiers where user_id = $1 order by 1`, [person])).rows.map(({ row }) => row)
const journeys = async () => (await db.query<{ journey_id: string }>('select journey_id from public.user_journey_completions order by 1')).rows.map((row) => row.journey_id)
const feed = async () =>
  (await db.query<{ row: string }>(`select coalesce(payload->>'badge_id', payload->>'journey_id') || coalesce(' ' || (payload->>'tier'), '') as row from public.activity_events order by 1`)).rows.map(({ row }) => row)

const unlock = (badge: string, tier: string, previousTier = 'locked') => ({ id: badge, title: badge, description: '', icon: '', tier, previousTier })
const CURATOR = unlock('curator', 'bronze')
/** Until nothing has been asked for a while: longer than any one answer here takes. */
async function settled() {
  for (let seen = -1; seen !== requests.length; ) {
    seen = requests.length
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
}
function uploadFor(person = ME, ready: () => boolean = () => true) {
  const upload = createProgressUpload(ready)
  upload.open(person)
  return upload
}

/** The upload before this issue: every tier in one statement, then the journeys, then the entries, and any failure ends it. */
async function asBefore(earned: Record<string, string>, journeyIds: string[], unlocks: ReturnType<typeof unlock>[]) {
  const supabase = g.__supabase as ReturnType<typeof createClient>
  const save = async (table: string, rows: Row[], onConflict: string) => {
    const { error } = await supabase.from(table).upsert(rows as never, { onConflict })
    if (error) throw error
  }
  try {
    const ranks = ['locked', 'bronze', 'silver', 'gold', 'platinum', 'diamond']
    await save('user_badge_tiers', Object.entries(earned).map(([badge_id, tier]) => ({ user_id: ME, badge_id, tier, tier_rank: ranks.indexOf(tier), earned_generation: 0 })), 'user_id,badge_id')
    if (journeyIds.length > 0) await save('user_journey_completions', journeyIds.map((journey_id) => ({ user_id: ME, journey_id, earned_generation: 0 })), 'user_id,journey_id')
    await Promise.all([
      ...unlocks.map((u) => events.recordBadgeUnlockEvent(ME, { badge_id: u.id, badge_title: u.title, badge_icon: u.icon, tier: u.tier, previous_tier: u.previousTier })),
      ...journeyIds.map((journey) => events.recordJourneyCompleteEvent(ME, { journey_id: journey, journey_title: '', journey_icon: '' })),
    ])
  } catch {
    // As it was: nobody is told.
  }
}

test('criterion 1: a badge asked for while its wine is on its way is stored once the wine is, and told once', async () => {
  await addWines(2, 'wishlist')
  let sending = true
  const upload = uploadFor(ME, () => !sending)
  upload.add(ME, { curator: 'bronze' }, [], [CURATOR])
  await settled()
  assert.deepEqual(requests, [], 'nothing is sent ahead of the wine, so nothing is refused')

  await addWines(1, 'wishlist')
  sending = false
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual(await tiers(), ['curator bronze 1'])
  assert.deepEqual(await feed(), ['curator bronze'])

  // Asked for again by a later change.
  upload.add(ME, { curator: 'bronze' }, [], [CURATOR])
  await settled()
  assert.deepEqual(await feed(), ['curator bronze'])
})

test('criterion 1, before: the badge is refused, and lost with its entry', async () => {
  await addWines(2, 'wishlist')
  await asBefore({ curator: 'bronze' }, [], [CURATOR])
  await addWines(1, 'wishlist')
  assert.deepEqual([await tiers(), await feed()], [[], []])
})

test('criterion 1: the wine sent before the upload starts, and one whose send ends without a change', async () => {
  let sending = true
  const upload = uploadFor(ME, () => !sending)
  await addWines(3, 'wishlist')
  upload.add(ME, { curator: 'bronze' }, [], [CURATOR])
  await settled()
  sending = false
  upload.sendEnded(ME, false)
  await settled()
  assert.deepEqual(await feed(), ['curator bronze'], 'it was waiting for that send')
})

test('criterion 2: with the wine queued, the first attempt records nothing, and the next after the queue is sent does', async () => {
  await addWines(2, 'wishlist')
  const upload = uploadFor()
  upload.add(ME, { curator: 'bronze' }, [], [CURATOR])
  await settled()
  assert.deepEqual(requests, ['GET user_badge_tiers', 'POST user_badge_tiers curator'], 'its entry is not sent')
  assert.deepEqual([await tiers(), await feed()], [[], []])

  await addWines(1, 'wishlist')
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual([await tiers(), await feed()], [['curator bronze 1'], ['curator bronze']])
})

test('criterion 3: the first completed journey stores its completion, Pathfinder bronze and both entries', async () => {
  await addWines(3, 'tried')
  const upload = uploadFor()
  upload.add(ME, { pathfinder: 'bronze' }, ['tuscany'], [unlock('pathfinder', 'bronze')])
  await settled()
  assert.deepEqual(await journeys(), ['tuscany'])
  assert.deepEqual(await tiers(), ['pathfinder bronze 1'])
  assert.deepEqual(await feed(), ['pathfinder bronze', 'tuscany'])
})

test('criterion 3, before: Pathfinder is refused and takes the journey with it', async () => {
  await addWines(3, 'tried')
  await asBefore({ pathfinder: 'bronze' }, ['tuscany'], [unlock('pathfinder', 'bronze')])
  assert.deepEqual([await journeys(), await tiers(), await feed()], [[], [], []])
})

/** Curator bronze stored, then the wishlist emptied; now First Pour is earned. */
async function belowAStoredTier() {
  await addWines(3, 'wishlist')
  await badgeDb.saveBadgeTier(ME, 'curator', 'bronze')
  await db.exec('delete from public.wines')
  await addWines(1, 'tried')
  requests = []
}

test("criteria 4 and 6: a stored tier the cellar no longer supports doesn't stop a new badge, and isn't sent", async () => {
  await belowAStoredTier()
  const upload = uploadFor()
  upload.add(ME, { curator: 'bronze', first_pour: 'bronze' }, [], [unlock('first_pour', 'bronze')])
  await settled()
  assert.deepEqual(await tiers(), ['curator bronze 1', 'first_pour bronze 1'])
  assert.deepEqual(await feed(), ['first_pour bronze'])
  assert.deepEqual(requests, ['GET user_badge_tiers', 'POST user_badge_tiers first_pour', 'POST activity_events first_pour'])
})

test('criterion 4, before: the new badge is refused with it', async () => {
  await belowAStoredTier()
  await asBefore({ curator: 'bronze', first_pour: 'bronze' }, [], [unlock('first_pour', 'bronze')])
  assert.deepEqual([await tiers(), await feed()], [['curator bronze 1'], []])
})

test("criterion 5: a refused badge stops no other badge, journey or entry, and its own entry isn't sent", async () => {
  await addWines(3, 'tried')
  const upload = uploadFor()
  upload.add(ME, { first_pour: 'bronze', curator: 'bronze', pathfinder: 'bronze' }, ['tuscany'], [unlock('first_pour', 'bronze'), CURATOR, unlock('pathfinder', 'bronze')])
  await settled()
  assert.deepEqual(await tiers(), ['first_pour bronze 1', 'pathfinder bronze 1'])
  assert.deepEqual(await journeys(), ['tuscany'])
  assert.deepEqual(await feed(), ['first_pour bronze', 'pathfinder bronze', 'tuscany'])
  assert.equal(requests.includes('POST activity_events curator'), false)
})

test('criterion 6: with nothing raised, nothing is asked', async () => {
  await addWines(1, 'tried')
  const upload = uploadFor()
  upload.synced(ME, { first_pour: 'bronze' }, { first_pour: 'bronze' })
  upload.add(ME, { first_pour: 'bronze', curator: 'locked' }, [], [])
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual(requests, [])
})

test('criterion 7: a refused badge is tried once for each wine sent or cellar change, and not otherwise', async () => {
  await addWines(2, 'wishlist')
  const upload = uploadFor()
  upload.add(ME, { curator: 'bronze' }, [], [CURATOR])
  await settled()
  const tries = () => requests.filter((request) => request === 'POST user_badge_tiers curator').length
  assert.equal(tries(), 1, 'the first attempt, with no loop')
  upload.sendEnded(ME, false)
  await settled()
  assert.equal(tries(), 1, 'a send that brought nothing is no reason')
  upload.sendEnded(ME, true)
  await settled()
  assert.equal(tries(), 2, 'a wine sent')
  upload.add(ME, { curator: 'bronze' }, [], [])
  await settled()
  assert.equal(tries(), 3, 'a cellar change')

  await addWines(1, 'wishlist')
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual([await tiers(), await feed()], [['curator bronze 1'], ['curator bronze']])
  requests = []
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual(requests, [], 'success removes it')
})

test('criterion 7: what is earned while an upload runs goes up after it', async () => {
  await addWines(3, 'wishlist')
  await addWines(1, 'tried')
  const gate = Promise.withResolvers<void>()
  holdUp = { kind: 'POST activity_events', until: gate.promise }
  const upload = uploadFor()
  upload.add(ME, { curator: 'bronze' }, [], [CURATOR])
  await settled()
  upload.add(ME, { curator: 'bronze', first_pour: 'bronze' }, [], [unlock('first_pour', 'bronze')])
  await settled()
  gate.resolve()
  await settled()
  assert.deepEqual(await feed(), ['curator bronze', 'first_pour bronze'])
})

test('criterion 7: earned offline, then sent; and an answer lost on the way adds no second entry', async () => {
  await addWines(3, 'tried')
  const upload = uploadFor()
  offline = true
  upload.add(ME, { pathfinder: 'bronze' }, ['tuscany'], [unlock('pathfinder', 'bronze')])
  await settled()
  assert.equal(requests.length, 1, 'without a connection the rest is not tried')
  offline = false
  for (const kind of ['POST user_journey_completions', 'POST user_badge_tiers', 'POST activity_events']) {
    loseAnswerTo = kind
    upload.sendEnded(ME, true)
    await settled()
    assert.equal(loseAnswerTo, null, `${kind} was sent`)
  }
  // Another journey, with the first already stored.
  upload.add(ME, { pathfinder: 'bronze' }, ['tuscany', 'rioja'], [])
  await settled()
  assert.deepEqual([await journeys(), await tiers()], [['rioja', 'tuscany'], ['pathfinder bronze 1']])
  assert.deepEqual(await feed(), ['pathfinder bronze', 'rioja', 'tuscany'])
})

test('criterion 8: what waits is dropped on sign-out and on an account switch', async () => {
  for (const next of [null, OTHER]) {
    const upload = uploadFor()
    upload.add(ME, { curator: 'bronze' }, ['tuscany'], [CURATOR])
    upload.open(next)
    upload.add(ME, { curator: 'bronze' }, ['tuscany'], [CURATOR])
    upload.sendEnded(ME, true)
    if (next) upload.sendEnded(next, true)
    await settled()
    upload.open(ME)
    upload.sendEnded(ME, true)
    await settled()
    assert.deepEqual(requests, [], `${next}`)
  }
})

test('criterion 8: an account switch in the middle of an upload ends it', async () => {
  await addWines(3, 'wishlist', ME)
  await addWines(3, 'wishlist', OTHER)
  const gate = Promise.withResolvers<void>()
  holdUp = { kind: 'GET user_badge_tiers', until: gate.promise }
  const upload = uploadFor()
  upload.add(ME, { curator: 'bronze' }, [], [CURATOR])
  await settled()
  upload.open(OTHER)
  signedIn = OTHER
  gate.resolve()
  await settled()
  assert.deepEqual(requests, ['GET user_badge_tiers'])
  assert.deepEqual([await tiers(ME), await tiers(OTHER)], [[], []])
})

test("a progress reset drops what was earned before it, so it isn't sent as earned since", async () => {
  await addWines(2, 'wishlist')
  const upload = uploadFor()
  upload.add(ME, { curator: 'bronze' }, [], [CURATOR])
  await settled()
  await addWines(1, 'wishlist')
  stored.set(`${STORAGE_PREFIX}.progress-generation.v1`, JSON.stringify({ [ME]: 1 }))
  requests = []
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual(requests, [])
})

test('criterion 9: the progress sync resolves when one tier is refused, stores the rest, and the refused one waits', async () => {
  await addWines(2, 'wishlist')
  await addWines(1, 'tried')
  const upload = uploadFor()
  const synced = await badgeDb.syncEarnedBadgeTiersWithCellar(ME, { curator: 'bronze', first_pour: 'bronze' }, (held: object, earned: object) => upload.synced(ME, held, earned))
  assert.deepEqual([synced.curator, synced.first_pour], ['bronze', 'bronze'], 'both stay earned on this phone')
  assert.deepEqual(await tiers(), ['first_pour bronze 1'])
  await addWines(1, 'wishlist')
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual(await tiers(), ['curator bronze 1', 'first_pour bronze 1'])
})

test('criterion 10: platinum is sent as gold with rank 4', async () => {
  await addWines(50, 'tried')
  const upload = uploadFor()
  upload.add(ME, { first_pour: 'platinum' }, [], [unlock('first_pour', 'platinum', 'gold')])
  await settled()
  assert.deepEqual(await tiers(), ['first_pour gold 4'])
  assert.deepEqual(await feed(), ['first_pour platinum'])
})

/** The sync at launch, reporting to the upload as App.tsx has it do. */
const launchSync = (upload: ReturnType<typeof uploadFor>, live: Record<string, string>) =>
  badgeDb.syncEarnedBadgeTiersWithCellar(ME, live, (held: object, earned: object) => upload.synced(ME, held, earned))
const curatorTries = () => requests.filter((request) => request === 'POST user_badge_tiers curator').length

test('#799, criterion 1: a tier the launch sync was refused is stored when its wine lands before the sync reports it', async () => {
  await addWines(2, 'wishlist')
  let sending = true
  const upload = uploadFor(ME, () => !sending)
  const gate = Promise.withResolvers<void>()
  holdAnswer = { kind: 'POST user_badge_tiers', until: gate.promise }
  const sync = launchSync(upload, { curator: 'bronze' })
  await settled()
  assert.equal(curatorTries(), 1, 'refused, and not reported yet')

  await addWines(1, 'wishlist')
  sending = false
  upload.sendEnded(ME, true)
  await settled()
  assert.equal(curatorTries(), 1, 'nothing is known to wait')
  assert.deepEqual(await tiers(), [])

  gate.resolve()
  await sync
  await settled()
  assert.deepEqual(await tiers(), ['curator bronze 1'])
  assert.equal(curatorTries(), 2)
})

test('#799: a launch sync that began before a progress reset reports nothing after it', async () => {
  await addWines(2, 'wishlist')
  const upload = uploadFor()
  const gate = Promise.withResolvers<void>()
  holdAnswer = { kind: 'POST user_badge_tiers', until: gate.promise }
  const sync = launchSync(upload, { curator: 'bronze' })
  await settled()
  assert.equal(curatorTries(), 1, 'refused, and not reported yet')

  stored.set(`${STORAGE_PREFIX}.progress-generation.v1`, JSON.stringify({ [ME]: 1 }))
  requests = []
  gate.resolve()
  await sync
  await settled()
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual(requests, [], 'neither sent at once nor kept for later')
})

test('#799, criterion 2: the sync reports while the wine is on its way, and the tier is stored once the queue ends', async () => {
  await addWines(2, 'wishlist')
  let sending = true
  const upload = uploadFor(ME, () => !sending)
  await launchSync(upload, { curator: 'bronze' })
  await settled()
  assert.equal(curatorTries(), 1, 'only the sync itself, while the wine is on its way')
  await addWines(1, 'wishlist')
  sending = false
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual(await tiers(), ['curator bronze 1'])
  assert.equal(curatorTries(), 2)
})

test('#799, criterion 3: a tier the server keeps refusing gets one try after the launch sync, then none while idle', async () => {
  await addWines(2, 'wishlist')
  const upload = uploadFor()
  await launchSync(upload, { curator: 'bronze' })
  await settled()
  await new Promise((resolve) => setTimeout(resolve, 500))
  const sentOnce = ['GET user_badge_tiers', 'POST user_badge_tiers curator']
  assert.deepEqual(requests, [...sentOnce, ...sentOnce], 'the sync, then one try')
  assert.deepEqual(await tiers(), [])
})

test('#799, criterion 4: with nothing refused at launch, nothing more is asked', async () => {
  await addWines(1, 'tried')
  const upload = uploadFor()
  await launchSync(upload, { first_pour: 'bronze' })
  await settled()
  assert.deepEqual(requests, ['GET user_badge_tiers', 'POST user_badge_tiers first_pour'])
  requests = []
  await launchSync(upload, { first_pour: 'bronze' })
  await settled()
  assert.deepEqual(requests, ['GET user_badge_tiers'], 'already stored')
})

test('#799, criterion 5: a tier refused at launch is not sent while away, nor after a sign-out, an account switch or a reset', async () => {
  await addWines(2, 'wishlist')
  const endings: [string, (upload: ReturnType<typeof uploadFor>) => void][] = [
    ['away', () => {}],
    ['signed out', (upload) => upload.open(null)],
    ['another account', (upload) => upload.open(OTHER)],
    ['reset', () => stored.set(`${STORAGE_PREFIX}.progress-generation.v1`, JSON.stringify({ [ME]: 1 }))],
  ]
  for (const [ending, end] of endings) {
    const upload = uploadFor(ME, () => ending !== 'away')
    await launchSync(upload, { curator: 'bronze' })
    requests = []
    end(upload)
    await settled()
    assert.deepEqual(requests, [], ending)
  }
})

/** Row security turns away every write to the table, in Postgres's own words, which name it. */
async function refusingWrites(table: string, during: () => Promise<void>) {
  await db.exec(`create policy refuse_all on public.${table} as restrictive for insert to authenticated with check (false)`)
  try {
    await during()
  } finally {
    await db.exec(`drop policy refuse_all on public.${table}`)
  }
}

test('#799, criterion 6: a refused journey is not taken for saved: it waits, and the badge still goes up', async () => {
  await addWines(3, 'tried')
  const upload = uploadFor()
  await refusingWrites('user_journey_completions', async () => {
    await assert.rejects(journeyDb.markJourneysComplete(ME, ['tuscany']), { code: '42501', message: /user_journey_completions/ })
    requests = []
    upload.add(ME, { first_pour: 'bronze' }, ['tuscany'], [unlock('first_pour', 'bronze')])
    await settled()
    assert.equal(requests.includes('POST activity_events tuscany'), false, 'its entry is not sent')
    assert.deepEqual([await journeys(), await tiers(), await feed()], [[], ['first_pour bronze 1'], ['first_pour bronze']])
  })
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual([await journeys(), await feed()], [['tuscany'], ['first_pour bronze', 'tuscany']])
})

test('#799, criterion 6: refused feed entries are not taken for saved: they wait, and each is tried', async () => {
  await addWines(3, 'tried')
  const upload = uploadFor()
  await refusingWrites('activity_events', async () => {
    upload.add(ME, { first_pour: 'bronze' }, ['tuscany'], [unlock('first_pour', 'bronze')])
    await settled()
    assert.deepEqual(requests.filter((request) => request.startsWith('POST activity_events')), ['POST activity_events first_pour', 'POST activity_events tuscany'])
    assert.deepEqual([await journeys(), await tiers(), await feed()], [['tuscany'], ['first_pour bronze 1'], []])
  })
  upload.sendEnded(ME, true)
  await settled()
  assert.deepEqual(await feed(), ['first_pour bronze', 'tuscany'])
})

test('#799, criterion 7: a table that is not there is ignored quietly, for reads and writes', async () => {
  for (const error of [
    { code: '42P01', message: 'relation does not exist' },
    { code: 'PGRST205', message: 'Could not find the table in the schema cache' },
  ]) {
    failWith = error
    assert.deepEqual(await journeyDb.fetchCompletedJourneys(ME), new Set())
    assert.deepEqual(await journeyDb.fetchCompletedJourneysForUsers([ME]), new Map([[ME, new Set()]]))
    await journeyDb.markJourneyComplete(ME, 'tuscany')
    await journeyDb.markJourneysComplete(ME, ['tuscany'])
    await events.recordBadgeUnlockEvent(ME, {})
    await events.recordJourneyCompleteEvent(ME, {})
    assert.deepEqual(await events.fetchFriendMilestoneEvents([ME]), [])
  }
})
