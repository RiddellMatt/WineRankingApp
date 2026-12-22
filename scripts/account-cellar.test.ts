// The signed-in cellar and its copy on the phone (#429). Runs the real hooks in
// React, so the order effects run in at launch is the app's, not a model of it.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Wine } from '../src/types.ts'

// Enough of a browser for React to mount a component that draws nothing.
const store = new Map<string, string>()
const writes: { key: string; value: string }[] = []
const events = new EventTarget()
const fakeDocument = Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, defaultView: null as unknown })
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes.push({ key, value })
      store.set(key, value)
    },
    removeItem: (key: string) => void store.delete(key),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size
    },
  },
  document: fakeDocument,
  window: globalThis,
  HTMLIFrameElement: class {},
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  dispatchEvent: events.dispatchEvent.bind(events),
})
fakeDocument.defaultView = globalThis

const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { cellarCacheKey, loadOutbox, queueDelete, queueUpsert, saveCellarCache, saveOutbox } = await import('../src/lib/cellarSync.ts')
const { useAccountCellar } = await import('../src/lib/useAccountCellar.ts')
const { useHowWasIt } = await import('../src/lib/useHowWasIt.ts')
const { cancelAllHowWasIt, HOW_WAS_IT_EVENT, reminderIdForWine, scheduleHowWasIt, setNotificationsLoaderForTest } = await import('../src/lib/howWasIt.ts')
const { normalizeWine } = await import('../src/lib/ranking.ts')

const wine = (id: string, status: Wine['status'] = 'tried') => normalizeWine({ id, name: id, status })
const ids = (wines: Wine[]) => wines.map((w) => w.id)
const copyOf = (userId: string) => {
  const raw = store.get(cellarCacheKey(userId))
  return raw === undefined ? null : ids(JSON.parse(raw) as Wine[])
}
/** Everything ever written to one account's copy, oldest first. */
const writesTo = (userId: string) => writes.filter((w) => w.key === cellarCacheKey(userId)).map((w) => ids(JSON.parse(w.value) as Wine[]))

type Cellar = ReturnType<typeof useAccountCellar>
interface Loaded { userId: string; cloud: string[]; discarded: boolean }

/** The app at launch: mounted signed out, as it is until the stored session is read. */
async function launch(t: TestContext, { keepStorage = false } = {}) {
  if (!keepStorage) store.clear()
  writes.length = 0
  t.mock.method(console, 'warn', () => {})
  const requests: { userId: string; answer: (wines: Wine[]) => Promise<void>; fail: (message: string) => Promise<void> }[] = []
  const frames: { userId: string | null; wines: string[]; pending: boolean }[] = []
  const loaded: Loaded[] = []
  const opened: string[] = []
  const server = { profileError: null as string | null, reset: false, cleared: false }
  let cellar!: Cellar

  function App({ userId, deviceOnly = false }: { userId: string | null; deviceOnly?: boolean }) {
    cellar = useAccountCellar({
      userId,
      deviceOnly,
      discardIfReset: async (id) => {
        if (server.profileError) throw new Error(server.profileError)
        // The real one clears once, then keeps answering true until a restart.
        if (server.reset && !server.cleared) store.delete(cellarCacheKey(id))
        server.cleared = server.reset
        return server.reset
      },
      fetchWines: (id) =>
        new Promise((resolve, reject) => {
          requests.push({
            userId: id,
            answer: (wines) => act(async () => resolve(wines)),
            fail: (message) => act(async () => reject(new Error(message))),
          })
        }),
      onSignedOut: () => {},
      onDiscarded: () => {},
      onLoaded: (id, cloud, discarded) => loaded.push({ userId: id, cloud: ids(cloud), discarded }),
    })
    useHowWasIt({ userId, ready: cellar.cellarReady, wines: cellar.wines, onOpen: (w) => opened.push(w.id) })
    frames.push({ userId, wines: ids(cellar.wines), pending: cellar.cellarPending })
    return null
  }

  const container = Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: fakeDocument, namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '' })
  const root = createRoot(container as never)
  const render = (props: { userId: string | null; deviceOnly?: boolean }) => act(async () => root.render(createElement(App, props)))
  let open = true
  const close = async () => {
    if (open) await act(async () => root.unmount())
    open = false
  }
  t.after(close)
  return {
    requests, frames, loaded, opened, server, render, close,
    get cellar() { return cellar },
    do: (run: (cellar: Cellar) => void) => act(async () => run(cellar)),
  }
}

test('a launch never writes over the saved copy before the cellar has loaded', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1'), wine('2'), wine('3', 'wishlist')])
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: null })
  await app.render({ userId: 'a' })
  // The request hangs, or the app is closed now.
  assert.deepEqual(writesTo('a'), [])
  assert.deepEqual(copyOf('a'), ['1', '2', '3'])
  assert.equal(app.requests.length, 1)

  await app.requests[0]!.answer([wine('1'), wine('2')])
  assert.deepEqual(writesTo('a'), [['1', '2']], 'the first write is the account’s own list')
})

test('one account’s wines are never shown or saved under another’s id', async (t) => {
  const app = await launch(t)
  await app.render({ userId: null })
  await app.render({ userId: 'a' })
  await app.requests[0]!.answer([wine('a1'), wine('a2')])
  assert.deepEqual(copyOf('a'), ['a1', 'a2'])

  // A guest signing in to an existing account goes straight from one id to the other.
  const lateEdit = app.cellar.setWines
  await app.render({ userId: 'b' })
  // A save for A that comes back after the switch.
  await app.do(() => lateEdit((wines) => [...wines, wine('a3')]))
  await app.requests[1]!.fail('Failed to fetch')
  assert.deepEqual(app.cellar.wines, [])
  assert.deepEqual(writesTo('b'), [])
  assert.equal(copyOf('b'), null, 'a failed load with no copy does not make an empty one')
  assert.ok(app.frames.every((f) => f.userId !== 'b' || f.wines.length === 0), 'A’s wines were on B’s screen')

  await app.do((c) => c.retryCellar())
  await app.requests[2]!.answer([wine('b1')])
  assert.deepEqual(writesTo('b'), [['b1']])
  assert.deepEqual(copyOf('a'), ['a1', 'a2'], 'A keeps its own copy')
})

test('signing out of A and into B keeps them apart, and A’s copy and unsent changes stay', async (t) => {
  store.clear()
  saveCellarCache('b', [wine('b1')])
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a' })
  await app.requests[0]!.answer([wine('a1')])
  saveOutbox('a', queueUpsert([], wine('a2')))
  await app.render({ userId: null })
  assert.deepEqual(app.cellar.wines, [])
  await app.render({ userId: 'b' })
  await app.requests[1]!.fail('server error')
  assert.deepEqual(ids(app.cellar.wines), ['b1'])
  assert.deepEqual(copyOf('b'), ['b1'])
  assert.deepEqual(copyOf('a'), ['a1'])
  assert.equal(loadOutbox('a').length, 1)
  assert.ok(app.frames.every((f) => f.userId !== 'b' || !f.wines.some((id) => id.startsWith('a'))))
})

test('offline launches show the saved wines with queued changes on top, and leave the copy alone', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1'), wine('2'), wine('3', 'wishlist')])
  saveOutbox('a', queueDelete(queueUpsert([], wine('new')), '2'))
  const before = store.get(cellarCacheKey('a'))
  for (let launches = 0; launches < 3; launches++) {
    const app = await launch(t, { keepStorage: true })
    await app.render({ userId: null })
    await app.render({ userId: 'a' })
    await app.requests[0]!.fail('Failed to fetch')
    assert.deepEqual(ids(app.cellar.wines), ['new', '1', '3'])
    assert.equal(app.cellar.cellarLoadFailed, 'offline')
    assert.equal(store.get(cellarCacheKey('a')), before)
    await app.close()
  }
})

test('a profile request that returns 500 shows the saved wines', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  const app = await launch(t, { keepStorage: true })
  app.server.profileError = 'down'
  await app.render({ userId: null })
  await app.render({ userId: 'a' })
  assert.deepEqual(ids(app.cellar.wines), ['1'])
  assert.equal(app.cellar.cellarLoadFailed, 'error')
  assert.deepEqual(writesTo('a'), [])
})

test('until the cellar arrives the screen counts as loading, never as an empty cellar', async (t) => {
  const app = await launch(t)
  await app.render({ userId: null })
  await app.render({ userId: 'a' })
  await app.requests[0]!.answer([wine('1')])
  const signedIn = app.frames.filter((f) => f.userId === 'a')
  assert.ok(signedIn.length > 1)
  assert.ok(signedIn.every((f) => f.pending || f.wines.length === 1))
})

test('a retry replaces the list and the copy; a failed one keeps the wines on screen', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a' })
  await app.requests[0]!.fail('Failed to fetch')
  await app.do((c) => c.retryCellar())
  assert.deepEqual(ids(app.cellar.wines), ['1'], 'still there while it tries')
  await app.requests[1]!.fail('Failed to fetch')
  assert.deepEqual(ids(app.cellar.wines), ['1'])
  await app.do((c) => c.retryCellar())
  await app.requests[2]!.answer([wine('1'), wine('2')])
  assert.deepEqual(ids(app.cellar.wines), ['1', '2'])
  assert.equal(app.cellar.cellarLoadFailed, null)
  assert.deepEqual(copyOf('a'), ['1', '2'])
})

test('an account that is really empty saves an empty copy and stays empty offline', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('old')])
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a' })
  await app.requests[0]!.answer([])
  assert.deepEqual(copyOf('a'), [])
  assert.deepEqual(app.loaded, [{ userId: 'a', cloud: [], discarded: false }])
  await app.close()

  const again = await launch(t, { keepStorage: true })
  await again.render({ userId: 'a' })
  await again.requests[0]!.fail('Failed to fetch')
  assert.deepEqual(again.cellar.wines, [])
  assert.equal(again.cellar.cellarReady, true)
  assert.deepEqual(copyOf('a'), [])
})

test('removing the last wine empties the copy, online or offline', async (t) => {
  for (const offline of [false, true]) {
    store.clear()
    saveCellarCache('a', [wine('1')])
    const app = await launch(t, { keepStorage: true })
    await app.render({ userId: 'a' })
    if (offline) await app.requests[0]!.fail('Failed to fetch')
    else await app.requests[0]!.answer([wine('1')])
    await app.do((c) => c.setWines((wines) => wines.filter((w) => w.id !== '1')))
    assert.deepEqual(copyOf('a'), [], `offline: ${offline}`)
    await app.close()
  }
})

test('a reset on the server still clears the phone, even when the wines then fail to load', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  const app = await launch(t, { keepStorage: true })
  app.server.reset = true
  await app.render({ userId: 'a' })
  await app.requests[0]!.fail('Failed to fetch')
  assert.deepEqual(app.cellar.wines, [])
  assert.equal(copyOf('a'), null)

  // Wines added since the reset stay when a later load fails.
  await app.do((c) => c.retryCellar())
  await app.requests[1]!.answer([wine('2')])
  await app.do((c) => c.retryCellar())
  await app.requests[2]!.fail('Failed to fetch')
  assert.deepEqual(ids(app.cellar.wines), ['2'])
  assert.deepEqual(copyOf('a'), ['2'])
})

test('device-only mode opens the cellar on this device', async (t) => {
  store.clear()
  store.set('decanti.wines.v1', JSON.stringify([wine('d1')]))
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: null, deviceOnly: true })
  assert.deepEqual(ids(app.cellar.wines), ['d1'])
  assert.equal(app.cellar.cellarReady, true)
  await app.do((c) => c.setWines((wines) => [...wines, wine('d2')]))
  assert.deepEqual(ids(app.cellar.wines), ['d1', 'd2'])
})

test('a cold start keeps "How was it?" reminders for wines still in Want to try', async (t) => {
  store.clear()
  const cancelled: number[] = []
  setNotificationsLoaderForTest(async () => ({
    notifications: {
      checkPermissions: async () => ({ display: 'granted' }),
      cancel: async (arg: { notifications: { id: number }[] }) => void cancelled.push(...arg.notifications.map((n) => n.id)),
      schedule: async () => {},
      addListener: async () => {},
    } as never,
  }))
  t.after(() => setNotificationsLoaderForTest(null))
  await scheduleHowWasIt({ id: 'waiting', name: 'Waiting' })
  await scheduleHowWasIt({ id: 'logged', name: 'Logged' })
  cancelled.length = 0

  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: null })
  await app.render({ userId: 'a' })
  assert.deepEqual(cancelled, [])
  await app.requests[0]!.answer([wine('waiting', 'wishlist'), wine('logged')])
  assert.deepEqual(cancelled, [reminderIdForWine('logged')])

  await app.do((c) => c.setWines((wines) => wines.filter((w) => w.id !== 'waiting')))
  assert.deepEqual(cancelled.slice(1), [reminderIdForWine('waiting')])
  await cancelAllHowWasIt()
})

test('a reminder tapped from a closed app opens its wine once the cellar has loaded', async (t) => {
  const app = await launch(t)
  await app.render({ userId: null })
  await app.do(() => void dispatchEvent(new CustomEvent(HOW_WAS_IT_EVENT, { detail: 'waiting' })))
  await app.render({ userId: 'a' })
  assert.deepEqual(app.opened, [])
  await app.requests[0]!.answer([wine('waiting', 'wishlist')])
  assert.deepEqual(app.opened, ['waiting'])
})
