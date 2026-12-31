// The signed-in cellar and its copy on the phone (#429). Runs the real hooks in
// React, so the order effects run in at launch is the app's, not a model of it.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Away } from '../src/lib/accountAway.ts'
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
const { useUnsentChanges } = await import('../src/lib/useUnsentChanges.ts')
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

/** What the phone says about its connection. Node says nothing, which counts as connected. */
function phoneOnline(t: TestContext, online: boolean) {
  t.after(() => void Reflect.deleteProperty(navigator, 'onLine'))
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online })
  return act(async () => void events.dispatchEvent(new Event(online ? 'online' : 'offline')))
}

type Cellar = ReturnType<typeof useAccountCellar>
interface Loaded { userId: string; cloud: string[]; discarded: boolean }

/** The app at launch: mounted signed out, as it is until the stored session is read. */
async function launch(t: TestContext, { keepStorage = false } = {}) {
  if (!keepStorage) store.clear()
  writes.length = 0
  t.mock.method(console, 'warn', () => {})
  const requests: { userId: string; answer: (wines: Wine[]) => Promise<void>; fail: (message: string) => Promise<void>; page: () => Promise<void> }[] = []
  const frames: { userId: string | null; wines: string[]; pending: boolean }[] = []
  const loaded: Loaded[] = []
  const failed: string[] = []
  /** What was asked of the account, in order. */
  const order: string[] = []
  const opened: string[] = []
  const server = { profileError: null as string | null, reset: false, cleared: false, takesQueue: false, sending: null as Promise<void> | null, queueChanged: false }
  let cellar!: Cellar

  function App({ userId, away = null, deviceOnly = false }: { userId: string | null; away?: Away | null; deviceOnly?: boolean }) {
    cellar = useAccountCellar({
      userId,
      away,
      deviceOnly,
      discardIfReset: async (id) => {
        order.push('reset')
        if (server.profileError) throw new Error(server.profileError)
        // The real one clears once, then keeps answering true until a restart.
        if (server.reset && !server.cleared) store.delete(cellarCacheKey(id))
        server.cleared = server.reset
        return server.reset
      },
      sendQueued: async (id) => {
        order.push('queue')
        if (server.sending) await server.sending
        // Everything waiting is taken, as when the account can be reached.
        if (server.takesQueue) saveOutbox(id, [])
        return server.queueChanged
      },
      fetchWines: (id, onPage) =>
        new Promise((resolve, reject) => {
          order.push('cellar')
          requests.push({
            userId: id,
            answer: (wines) => act(async () => resolve(wines)),
            fail: (message) => act(async () => reject(new Error(message))),
            page: () => act(async () => onPage()),
          })
        }),
      onSignedOut: () => {},
      onDiscarded: () => {},
      onLoaded: (id, cloud, discarded) => loaded.push({ userId: id, cloud: ids(cloud), discarded }),
      onFailed: (id) => failed.push(id),
    })
    useHowWasIt({ userId, ready: cellar.cellarReady, wines: cellar.wines, onOpen: (w) => opened.push(w.id) })
    frames.push({ userId, wines: ids(cellar.wines), pending: cellar.cellarPending })
    return null
  }

  const container = Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: fakeDocument, namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '' })
  const root = createRoot(container as never)
  const render = (props: { userId: string | null; away?: Away | null; deviceOnly?: boolean }) => act(async () => root.render(createElement(App, props)))
  let open = true
  const close = async () => {
    if (open) await act(async () => root.unmount())
    open = false
  }
  t.after(close)
  return {
    requests, frames, loaded, failed, order, opened, server, render, close,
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
  await phoneOnline(t, false)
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

/** The words `isNetworkError` knows, a server that is down, and a web page where data was due. */
const NO_ANSWERS = ['Failed to fetch', 'Load failed', 'The request timed out', 'down', `Unexpected token '<', "<html>" is not valid JSON`]

test('with a connection, an account out of reach is never called offline, whether sign-in or the cellar load fails first (#858)', async (t) => {
  await phoneOnline(t, true)
  for (const message of NO_ANSWERS) for (const first of ['load', 'sign-in'] as const) {
    store.clear()
    saveCellarCache('a', [wine('1'), wine('2'), wine('3', 'wishlist')])
    saveOutbox('a', queueDelete(queueUpsert([], wine('new')), '2'))
    const app = await launch(t, { keepStorage: true })
    const shown = () => [app.cellar.cellarLoadFailed, ids(app.cellar.wines), app.cellar.cellarReady, copyOf('a'), loadOutbox('a').length]
    const expected = ['error', ['new', '1', '3'], true, ['1', '2', '3'], 2]
    await app.render({ userId: null })
    await app.render({ userId: 'a' })
    assert.equal(app.cellar.cellarLoadFailed, null, 'still loading')
    // Each side is held until the other has failed, so neither order is left to chance.
    const steps = [() => app.requests[0]!.fail(message), () => app.render({ userId: 'a', away: 'unreachable' })]
    for (const step of first === 'load' ? steps : steps.reverse()) {
      await step()
      assert.deepEqual(shown(), expected, `${message}, ${first} first`)
    }
    await app.close()
  }
})

test('the line follows the phone: a connection that comes back or goes changes it, without another load (#858)', async (t) => {
  for (const by of ['load', 'sign-in'] as const) {
    store.clear()
    saveCellarCache('a', [wine('1')])
    await phoneOnline(t, false)
    const app = await launch(t, { keepStorage: true })
    await app.render({ userId: 'a', away: by === 'load' ? null : 'offline' })
    if (by === 'load') await app.requests[0]!.fail('Failed to fetch')
    const asked = app.requests.length
    assert.equal(app.cellar.cellarLoadFailed, 'offline', by)
    await phoneOnline(t, true)
    assert.equal(app.cellar.cellarLoadFailed, 'error', `${by}: connected, and the account hasn't answered`)
    await phoneOnline(t, false)
    assert.equal(app.cellar.cellarLoadFailed, 'offline', by)
    assert.deepEqual([ids(app.cellar.wines), app.requests.length], [['1'], asked], by)
    await app.close()
  }
})

test('a try that works clears the line, and no answer at all follows the phone too (#858)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  await phoneOnline(t, true)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a' })
  await act(async () => t.mock.timers.tick(10_000))
  assert.equal(app.cellar.cellarLoadFailed, 'error')
  await phoneOnline(t, false)
  assert.equal(app.cellar.cellarLoadFailed, 'offline')
  await phoneOnline(t, true)
  await app.requests[0]!.fail('Failed to fetch')
  assert.equal(app.cellar.cellarLoadFailed, 'error')
  await app.do((c) => c.retryCellar())
  await app.requests[1]!.answer([wine('1')])
  assert.equal(app.cellar.cellarLoadFailed, null)
  await phoneOnline(t, false)
  assert.equal(app.cellar.cellarLoadFailed, null, 'nothing failed, so nothing is said')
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

test('an account that cannot be reached shows its saved wines and asks for nothing (#452)', async (t) => {
  for (const away of ['offline', 'unreachable'] as const) for (let launches = 0; launches < 3; launches++) {
    store.clear()
    saveCellarCache('a', [wine('1'), wine('2'), wine('3', 'wishlist')])
    saveOutbox('a', queueDelete(queueUpsert([], wine('new')), '2'))
    await phoneOnline(t, away !== 'offline')
    const app = await launch(t, { keepStorage: true })
    await app.render({ userId: null })
    await app.render({ userId: 'a', away })
    assert.deepEqual(ids(app.cellar.wines), ['new', '1', '3'])
    assert.deepEqual([app.cellar.cellarReady, app.cellar.cellarShown, app.cellar.cellarLoadFailed], [true, true, away === 'offline' ? 'offline' : 'error'])
    assert.deepEqual([app.order, app.loaded], [[], []])
    // An edit stays on screen and in the copy when the reason changes.
    await app.do((c) => c.setWines((wines) => wines.filter((w) => w.id !== '1')))
    await app.render({ userId: 'a', away: away === 'offline' ? 'unreachable' : 'offline' })
    assert.deepEqual([ids(app.cellar.wines), copyOf('a')], [['new', '3'], ['new', '3']])
    assert.deepEqual(app.order, [])
    await app.close()
  }
})

test('with no saved copy the cellar is not empty, only unknown, and never saved as if it were whole (#452)', async (t) => {
  store.clear()
  await phoneOnline(t, false)
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a', away: 'offline' })
  assert.deepEqual([app.cellar.wines, app.cellar.cellarShown, app.cellar.cellarLoadFailed], [[], false, 'offline'])
  await app.do((c) => c.setWines([wine('new')]))
  assert.deepEqual(ids(app.cellar.wines), ['new'])
  assert.equal(copyOf('a'), null)
})

test('back online: the reset check, then the queue, then the cellar, and the rest waits for it (#452)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1'), wine('2')])
  saveOutbox('a', queueDelete(queueUpsert([], wine('new')), '2'))
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a', away: 'offline' })
  assert.equal(app.cellar.catchingUp, false)
  let sent = () => {}
  app.server.takesQueue = true
  app.server.sending = new Promise((resolve) => { sent = resolve })
  await app.render({ userId: 'a', away: null })
  assert.deepEqual([app.order, app.cellar.catchingUp], [['reset', 'queue'], true])
  assert.deepEqual(ids(app.cellar.wines), ['new', '1'], 'still there while it is asked')
  await act(async () => sent())
  assert.deepEqual([app.order, app.cellar.catchingUp], [['reset', 'queue', 'cellar'], true])
  await app.requests[0]!.answer([wine('new'), wine('1')])
  assert.deepEqual([ids(app.cellar.wines), app.cellar.catchingUp, app.cellar.cellarLoadFailed], [['new', '1'], false, null])
})

test('back online with a load that fails: the saved wines stay and the rest goes on (#452)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a', away: 'unreachable' })
  await app.render({ userId: 'a', away: null })
  await app.requests[0]!.fail('server error')
  assert.deepEqual([ids(app.cellar.wines), app.cellar.catchingUp, app.cellar.cellarLoadFailed, app.failed], [['1'], false, 'error', ['a']])
  assert.deepEqual(copyOf('a'), ['1'])
})

test('a load nobody answers shows the saved wines after 3 seconds, and still takes a late answer (#452)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a' })
  assert.equal(app.cellar.cellarPending, true)
  await act(() => new Promise((resolve) => setTimeout(resolve, 3100)))
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarLoadFailed], [['1'], null], 'slow is not out of reach')
  await act(() => new Promise((resolve) => setTimeout(resolve, 7100)))
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarLoadFailed], [['1'], 'error'], 'no answer at all is')
  await app.requests[0]!.answer([wine('1'), wine('2')])
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarLoadFailed], [['1', '2'], null])
})

test('a large cellar that keeps coming in parts is slow, not out of reach, and a part that fails is a failed load (#900)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1'), wine('2'), wine('3')])
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const app = await launch(t, { keepStorage: true })
  const wait = (ms: number) => act(async () => t.mock.timers.tick(ms))
  await app.render({ userId: 'a' })
  await wait(9000)
  await app.requests[0]!.page()
  await wait(9000)
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarLoadFailed], [['1', '2', '3'], null], 'parts are answers')
  await wait(1000)
  assert.equal(app.cellar.cellarLoadFailed, 'error', 'silence is still told')
  await app.requests[0]!.fail('server error')
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarLoadFailed, copyOf('a'), app.loaded.length], [['1', '2', '3'], 'error', ['1', '2', '3'], 0])

  // Asked again twice: a late part of the first says nothing about the second.
  await app.do((c) => c.retryCellar())
  await app.do((c) => c.retryCellar())
  await wait(5000)
  await app.requests[1]!.page()
  await wait(4000)
  await app.requests[2]!.page()
  await wait(7000)
  assert.equal(app.cellar.cellarLoadFailed, null)
})

test('a part that comes after a long silence takes the line away, but not one from a replaced read (#900)', async (t) => {
  for (const copy of [['1'], null]) {
    store.clear()
    if (copy) saveCellarCache('a', copy.map((id) => wine(id)))
    t.mock.timers.reset()
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const app = await launch(t, { keepStorage: true })
    const wait = (ms: number) => act(async () => t.mock.timers.tick(ms))
    await app.render({ userId: 'a' })
    await wait(11_000)
    assert.equal(app.cellar.cellarLoadFailed, 'error')
    await app.requests[0]!.page()
    assert.deepEqual([app.cellar.cellarLoadFailed, app.cellar.cellarShown, ids(app.cellar.wines)], [null, !!copy, copy ?? []])
    await wait(10_000)
    assert.equal(app.cellar.cellarLoadFailed, 'error', 'silence after a part is told too')

    // "Try again", and the new read gets no answer either.
    await app.do((c) => c.retryCellar())
    await wait(10_000)
    assert.equal(app.cellar.cellarLoadFailed, 'error')
    await app.requests[0]!.page()
    assert.equal(app.cellar.cellarLoadFailed, 'error', 'the old read is not an answer to this one')
    await app.requests[1]!.page()
    assert.equal(app.cellar.cellarLoadFailed, null)
    await wait(5000)
    await app.requests[0]!.page()
    await wait(5000)
    assert.equal(app.cellar.cellarLoadFailed, 'error', 'nor does it put off telling of silence')
    await app.close()
  }
})

test('an account that is away never shows another one, whoever was here before (#452)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('a1')])
  saveOutbox('a', queueUpsert([], wine('a2')))
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a', away: 'offline' })
  await app.render({ userId: null })
  assert.deepEqual(app.cellar.wines, [])
  await app.render({ userId: 'b', away: 'offline' })
  assert.deepEqual([app.cellar.wines, copyOf('b')], [[], null])
  assert.ok(app.frames.every((f) => f.userId === 'a' || f.wines.length === 0))
  assert.deepEqual([copyOf('a'), loadOutbox('a').length], [['a1'], 1])
})

test('a renewal that is only slow shows the saved wines and says nothing yet (#452)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a', away: 'connecting' })
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarLoadFailed, app.order], [['1'], null, []])
  await app.render({ userId: 'a', away: 'unreachable' })
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarLoadFailed], [['1'], 'error'])
  await app.close()

  store.clear()
  const bare = await launch(t, { keepStorage: true })
  await bare.render({ userId: 'a', away: 'connecting' })
  assert.deepEqual([bare.cellar.cellarPending, bare.cellar.cellarLoadFailed], [true, null], 'loading, not missing')
})

test('a queued change that is stuck on its way does not hold up the cellar, and is read back once it is through (#452)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  saveOutbox('a', queueUpsert([], wine('new')))
  const app = await launch(t, { keepStorage: true })
  let sent = () => {}
  app.server.sending = new Promise((resolve) => { sent = resolve })
  app.server.takesQueue = true
  app.server.queueChanged = true
  await app.render({ userId: 'a' })
  assert.deepEqual(app.order, ['reset', 'queue'])
  await act(() => new Promise((resolve) => setTimeout(resolve, 2100)))
  assert.deepEqual(app.order, ['reset', 'queue', 'cellar'])
  await app.requests[0]!.answer([wine('1')])
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarLoadFailed, app.cellar.cellarReady], [['new', '1'], null, true], 'the unsent change stays on screen')
  await act(async () => sent())
  assert.deepEqual(app.order.slice(3), ['reset', 'queue', 'cellar'])
  assert.deepEqual(ids(app.cellar.wines), ['new', '1'])
  await app.requests[1]!.answer([wine('new'), wine('1')])
  assert.deepEqual([ids(app.cellar.wines), app.cellar.cellarReady], [['new', '1'], true])
})

test('a change sent while the cellar was being read is never missing from the screen (#452)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  saveOutbox('a', queueUpsert([], wine('new')))
  const app = await launch(t, { keepStorage: true })
  app.server.takesQueue = true
  await app.render({ userId: 'a' })
  // Sent, and then the cellar doesn't come: the copy on the phone is from before.
  await app.requests[0]!.fail('server error')
  assert.deepEqual(ids(app.cellar.wines), ['new', '1'])
})

test('a waiting change that gets through while the cellar is fetched stays on screen, and the cellar is read again (#524)', async (t) => {
  store.clear()
  saveOutbox('a', queueUpsert([], wine('late')))
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a' })
  // The send on launch failed; a retry got through, too late for the list on its way.
  saveOutbox('a', [])
  await app.requests[0]!.answer([wine('1')])
  assert.deepEqual(ids(app.cellar.wines), ['late', '1'])
  assert.equal(app.requests.length, 2)
  await app.requests[1]!.answer([wine('late'), wine('1')])
  assert.deepEqual(ids(app.cellar.wines), ['late', '1'])
  assert.equal(app.requests.length, 2, 'and once is enough')
})

test('unsent changes: one per wine, only this account’s, gone from the count once they leave the queue, and no timer after signing out (#524)', async (t) => {
  store.clear()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let unsent!: ReturnType<typeof useUnsentChanges>
  let resent = 0
  function App({ userId }: { userId: string | null }) {
    unsent = useUnsentChanges({ userId, canSend: true, resend: () => void resent++ })
    return null
  }
  const container = Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: fakeDocument, namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '' })
  const root = createRoot(container as never)
  t.after(() => act(async () => root.unmount()))
  const render = (userId: string | null) => act(async () => root.render(createElement(App, { userId })))
  const run = (what: () => void) => act(async () => what())
  await render('a')
  const queue = queueDelete(queueUpsert(queueUpsert(queueUpsert([], wine('1')), wine('2')), wine('2')), '3')
  saveOutbox('a', queue)
  await run(() => unsent.sendStarted(false))
  assert.equal(unsent.count, 0, 'nothing is said during a first send')
  await run(() => unsent.sendEnded('a', false))
  assert.equal(unsent.count, 0, 'without a connection it was no try')
  await run(() => unsent.sendEnded('a', true, () => true))
  assert.equal(unsent.count, 0, 'nor was it for a change waiting for an older one to the same wine')
  await run(() => t.mock.timers.tick(5000))
  assert.equal(resent, 0)
  await run(() => unsent.sendEnded('a', true, (id) => id === '3'))
  assert.equal(unsent.count, 2)
  await run(() => unsent.sendEnded('a', true))
  assert.equal(unsent.count, 3)
  await run(() => t.mock.timers.tick(5000))
  assert.equal(resent, 1)
  saveOutbox('a', queue.slice(0, 1))
  await run(() => unsent.sendEnded('a', true))
  assert.equal(unsent.count, 1)
  // Queued again for a wine that had left the count: its first send hasn't failed.
  saveOutbox('a', queue.slice(0, 2))
  assert.equal(unsent.count, 1)

  await render('b')
  assert.equal(unsent.count, 0)
  await run(() => t.mock.timers.tick(600_000))
  assert.equal(resent, 1, 'no timer survives')
  await render('a')
  assert.equal(unsent.count, 0, 'back in, it is said once the send fails again')
  await run(() => unsent.directSendFailed('a', '1'))
  assert.equal(unsent.count, 1)
})

test('the cellar says where it came from, and a later reload or edit is still the account’s (#569)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: null })
  await app.render({ userId: 'a' })
  assert.equal(app.cellar.cellarSource, 'none')
  await act(async () => t.mock.timers.tick(3000))
  assert.equal(app.cellar.cellarSource, 'copy', 'the copy is up while the account is asked')
  await app.requests[0]!.answer([wine('1'), wine('2')])
  assert.equal(app.cellar.cellarSource, 'account')

  await app.do((c) => c.setWines((wines) => [...wines, wine('3')]))
  await app.do((c) => c.retryCellar())
  assert.equal(app.cellar.cellarSource, 'account', 'a reload does not make it late again')
  await app.requests[1]!.fail('Failed to fetch')
  await app.render({ userId: 'a', away: 'offline' })
  assert.equal(app.cellar.cellarSource, 'account')

  await app.render({ userId: 'b' })
  assert.equal(app.cellar.cellarSource, 'none', 'another account starts over')
  await app.requests[2]!.fail('Failed to fetch')
  assert.equal(app.cellar.cellarSource, 'none', 'a failed load with no copy is no cellar')
})

test('a launch without signal ends with the phone’s copy, until the account answers (#569)', async (t) => {
  store.clear()
  saveCellarCache('a', [wine('1')])
  const app = await launch(t, { keepStorage: true })
  await app.render({ userId: 'a', away: 'connecting' })
  assert.equal(app.cellar.cellarSource, 'copy')
  await app.render({ userId: 'a', away: 'offline' })
  assert.equal(app.cellar.cellarSource, 'copy')
  await app.render({ userId: 'a' })
  assert.equal(app.cellar.cellarSource, 'copy')
  await app.requests[0]!.answer([wine('1')])
  assert.equal(app.cellar.cellarSource, 'account')
})
