import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const sync = await server.ssrLoadModule('/src/lib/cellarSync.ts')
const feedback = await server.ssrLoadModule('/src/lib/feedback.ts')

test.after(async () => {
  await server.close()
})

const wine = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, status: 'tried', ...extra })

test('queued changes replace each other per wine', () => {
  let box = sync.queueUpsert([], wine('a', { rating: 7 }), undefined, 1)
  box = sync.queueUpsert(box, wine('a', { rating: 9 }), undefined, 2)
  assert.equal(box.length, 1)
  assert.equal(box[0].wine.rating, 9)
  box = sync.queueDelete(box, 'a', 3)
  assert.deepEqual(box.map((e: { op: string }) => e.op), ['delete'])
})

test('applyOutbox puts edits, new wines and removals on top of the account copy', () => {
  const cloud = [wine('a'), wine('b'), wine('c')]
  let box = sync.queueUpsert([], wine('b', { rating: 8 }), undefined, 1)
  box = sync.queueDelete(box, 'c', 2)
  box = sync.queueUpsert(box, wine('new'), undefined, 3)
  const merged = sync.applyOutbox(cloud, box)
  assert.deepEqual(merged.map((w: { id: string }) => w.id), ['new', 'a', 'b'])
  assert.equal(merged[2].rating, 8)
})

test('flushOutbox stops at a connection error and keeps the rest queued', async () => {
  const box = [
    { op: 'upsert', wine: wine('a'), queuedAt: 1 },
    { op: 'upsert', wine: wine('b'), queuedAt: 2 },
    { op: 'delete', id: 'c', queuedAt: 3 },
  ]
  const result = await sync.flushOutbox(box, {
    upsert: async (w: { id: string }) => {
      if (w.id === 'b') throw new Error('Failed to fetch')
      return w
    },
    remove: async () => {},
    isTemporary: (e: Error) => /fetch/.test(e.message),
  })
  assert.deepEqual(result.saved.map((s: { queuedId: string }) => s.queuedId), ['a'])
  assert.deepEqual(result.remaining.map((e: { queuedAt: number }) => e.queuedAt), [2, 3])
})

test('flushOutbox drops a change the account refuses and carries on', async () => {
  const box = [
    { op: 'upsert', wine: wine('a'), queuedAt: 1 },
    { op: 'delete', id: 'b', queuedAt: 2 },
  ]
  const removed: string[] = []
  const result = await sync.flushOutbox(box, {
    upsert: async () => {
      throw new Error('free cellar is full')
    },
    remove: async (id: string) => {
      removed.push(id)
    },
    isTemporary: () => false,
  })
  assert.equal(result.rejected.length, 1)
  assert.deepEqual(removed, ['b'])
  assert.equal(result.remaining.length, 0)
})

test('a dropped request or a busy server keeps the change queued, however supabase-js reports it (#452)', async () => {
  const failures: [unknown, boolean][] = [
    [new TypeError('Failed to fetch'), true],
    // What supabase-js returns when the request never got through.
    [{ message: 'TypeError: Failed to fetch', details: '', hint: '', code: '', status: 0 }, true],
    [{ message: 'JWT expired', code: 'PGRST301', status: 401 }, true],
    [{ message: 'slow down', status: 429 }, true],
    [{ message: 'no connection to the database', code: 'PGRST001', status: 503 }, true],
    [{ message: 'Bad gateway', statusCode: '502' }, true],
    // The photo store can answer 400 and name the real status in the body.
    [{ message: 'Too many connections', status: 400, statusCode: '503' }, true],
    // PostgREST's answer to a deadlock, or to a statement that was cancelled.
    [{ message: 'deadlock detected', code: '40P01', status: 500 }, true],
    // Refused for good: said to the person, and out of the queue.
    [{ message: 'Your free cellar is full', code: 'P0001', status: 400 }, false],
    [{ message: 'new row violates row-level security policy', code: '42501', status: 403 }, false],
    [{ message: 'new row violates row-level security policy', status: 400, statusCode: '403' }, false],
  ]
  for (const [error, waits] of failures) {
    const result = await sync.flushOutbox(sync.queueDelete([], 'a'), {
      upsert: async (w: unknown) => w,
      remove: async () => { throw error },
      isTemporary: feedback.isTemporaryFailure,
    })
    assert.deepEqual([result.remaining.length, result.rejected.length], waits ? [1, 0] : [0, 1], JSON.stringify(error))
  }
})

test('a change the server keeps failing on waits, and never blocks the ones behind it (#452)', async () => {
  const box = [
    { op: 'upsert', wine: wine('breaks'), queuedAt: 1 },
    { op: 'upsert', wine: wine('fine'), queuedAt: 2 },
    { op: 'delete', id: 'gone', queuedAt: 3 },
  ]
  const removed: string[] = []
  const result = await sync.flushOutbox(box, {
    upsert: async (w: { id: string }) => {
      if (w.id === 'breaks') throw { message: 'internal', status: 500 }
      return w
    },
    remove: async (id: string) => { removed.push(id) },
    isTemporary: feedback.isTemporaryFailure,
    mayBeThisChange: feedback.mayBeThisChange,
  })
  assert.deepEqual([result.saved.map((s: { queuedId: string }) => s.queuedId), removed, result.stopped], [['fine'], ['gone'], false])
  assert.deepEqual(result.remaining.map((e: { queuedAt: number }) => e.queuedAt), [1])
})

test('a wine the full free cellar refuses can wait by who made it, and never holds up the changes behind it (#564)', async () => {
  let box = sync.queueUpsert([], wine('member'), undefined, 1, true)
  box = sync.queueUpsert(box, wine('free'), undefined, 2)
  box = sync.queueUpsert(box, wine('edit'), undefined, 3, true)
  box = sync.queueDelete(box, 'gone', 4)
  // An edit made once the screen says free is still a change to a wine added under Pro.
  box = sync.queueUpsert(box, wine('member', { rating: 9 }), undefined, 5)
  assert.deepEqual(box.filter((e: { pro?: true }) => e.pro).map(sync.outboxEntryId).sort(), ['edit', 'member'])
  assert.equal('pro' in box.find((e: { wine?: { id: string } }) => e.wine?.id === 'free'), false)
  const removed: string[] = []
  const held = (_: unknown, entry: { pro?: true }) => entry.pro === true
  const result = await sync.flushOutbox(box, {
    upsert: async (w: { id: string }) => {
      if (w.id !== 'edit') throw { message: 'Free cellar is full.', code: 'P0001', status: 400 }
      return w
    },
    remove: async (id: string) => { removed.push(id) },
    isTemporary: held,
    mayBeThisChange: held,
  })
  assert.deepEqual(result.remaining.map((e: { wine: { id: string; rating: number } }) => [e.wine.id, e.wine.rating]), [['member', 9]])
  assert.deepEqual(result.rejected.map((r: { entry: { wine: { id: string } } }) => r.entry.wine.id), ['free'])
  assert.deepEqual([result.saved.map((s: { queuedId: string }) => s.queuedId), removed, result.stopped], [['edit'], ['gone'], false])
})

test('holding a save on a full phone never costs a waiting change its photo (#525)', (t) => {
  const kept = new Map<string, string>()
  let room = Infinity
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (value.length > room) throw new Error('QuotaExceededError')
        kept.set(key, value)
      },
      removeItem: (key: string) => void kept.delete(key),
    },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'localStorage'))
  const photo = `data:image/png;base64,${'a'.repeat(500)}`
  sync.holdUpsert('me', wine('waiting', { photos: [photo] }), 'enjoyment', 1)
  room = 900
  sync.holdUpsert('me', wine('sending', { photos: [photo] }), 'enjoyment', 2)
  assert.deepEqual(sync.loadOutbox('me').map((e: { wine: { photos: string[] } }) => e.wine.photos.length), [1, 0])
})

test('a change held while it is sent directly keeps the Pro mark (#564)', (t) => {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'localStorage'))
  sync.holdUpsert('me', wine('pro'), 'enjoyment', 1, true)
  sync.holdUpsert('me', wine('free'), 'enjoyment', 2)
  assert.deepEqual(sync.loadOutbox('me').map((e: { pro?: true }) => e.pro), [true, undefined])
})

test('a removal is held while it is sent, let go by its own time only, and never costs a waiting photo on a full phone (#658)', () => {
  const store = new Map<string, string>()
  let room = Infinity
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => store.get(key) ?? null,
    removeItem: (key: string) => void store.delete(key),
    setItem: (key: string, value: string) => {
      if (value.length > room) throw new Error('full')
      store.set(key, value)
    },
  } })
  try {
    const waiting = wine('photo', { photos: ['data:image/jpeg;base64,AAAA'] })
    sync.saveOutbox('u', sync.queueUpsert([], waiting, undefined, 1))
    sync.holdDelete('u', 'gone', 2)
    assert.deepEqual(sync.loadOutbox('u').map(sync.outboxEntryId), ['photo', 'gone'])
    // Added again: that one is newer, and stays.
    sync.saveOutbox('u', sync.queueUpsert(sync.loadOutbox('u'), wine('gone'), undefined, 3))
    sync.letGo('u', 'gone', 2)
    assert.deepEqual(sync.loadOutbox('u').map((e: { op: string }) => e.op), ['upsert', 'upsert'])
    sync.letGo('u', 'gone', 3)
    assert.deepEqual(sync.loadOutbox('u').map(sync.outboxEntryId), ['photo'])
    room = store.get(sync.cellarOutboxKey('u'))!.length
    sync.holdDelete('u', 'gone', 4)
    assert.deepEqual(sync.loadOutbox('u')[0].wine.photos, waiting.photos)
    assert.equal(sync.hasUnsentPhotos(sync.loadOutbox('u')[0]), true)
    assert.equal(sync.hasUnsentPhotos({ op: 'delete', id: 'gone', queuedAt: 4 }), false)
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before)
    else delete (globalThis as { localStorage?: unknown }).localStorage
  }
})
