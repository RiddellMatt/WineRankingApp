import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { createServer } from 'vite'
import type { Wine } from '../src/types.ts'
import { id, schemaFiles } from './support/friends-database.ts'
import { missingPrograms, startApi, token } from './support/postgrest.ts'

/**
 * Issue #947: photos of wines that came from another account are copied into the
 * account that has them, in the background, and nothing is lost when that fails.
 *
 * The app's real code and the real supabase-js, against an in-memory server that
 * keeps photos and wines. The last test sends the same requests to a real
 * PostgREST and Postgres.
 */

const URL_ = 'https://wqkllahjpusemdpznxfb.supabase.co'
const PUBLIC = `${URL_}/storage/v1/object/public/wine-photos`
const GUEST = id(1)
const ME = id(2)
const OTHER = id(3)
const path = (owner: string, wine: number, photo: number) => `${owner}/${id(wine)}/${id(photo)}.jpg`
const at = (file: string) => `${PUBLIC}/${file}`

const g = globalThis as Record<string, unknown>
const kept = new Map<string, string>()
let room = Infinity
g.localStorage = {
  get length() { return kept.size },
  key: (n: number) => [...kept.keys()][n] ?? null,
  getItem: (key: string) => kept.get(key) ?? null,
  removeItem: (key: string) => void kept.delete(key),
  setItem: (key: string, value: string) => {
    const others = [...kept].reduce((sum, [k, v]) => sum + (k === key ? 0 : k.length + v.length), 0)
    if (others + key.length + value.length > room) throw new Error('QuotaExceededError')
    kept.set(key, value)
  },
}

const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
  plugins: [{
    name: 'fakes', enforce: 'pre',
    resolveId: (source) => (source === './supabase' ? '\0supabase' : undefined),
    load: (source) => (source === '\0supabase' ? 'export const getSupabase = () => globalThis.__supabase; export const cancelledBy = (_s, _p, send) => send()' : undefined),
  }],
})
const { createPhotoMover, withPhotoMoved } = (await vite.ssrLoadModule('/src/lib/movedPhotos.ts')) as typeof import('../src/lib/movedPhotos.ts')
const { movedPhotosApi } = (await vite.ssrLoadModule('/src/lib/movedPhotosApi.ts')) as typeof import('../src/lib/movedPhotosApi.ts')
const { persistWinePhotos } = (await vite.ssrLoadModule('/src/lib/winePhotos.ts')) as typeof import('../src/lib/winePhotos.ts')
const tickets = (await vite.ssrLoadModule('/src/lib/guestTickets.ts')) as typeof import('../src/lib/guestTickets.ts')
const carry = (await vite.ssrLoadModule('/src/lib/guestCarryOver.ts')) as typeof import('../src/lib/guestCarryOver.ts')

/** What the server has, and what it was asked, in order. */
let photos: Map<string, string>
let rows: Map<string, { user_id: string; photo_urls: string[] }>
let asked: string[]
/** Answers instead of the server, when it returns something. */
let instead: (what: string) => Response | Promise<Response> | undefined
/** Runs just before the server answers. */
let first: (what: string) => void
let atOnce = 0
let mostAtOnce = 0
let tables: Record<string, (args: Record<string, string>) => unknown>

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const GONE = () => json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400)
const list = (value: string) => [...value.matchAll(/"([^"]*)"/g)].map((match) => match[1]!)

async function serve(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const method = init?.method ?? 'GET'
  const [, area, , ...rest] = url.pathname.split('/')
  const file = rest.slice(rest[1] === 'public' ? 3 : 2).join('/')
  const what = `${method} ${area === 'storage' ? `photo ${file}` : rest.join('/')}`
  asked.push(what)
  mostAtOnce = Math.max(mostAtOnce, ++atOnce)
  try {
    await new Promise((resolve) => setImmediate(resolve))
    first(what)
    const other = await instead(what)
    if (other) return other
    if (area === 'storage') {
      if (rest[1] === 'public') return photos.has(file) ? new Response(photos.get(file), { headers: { 'content-type': 'image/jpeg' } }) : GONE()
      if (rest[1] === 'list') {
        const { prefix } = JSON.parse(String(init!.body)) as { prefix: string }
        return json([...photos.keys()].filter((name) => name.startsWith(`${prefix}/`)).map((name) => ({ id: name, name: name.slice(prefix.length + 1) })))
      }
      if (method === 'DELETE') {
        const { prefixes } = JSON.parse(String(init!.body)) as { prefixes: string[] }
        return json(prefixes.filter((name) => photos.delete(name)).map((name) => ({ name })))
      }
      if (photos.has(file)) return json({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }, 400)
      const sent = init!.body
      const blob = sent instanceof FormData ? [...sent.values()].find((value) => value instanceof Blob) as Blob : (sent as Blob)
      photos.set(file, await blob.text())
      return json({ Id: '1', Key: `wine-photos/${file}` })
    }
    if (rest[0] === 'rpc') {
      const answer = tables[rest[1]!]
      return answer ? json(answer(JSON.parse(String(init!.body)) as Record<string, string>)) : json({ code: 'PGRST202', message: 'no such function' }, 404)
    }
    const is = (column: string) => url.searchParams.get(column)?.replace(/^eq\./, '')
    const row = rows.get(is('id')!)
    const found = row && row.user_id === is('user_id') && (!url.searchParams.has('photo_urls') || JSON.stringify(list(is('photo_urls')!)) === JSON.stringify(row.photo_urls))
    if (method === 'PATCH' && found) Object.assign(row, JSON.parse(String(init!.body)))
    return json(found ? [{ id: is('id'), photo_urls: row.photo_urls }] : [])
  } finally {
    atOnce--
  }
}

const realFetch = globalThis.fetch
const realWarn = console.warn
console.warn = () => {}
test.after(async () => {
  Object.assign(globalThis, { fetch: realFetch })
  console.warn = realWarn
  await vite.close()
})

let cellar: Wine[]
let held: Wine[]
let busy: Set<string>
let open: boolean
let clock: number
let waits: number
let move: Parameters<ReturnType<typeof createPhotoMover>['tend']>[0]
const wine = (n: number, urls: string[]) => ({ id: id(n), name: `Wine ${n}`, photos: urls }) as unknown as Wine
const change = (wines: Wine[], wineId: string, from: string, to: string) => wines.map((w) => (w.id === wineId ? { ...w, photos: withPhotoMoved(w.photos!, from, to) } : w))
/** A cellar as the account and the phone both have it. */
function has(...wines: Wine[]) {
  cellar = wines
  for (const w of wines) rows.set(w.id, { user_id: ME, photo_urls: [...w.photos!] })
}
const mover = () => createPhotoMover(movedPhotosApi, async () => void (waits++, clock += 1000), () => clock)

beforeEach(() => {
  kept.clear()
  room = Infinity
  photos = new Map()
  rows = new Map()
  asked = []
  instead = () => undefined
  first = () => {}
  mostAtOnce = 0
  tables = {}
  held = []
  busy = new Set()
  open = true
  clock = 0
  waits = 0
  g.__supabase = createClient(URL_, 'anon', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: serve as typeof fetch } })
  globalThis.fetch = serve as typeof fetch
  move = {
    userId: ME,
    isOpen: () => open,
    wines: () => cellar,
    held: () => held,
    sending: () => false,
    busy: (wineId) => busy.has(wineId),
    onMoved: (...what) => void (cellar = change(cellar, ...what)),
    onHeldMoved: (...what) => void (held = change(held, ...what)),
  }
  for (const [w, p] of [[11, 21], [11, 22], [12, 23]]) photos.set(path(GUEST, w!, p!), `photo ${p}`)
})
/** Two wines the account took over, the first with a photo of its own between the guest's two. */
function takenOver() {
  photos.set(path(ME, 111, 31), 'photo 31')
  has(wine(111, [at(path(GUEST, 11, 21)), at(path(ME, 111, 31)), at(path(GUEST, 11, 22))]), wine(112, [at(path(GUEST, 12, 23))]))
}
const MOVED = [[at(path(ME, 111, 21)), at(path(ME, 111, 31)), at(path(ME, 111, 22))], [at(path(ME, 112, 23))]]
const inAccount = () => [...rows.values()].map((row) => row.photo_urls)
const onPhone = () => cellar.map((w) => w.photos)

test('every photo is copied under its own name, in the same order, and loads once the guest’s are gone (2, 3, 6, 8)', async () => {
  takenOver()
  await mover().tend(move)
  assert.deepEqual(inAccount(), MOVED)
  assert.deepEqual(onPhone(), MOVED)
  for (const file of [...photos.keys()]) if (file.startsWith(GUEST)) photos.delete(file)
  assert.deepEqual(MOVED.flat().map((url) => photos.get(url.slice(PUBLIC.length + 1))), ['photo 21', 'photo 31', 'photo 22', 'photo 23'])
  assert.equal(mostAtOnce, 1, 'one request at a time')
  asked = []
  await mover().tend(move)
  assert.deepEqual(asked, [], 'nothing left to do')
})

test('the address changes only after that photo’s copy is up (4)', async () => {
  takenOver()
  first = (what) => {
    if (what !== 'PATCH wines') return
    for (const file of [path(ME, 111, 21), path(ME, 111, 22), path(ME, 112, 23)]) if (!photos.has(file)) assert.ok(!inAccount().flat().includes(at(file)))
  }
  await mover().tend(move)
  assert.deepEqual(asked.filter((what) => !what.startsWith('GET')).slice(0, 2), [`POST photo ${path(ME, 111, 21)}`, 'PATCH wines'])
})

const FAILURES: [string, () => Response | Promise<Response>][] = [
  ['429', () => json({ statusCode: '429', message: 'busy' }, 429)],
  ['500', () => json({ statusCode: '500', message: 'broken' }, 500)],
  ['503', () => json({ message: 'down' }, 503)],
  ['a refusal', () => json({ statusCode: '403', message: 'no' }, 400)],
  ['a dropped connection', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['a Wi-Fi sign-in page', () => new Response('<html>', { headers: { 'content-type': 'text/html' } })],
]
for (const [name, answer] of FAILURES) {
  test(`${name} from the photo store: nothing changes, and a later launch does it (1, 5)`, async () => {
    for (const step of [`GET photo ${GUEST}`, `POST photo ${ME}`]) {
      photos.clear()
      for (const [w, p] of [[11, 21], [11, 22], [12, 23]]) photos.set(path(GUEST, w!, p!), `photo ${p}`)
      takenOver()
      const before = structuredClone([inAccount(), onPhone()])
      asked = []
      // The upload itself never answers with a page.
      instead = (what) => (what.startsWith(step) ? (step.startsWith('POST') && name.includes('Wi-Fi') ? json({ message: 'down' }, 502) : answer()) : undefined)
      await mover().tend(move)
      assert.deepEqual([inAccount(), onPhone()], before)
      assert.ok(asked.filter((what) => what.startsWith(step)).length <= 3, 'each photo at most once')
      instead = () => undefined
      await mover().tend(move)
      assert.deepEqual(inAccount(), MOVED)
    }
  })
}

test('a failure part way: finished photos stay finished, and one that failed is left alone for 5 minutes (5)', async () => {
  takenOver()
  const one = mover()
  instead = (what) => (what === `POST photo ${path(ME, 111, 22)}` ? json({ message: 'broken' }, 500) : undefined)
  await one.tend(move)
  const partly = [[MOVED[0]![0], MOVED[0]![1], at(path(GUEST, 11, 22))], MOVED[1]]
  assert.deepEqual(inAccount(), partly)
  instead = () => undefined
  asked = []
  await one.tend(move)
  assert.deepEqual(asked, [])
  clock += 5 * 60_000
  await one.tend(move)
  assert.deepEqual(inAccount(), MOVED)
})

test('the wine table fails after the upload: the copy is found the next time, not made twice (5, 6)', async () => {
  takenOver()
  instead = (what) => (what === 'PATCH wines' ? json({ message: 'down' }, 503) : undefined)
  await mover().tend(move)
  instead = () => undefined
  await mover().tend(move)
  assert.deepEqual(inAccount(), MOVED)
  assert.equal([...photos.keys()].filter((file) => file.startsWith(ME)).length, 4)
})

test('two phones at once: no photo twice, none lost (6)', async () => {
  takenOver()
  let theirs = structuredClone(cellar)
  await Promise.all([
    mover().tend(move),
    mover().tend({ ...move, wines: () => theirs, onMoved: (...what) => void (theirs = change(theirs, ...what)) }),
  ])
  assert.deepEqual(inAccount(), MOVED)
  assert.deepEqual([onPhone(), theirs.map((w) => w.photos)], [MOVED, MOVED])
  assert.equal([...photos.keys()].filter((file) => file.startsWith(ME)).length, 4)
})

test('a photo that no longer exists: the wine keeps its link, it is asked for once, and the others go on (7)', async () => {
  takenOver()
  photos.delete(path(GUEST, 11, 21))
  const one = mover()
  await one.tend(move)
  clock += 60 * 60_000
  await one.tend(move)
  assert.deepEqual(inAccount(), [[at(path(GUEST, 11, 21)), ...MOVED[0]!.slice(1)], MOVED[1]])
  assert.equal(asked.filter((what) => what === `GET photo ${path(GUEST, 11, 21)}`).length, 1)
})

/** When during the first photo's copy the person does something. */
const MOMENTS = [`GET photo ${path(GUEST, 11, 21)}`, `POST photo ${path(ME, 111, 21)}`, 'PATCH wines']
/** Their change, saved by this phone or another one. */
function edited(wineId: string, urls: string[] | null, here: boolean) {
  if (urls) rows.get(wineId)!.photo_urls = urls
  else rows.delete(wineId)
  if (here) cellar = urls ? cellar.map((w) => (w.id === wineId ? { ...w, photos: urls } : w)) : cellar.filter((w) => w.id !== wineId)
}
for (const here of [true, false]) {
  for (const moment of MOMENTS) {
    const when = `${here ? 'this' : 'another'} phone, at ${moment.split(' ').slice(0, 2).join(' ')}`
    test(`a photo removed, added, or the wine deleted meanwhile counts (9): ${when}`, async () => {
      const [a, own, b] = [at(path(GUEST, 11, 21)), at(path(ME, 111, 31)), at(path(GUEST, 11, 22))]
      const added = at(path(ME, 111, 32))
      const cases: [string[] | null, string[] | undefined][] = [
        [[own, b], [own, MOVED[0]![2]!]],
        [[a, own, b, added], [...MOVED[0]!, added]],
        [null, undefined],
      ]
      for (const [urls, ends] of cases) {
        photos = new Map([[path(ME, 111, 32), 'photo 32'], ...[[11, 21], [11, 22], [12, 23]].map(([w, p]) => [path(GUEST, w!, p!), `photo ${p}`] as [string, string])])
        rows.clear()
        takenOver()
        let done = false
        first = (what) => {
          if (done || what !== moment) return
          done = true
          edited(id(111), urls, here)
        }
        await mover().tend(move)
        first = () => {}
        assert.ok(done)
        assert.deepEqual(rows.get(id(111))?.photo_urls, ends)
        const names = [...rows.values()].flatMap((row) => row.photo_urls)
        const strays = [...photos.keys()].filter((file) => file.startsWith(ME) && !names.includes(at(file)) && file !== path(ME, 111, 32) && file !== path(ME, 111, 31))
        assert.deepEqual(strays, [], 'no copy is left that no wine names')
      }
    })
  }
}

test('a wine with unsent changes waits, and a change made during the copy goes first (9)', async () => {
  takenOver()
  busy.add(id(111))
  const one = mover()
  await one.tend(move)
  assert.deepEqual(inAccount(), [[at(path(GUEST, 11, 21)), at(path(ME, 111, 31)), at(path(GUEST, 11, 22))], MOVED[1]])
  busy.clear()
  first = (what) => {
    if (what !== MOMENTS[1]) return
    first = () => {}
    busy.add(id(111))
    // Their save, on its way: it lands while the copying waits.
    move.busy = (wineId) => {
      if (busy.has(wineId) && waits > 3) {
        busy.clear()
        edited(id(111), [at(path(GUEST, 11, 21))], true)
      }
      return busy.has(wineId)
    }
  }
  await one.tend(move)
  assert.deepEqual(rows.get(id(111))!.photo_urls, [MOVED[0]![0]])
})

test('a save sent with the old address takes the copy instead, and keeps no other (9)', async () => {
  photos.set(path(ME, 111, 21), 'photo 21')
  photos.set(path(ME, 111, 22), 'photo 22')
  const saved = await persistWinePhotos(ME, wine(111, [at(path(GUEST, 11, 21)), at(path(GUEST, 12, 23))]))
  assert.deepEqual(saved.photos, [at(path(ME, 111, 21)), at(path(GUEST, 12, 23))])
  assert.deepEqual([...photos.keys()].filter((file) => file.startsWith(ME)), [path(ME, 111, 21)])
})

test('signing out or switching accounts stops it before anything else is written (10)', async () => {
  for (const moment of MOMENTS) {
    takenOver()
    asked = []
    open = true
    first = (what) => void (what === moment && (open = false))
    const phone = structuredClone(onPhone())
    await mover().tend(move)
    assert.equal(asked.at(-1), moment)
    assert.deepEqual(onPhone(), phone)
  }
})

test('nothing is copied while the cellar isn’t the account’s own answer, and other sends go first (1, 8)', async () => {
  takenOver()
  await mover().tend({ ...move, wines: () => null })
  assert.deepEqual(asked, [])
  let sending = 3
  await mover().tend({ ...move, sending: () => sending-- > 0 })
  assert.equal(waits, 3)
  assert.deepEqual(inAccount(), MOVED)
})

test('wines that wait for Pro are copied on the phone, and go in with photos of the account’s own (11)', async () => {
  cellar = []
  held = [wine(111, [at(path(GUEST, 11, 21))])]
  await mover().tend(move)
  assert.deepEqual(held[0]!.photos, [at(path(ME, 111, 21))])
  assert.equal(photos.get(path(ME, 111, 21)), 'photo 21')
  assert.ok(!asked.some((what) => what.includes('wines')))
})

/** Where the copy of the first photo may be when the phone does something about what waits for Pro. */
const STEPS = ['before the download', 'after the download', 'before the upload', 'after the upload', 'before the row is read', 'while the row is read', 'after the row is read', 'after the copy'] as const

/** As the app sends a held wine: not told of while it goes, its photos first, then the row, and only then off the list. */
function proSend() {
  const sending = [...held]
  let saved: Wine[] = []
  let isSending = true
  move.held = () => (isSending ? null : held)
  return {
    async list() {
      saved = await Promise.all(sending.map((w) => persistWinePhotos(ME, w)))
    },
    end(row: boolean) {
      if (row) {
        for (const w of saved) rows.set(w.id, { user_id: ME, photo_urls: w.photos! })
        held = []
        cellar = [...cellar, ...saved]
      }
      isSending = false
    },
  }
}

/** The send starts at `starts`, lists the photos at `lists`, and is through, with the row or without, at `ends`. */
async function proArrives(starts: number, lists: number, ends: number, row: boolean) {
  const when = `starts ${STEPS[starts]}, lists ${STEPS[lists]}, ends ${STEPS[ends]}`
  kept.clear()
  rows.clear()
  photos = new Map([[path(GUEST, 11, 21), 'photo 21']])
  const early: string[] = []
  tables = {
    finish_guest_move: () => {
      early.push(...[...inAccount().flat(), ...held.flatMap((w) => w.photos!)].filter((url) => url.includes(GUEST)))
      return true
    },
  }
  tickets.keepGuestTicket(GUEST, T)
  tickets.claimGuestTickets([GUEST], ME)
  tickets.noteTicketHanded(T)
  cellar = []
  held = [wine(111, [at(path(GUEST, 11, 21))])]
  move.held = () => held
  let send: ReturnType<typeof proSend> | undefined
  let next = 0
  /** Everything up to `step` has happened. */
  async function reached(step: (typeof STEPS)[number]) {
    while (next <= STEPS.indexOf(step)) {
      const now = next++
      if (now === starts) send = proSend()
      if (now === lists) await send!.list()
      if (now === ends) send!.end(row)
    }
  }
  let downloads = 0
  let uploads = 0
  let reads = 0
  const api: typeof movedPhotosApi = {
    ...movedPhotosApi,
    download: async (url) => {
      const first = ++downloads === 1
      if (first) await reached('before the download')
      const photo = await movedPhotosApi.download(url)
      if (first) await reached('after the download')
      return photo
    },
    upload: async (to, photo) => {
      const first = ++uploads === 1
      if (first) await reached('before the upload')
      const said = await movedPhotosApi.upload(to, photo)
      if (first) await reached('after the upload')
      return said
    },
    storedPhotos: async (userId, wineId) => {
      const first = ++reads === 1
      if (first) await reached('before the row is read')
      const answer = await movedPhotosApi.storedPhotos(userId, wineId)
      if (first) await reached('while the row is read')
      if (first) await reached('after the row is read')
      return answer
    },
  }
  // A copier that waits for the send sees it end while it waits.
  const one = createPhotoMover(api, async () => {
    await reached('after the copy')
    clock += 1000
  }, () => clock)
  const loads = () => {
    for (const url of [...inAccount(), ...held.map((w) => w.photos!), ...cellar.map((w) => w.photos!)].flat()) {
      assert.ok(photos.has(url.slice(PUBLIC.length + 1)), `${when}: no file at ${url}`)
    }
  }
  await one.tend(move)
  await reached('after the copy')
  loads()
  assert.deepEqual(early, [], `${when}: finished early`)
  clock += 5 * 60_000
  await one.tend(move)
  loads()
  assert.deepEqual(early, [], `${when}: finished early`)
  const all = [...inAccount(), ...held.map((w) => w.photos!)]
  assert.deepEqual(all, [[at(path(ME, 111, 21))]], `${when}: the next pass finishes the move`)
}

for (const row of [true, false]) {
  for (const starts of [0, 1, 2, 3]) {
    test(`Pro arrives ${STEPS[starts]} and the send ${row ? 'saves the wine' : 'fails'}: no photo is lost, and nothing is finished early, however far the copy is by then (11)`, async () => {
      for (let lists = starts; lists < STEPS.length; lists++) {
        for (let ends = lists; ends < STEPS.length; ends++) await proArrives(starts, lists, ends, row)
      }
    })
  }
}

test('a wine whose original is gone but whose copy is there is pointed at the copy (7)', async () => {
  takenOver()
  photos.delete(path(GUEST, 11, 21))
  photos.set(path(ME, 111, 21), 'photo 21')
  await mover().tend(move)
  assert.deepEqual(inAccount(), MOVED)
  assert.deepEqual(onPhone(), MOVED)
})

// The tickets.

const T = 'a'.repeat(64)
const server = () => {
  const said: string[] = []
  tables = {
    request_guest_move_ticket: () => (said.push('ask'), T),
    hand_in_guest_move: ({ for_account, ticket }) => (said.push(`hand in ${for_account === ME} ${ticket === T}`), true),
    finish_guest_move: () => (said.push('finish'), true),
  }
  return said
}
const guestWines = () => [wine(11, [at(path(GUEST, 11, 21))])]
/** The guest's wines, offered to the account and taken. */
function take() {
  carry.saveGuestCarryOver(GUEST, guestWines())
  const offered = carry.offerGuestCarryOver(ME, () => id(111))!
  has(...offered)
  return offered
}

test('from guest to account: ticket, hand-in, copies, and only then “finished”', async () => {
  const said = server()
  const one = mover()
  await one.askTicket(GUEST, [])
  assert.deepEqual(said, [], 'no wine, no ticket')
  await one.askTicket(GUEST, guestWines())
  await one.askTicket(GUEST, guestWines())
  assert.deepEqual(said, ['ask'])
  // Kept on the phone: a restart in between changes nothing.
  const again = mover()
  const offered = take()
  await again.handIn(ME)
  assert.deepEqual(said, ['ask'], 'not before the wines are the account’s')
  carry.answerGuestCarryOver(ME, offered)
  await again.tend(move)
  assert.deepEqual(said, ['ask', 'hand in true true', 'finish'])
  assert.deepEqual(inAccount(), [[at(path(ME, 111, 21))]])
  assert.equal(kept.has(tickets.TICKETS_KEY), false)
})

test('a guest without a photo gets a ticket too, and it is handed in and finished (#1030)', async () => {
  const said = server()
  await mover().askTicket(GUEST, [wine(11, [])])
  assert.deepEqual(said, ['ask'])
  carry.saveGuestCarryOver(GUEST, [wine(11, [])])
  const offered = carry.offerGuestCarryOver(ME, () => id(111))!
  has(...offered)
  carry.answerGuestCarryOver(ME, offered)
  await mover().tend(move)
  assert.deepEqual(said, ['ask', 'hand in true true', 'finish'])
  assert.equal(kept.has(tickets.TICKETS_KEY), false)
})

test('“Not now”: the ticket is never handed in', async () => {
  const said = server()
  await mover().askTicket(GUEST, guestWines())
  carry.declineGuestCarryOver(ME, take())
  await mover().tend({ ...move, wines: () => [] })
  assert.deepEqual(said, ['ask'])
})

test('not finished while anything on the phone still needs a photo of that guest’s', async () => {
  const needs: [string, () => void][] = [
    ['a photo that failed', () => void (instead = (what) => (what.startsWith('POST photo') ? json({ message: 'down' }, 503) : undefined))],
    ['an unsent change', () => kept.set(`decanti.cellar-outbox.v1.${ME}`, JSON.stringify([{ wine: wine(5, [at(path(GUEST, 12, 23))]) }]))],
    ['wines not answered about yet', () => carry.saveGuestCarryOver(GUEST, [wine(12, [at(path(GUEST, 12, 23))])])],
    ['wines held for another account', () => kept.set(`decanti.held-back-wines.v1.${OTHER}`, JSON.stringify([wine(5, [at(path(GUEST, 12, 23))])]))],
    ['held wines on their way', () => void (move.held = () => null)],
  ]
  for (const [name, need] of needs) {
    kept.clear()
    instead = () => undefined
    const said = server()
    await mover().askTicket(GUEST, guestWines())
    carry.answerGuestCarryOver(ME, take())
    // What is kept of the guest themselves needs nothing.
    kept.set(`decanti.cellar-cache.v1.${GUEST}`, JSON.stringify(guestWines()))
    need()
    await mover().tend(move)
    assert.deepEqual(said, ['ask', 'hand in true true'], name)
  }
})

test('a photo that no longer exists doesn’t keep it from being finished', async () => {
  const said = server()
  await mover().askTicket(GUEST, guestWines())
  carry.answerGuestCarryOver(ME, take())
  photos.delete(path(GUEST, 11, 21))
  await mover().tend(move)
  assert.equal(said.at(-1), 'finish')
})

test('a lost answer or a busy server: the ticket is handed in again; a refused one is dropped', async () => {
  for (const [answer, stays] of [[() => json({ message: 'down' }, 503), true], [() => Promise.reject(new TypeError('Failed to fetch')), true], [() => json(null), true], [() => json(false), false]] as const) {
    kept.clear()
    tickets.keepGuestTicket(GUEST, T)
    tickets.claimGuestTickets([GUEST], ME)
    instead = (what) => (what.includes('hand_in') ? answer() : undefined)
    await mover().handIn(ME)
    assert.equal(tickets.loadGuestTickets().some((t) => !t.handed), stays)
  }
})

test('a server without the functions: photos are copied all the same, and it is asked once a launch', async () => {
  const one = mover()
  await one.askTicket(GUEST, guestWines())
  clock += 10 * 60_000
  await one.askTicket(GUEST, guestWines())
  assert.deepEqual(asked, ['POST rpc/request_guest_move_ticket'])
  tickets.keepGuestTicket(GUEST, T)
  tickets.claimGuestTickets([GUEST], ME)
  takenOver()
  await mover().tend(move)
  assert.deepEqual(inAccount(), MOVED)
  assert.equal(asked.filter((what) => what.includes('rpc/hand_in')).length, 1)
  assert.equal(tickets.loadGuestTickets().length, 1, 'kept for when the server can take it')
})

test('from guest to guest to account: the first guest’s ticket moves along', () => {
  tickets.keepGuestTicket(GUEST, T)
  tickets.claimGuestTickets([GUEST], OTHER)
  tickets.noteTicketHanded(T)
  tickets.claimGuestTickets([OTHER], ME)
  assert.deepEqual(tickets.loadGuestTickets().map(({ guest, account, handed }) => [guest, account, handed]), [[GUEST, ME, true]])
})

test('a guest who saves their account, or an account that is deleted, leaves no ticket', () => {
  tickets.keepGuestTicket(GUEST, T)
  carry.clearGuestCarryOver(GUEST)
  assert.deepEqual(tickets.loadGuestTickets(), [])
  tickets.keepGuestTicket(GUEST, T)
  tickets.claimGuestTickets([GUEST], ME)
  carry.forgetDeletedAccount(ME)
  assert.deepEqual(tickets.loadGuestTickets(), [])
})

test('a nearly full phone: no ticket is kept, and one that is there makes room for the wines', () => {
  const wines = [{ ...wine(11, [at(path(GUEST, 11, 21)), 'data:image/jpeg;base64,AAAA']) }]
  carry.saveGuestCarryOver(GUEST, wines)
  const copy = [...kept.values()][0]!
  const size = [...kept].reduce((sum, [k, v]) => sum + k.length + v.length, 0)
  room = size + 50_000
  tickets.keepGuestTicket(GUEST, T)
  assert.equal(kept.has(tickets.TICKETS_KEY), false)
  assert.equal(tickets.loadGuestTickets().length, 1, 'it counts while the app is open')

  room = Infinity
  tickets.forgetGuestTicket(GUEST)
  kept.clear()
  tickets.keepGuestTicket(GUEST, T)
  for (let free = 0; free < 400; free += 40) {
    room = size + free
    carry.saveGuestCarryOver(GUEST, wines)
    assert.equal([...kept.values()].find((value) => value.includes('fromUserId')), copy, `${free} free: photos and all`)
    room = Infinity
  }
})

test('the requests as a real PostgREST and Postgres take them', { skip: missingPrograms("the photo moves weren't") }, async (t) => {
  globalThis.fetch = realFetch
  const api = await startApi([
    ...schemaFiles().map(({ sql }) => sql),
    `insert into auth.users (id, email, is_anonymous) values ('${GUEST}', null, true), ('${ME}', 'me@example.com', false);
     insert into public.wines (id, user_id, name, type, rating, status, added_at, photo_urls) values ('${id(111)}', '${ME}', 'W', 'Red', 8, 'tried', 1, array['${at(path(GUEST, 11, 21))}', '${at(path(GUEST, 11, 22))}']);`,
  ])
  t.after(() => api.stop())
  const signIn = (who: string): SupabaseClient =>
    createClient(api.url, 'anon', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const headers = new Headers(init?.headers)
          headers.set('authorization', `Bearer ${token({ role: 'authenticated', sub: who })}`)
          return realFetch(String(input).replace('/rest/v1', ''), { ...init, headers })
        },
      },
    })
  g.__supabase = signIn(GUEST)
  const ticket = (await movedPhotosApi.requestTicket(GUEST))!
  assert.match(ticket, /^[0-9a-f]{64}$/)
  assert.equal(await movedPhotosApi.handIn(ME, ticket), null)
  g.__supabase = signIn(ME)
  assert.equal(await movedPhotosApi.requestTicket(ME), null)
  assert.equal(await movedPhotosApi.finish(ME, ticket), false)
  assert.equal(await movedPhotosApi.handIn(ME, ticket), true)
  assert.equal(await movedPhotosApi.finish(ME, ticket), true)

  const before = (await movedPhotosApi.storedPhotos(ME, id(111)))!
  const after = [at(path(ME, 111, 21)), before[1]!]
  assert.equal(await movedPhotosApi.replacePhotos(ME, id(111), [before[0]!], after), false)
  assert.equal(await movedPhotosApi.replacePhotos(ME, id(111), before, after), true)
  assert.deepEqual(await movedPhotosApi.storedPhotos(ME, id(111)), after)
  assert.equal(await movedPhotosApi.storedPhotos(ME, id(999)), null)
  g.__supabase = signIn(GUEST)
  assert.equal(await movedPhotosApi.replacePhotos(ME, id(111), after, before), false)
})
