import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createServer } from 'vite'
import { ownScanUploadPath } from '../supabase/functions/_shared/scanImage'
import { cleanScanUploads } from '../supabase/functions/_shared/scanUploadCleanup'

/**
 * Issue #407: scan photos must not stay in the private ai-scan-uploads bucket.
 * Runs the real edge functions in Node: Deno and the Supabase client (an
 * esm.sh URL) are swapped for in-memory fakes, everything else is the real code.
 */

type Handler = (req: Request) => Promise<Response>
type StoredFile = { bucket: string; path: string; created_at: string }

const UID = '3f6c2a1e-8b4d-4c1a-9e2f-7a5b6c8d9e01'
const OTHER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
const PHOTO = `${UID}/photo.jpg`
const SECRET = 'test-secret'
const HOUR = 60 * 60 * 1000

/** Lists one level at a time with limit and offset, like Supabase Storage. */
function fakeStorage(files: StoredFile[], opts: { failFolder?: string; failRemove?: boolean } = {}) {
  const calls: string[] = []
  const touched = new Set<string>()
  const from = (bucket: string) => {
    touched.add(bucket)
    return {
      download: async (path: string) => {
        calls.push(`download ${path}`)
        const found = files.some((f) => f.bucket === bucket && f.path === path)
        return found
          ? { data: new Blob([new Uint8Array([1, 2, 3])]), error: null }
          : { data: null, error: { message: 'Object not found' } }
      },
      list: async (folder: string, { limit = 100, offset = 0 } = {}) => {
        calls.push(`list ${folder}`)
        if (opts.failFolder && folder === opts.failFolder) return { data: null, error: new Error('list failed') }
        const prefix = folder ? `${folder}/` : ''
        const entries = new Map<string, { id: string | null; name: string; created_at: string | null }>()
        for (const f of files) {
          if (f.bucket !== bucket || !f.path.startsWith(prefix)) continue
          const [name, ...rest] = f.path.slice(prefix.length).split('/')
          entries.set(
            name,
            rest.length ? { id: null, name, created_at: null } : { id: f.path, name, created_at: f.created_at },
          )
        }
        const sorted = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name))
        return { data: sorted.slice(offset, offset + limit), error: null }
      },
      remove: async (paths: string[]) => {
        calls.push(`remove ${paths.length}`)
        if (opts.failRemove) throw new Error('network down')
        const gone: StoredFile[] = []
        for (const path of paths) {
          const i = files.findIndex((f) => f.bucket === bucket && f.path === path)
          if (i >= 0) gone.push(...files.splice(i, 1))
        }
        return { data: gone, error: null }
      },
    }
  }
  return { storage: { from }, files, calls, touched }
}

/** Any query resolves; `used` is what the usage tables count. */
function fakeTables(used: number) {
  return (table: string) => {
    const result = () => ({
      data: table === 'profiles' ? { is_pro: false } : [],
      count: table.endsWith('_scan_usage') ? used : 0,
      error: null,
    })
    let inserted = false
    const query: Record<string, unknown> = new Proxy(
      {},
      {
        get: (_t, key) => {
          if (key === 'then') return (ok: (v: unknown) => void) => void setTimeout(() => ok(result()), 0)
          if (key === 'single' || key === 'maybeSingle') {
            return async () =>
              inserted
                ? { data: { id: 'r1', created_at: new Date().toISOString() }, error: null }
                : result()
          }
          return () => {
            if (key === 'insert') inserted = true
            return query
          }
        },
      },
    )
    return query
  }
}

const g = globalThis as Record<string, unknown>
const env: Record<string, string | undefined> = {}
let client: unknown
let handler: Handler | undefined
g.Deno = { env: { get: (key: string) => env[key] }, serve: (fn: Handler) => (handler = fn) }
g.__createClient = () => client

function resetEnv() {
  for (const key of Object.keys(env)) delete env[key]
  Object.assign(env, {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}',
    SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_test"}',
    GEMINI_API_KEY: 'gemini',
    PUSH_DISPATCH_SECRET: SECRET,
  })
}
resetEnv()

const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  plugins: [
    {
      name: 'fake-supabase-client',
      enforce: 'pre',
      transform: (code, id) =>
        id.includes('/supabase/functions/')
          ? code.replace(
              /import \{ createClient \} from 'https:\/\/esm\.sh[^']+'/,
              'const createClient = (...args) => globalThis.__createClient(...args)',
            )
          : undefined,
    },
  ],
})
async function loadFunction(name: string, query = ''): Promise<Handler> {
  handler = undefined
  await server.ssrLoadModule(`/supabase/functions/${name}/index.ts${query}`)
  assert.ok(handler, `${name} did not call Deno.serve`)
  return handler
}
const scans: Record<string, Handler> = {
  'scan-label': await loadFunction('scan-label'),
  'scan-menu': await loadFunction('scan-menu'),
}
const clean = await loadFunction('clean-scan-uploads')

const realFetch = globalThis.fetch
const realError = console.error
console.error = () => {}
test.after(async () => {
  globalThis.fetch = realFetch
  console.error = realError
  await server.close()
})

function gemini(status: number, text = '') {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }), {
      status,
    })) as typeof fetch
}

async function runScan(
  name: string,
  opts: { used?: number; body?: unknown; failRemove?: boolean; files?: string[] } = {},
) {
  const store = fakeStorage(
    (opts.files ?? [PHOTO, `${OTHER}/photo.jpg`]).map((path) => ({
      bucket: 'ai-scan-uploads',
      path,
      created_at: new Date().toISOString(),
    })),
    { failRemove: opts.failRemove },
  )
  client = {
    auth: { getUser: async () => ({ data: { user: { id: UID, is_anonymous: false } }, error: null }) },
    storage: store.storage,
    from: fakeTables(opts.used ?? 0),
  }
  const res = await scans[name](
    new Request('https://project.supabase.co/functions/v1/scan', {
      method: 'POST',
      headers: { Authorization: 'Bearer x' },
      body: JSON.stringify(opts.body ?? { mimeType: 'image/jpeg', storagePath: PHOTO }),
    }),
  )
  return { status: res.status, body: await res.json(), left: store.files.map((f) => f.path), calls: store.calls }
}

const GOOD = JSON.stringify({ name: 'Barolo', winery: 'Vietti', wines: [{ name: 'Barolo', winery: 'Vietti' }] })

for (const name of Object.keys(scans)) {
  const theirs = [`${OTHER}/photo.jpg`]

  test(`${name}: the photo is deleted when the quota check refuses the scan`, async () => {
    gemini(200, GOOD)
    const r = await runScan(name, { used: 999 })
    assert.equal(r.status, 403)
    assert.equal(r.body.code, 'pro_required')
    assert.deepEqual(r.left, theirs)
  })

  test(`${name}: the photo is deleted after a scan that works, fails or can't be parsed`, async () => {
    gemini(200, GOOD)
    const ok = await runScan(name)
    assert.equal(ok.status, 200, JSON.stringify(ok.body))
    assert.deepEqual(ok.left, theirs)

    gemini(400)
    const busy = await runScan(name)
    assert.equal(busy.status, 502)
    assert.deepEqual(busy.left, theirs)

    gemini(200, 'not json')
    const unreadable = await runScan(name)
    assert.equal(unreadable.status, 502)
    assert.deepEqual(unreadable.left, theirs)
  })

  test(`${name}: the photo is deleted when it isn't an image or scans aren't set up`, async () => {
    const badType = await runScan(name, { body: { mimeType: 'text/html', storagePath: PHOTO } })
    assert.equal(badType.body.code, 'bad_image')
    assert.deepEqual(badType.left, theirs)

    delete env.GEMINI_API_KEY
    try {
      const off = await runScan(name)
      assert.equal(off.status, 503)
      assert.deepEqual(off.left, theirs)
    } finally {
      resetEnv()
    }
  })

  test(`${name}: a path outside the caller's folder is never read or deleted`, async () => {
    gemini(200, GOOD)
    for (const storagePath of [`${OTHER}/photo.jpg`, `${UID}/../${OTHER}/photo.jpg`]) {
      for (const used of [0, 999]) {
        const r = await runScan(name, { used, body: { mimeType: 'image/jpeg', storagePath } })
        assert.ok(r.status >= 400)
        assert.deepEqual(r.calls, [], `${storagePath} reached storage`)
        assert.equal(r.left.length, 2)
      }
    }
  })

  test(`${name}: a failed delete doesn't fail the scan`, async () => {
    gemini(200, GOOD)
    const r = await runScan(name, { failRemove: true })
    assert.equal(r.status, 200)
  })
}

test('scan-menu returns grape, region and type, and what older apps read is unchanged (#537)', async () => {
  gemini(200, JSON.stringify({
    wines: [
      { vintage: '2022', winery: 'Vacheron', name: 'Sancerre', price: '$90', description: 'White peach and flint', varietal: 'Sauvignon Blanc', region: 'Loire', type: 'white' },
      { vintage: '2019', winery: '', name: 'Opus One', price: '$450', description: null, varietal: 'null', region: null, type: 'unknown' },
      { vintage: 'NV', winery: 'Tempier', name: 'Bandol', price: null, type: 'Rose' },
      { vintage: '2020', name: 'House pour', type: 'Red or White' },
    ],
  }))
  const { body } = await runScan('scan-menu')
  const older = body.wines.map(({ varietal: _v, region: _r, type: _t, ...wine }: Record<string, unknown>) => wine)
  assert.deepEqual(older.slice(0, 2), [
    { vintage: '2022', winery: 'Vacheron', name: 'Sancerre', price: '$90', description: 'White peach and flint' },
    { vintage: '2019', winery: '', name: 'Opus One', price: '$450' },
  ])
  assert.deepEqual(body.wines.map((w: Record<string, unknown>) => [w.varietal, w.region, w.type]), [
    ['Sauvignon Blanc', 'Loire', 'White'],
    [null, null, null],
    [null, null, 'Rosé'],
    [null, null, null],
  ])
  // Builds up to 131 fail the whole scan on a null description (#932).
  assert.deepEqual(body.wines.map((w: Record<string, unknown>) => 'description' in w), [true, false, false, false])

  gemini(200, JSON.stringify({ wines: [{ vintage: '2021', winery: 'Zuccardi', name: 'Serie A', price: null, varietal: 'Malbec', region: 'Mendoza', type: 'Red' }] }))
  const shelf = await runScan('scan-menu', { body: { mimeType: 'image/jpeg', storagePath: PHOTO, mode: 'shelf' } })
  assert.deepEqual(shelf.body.wines, [{ vintage: '2021', winery: 'Zuccardi', name: 'Serie A', price: null, description: 'Malbec · Mendoza · Red' }])

  gemini(200, JSON.stringify({ wines: [{ vintage: 'NV', winery: 'Zuccardi', name: 'Serie A', price: null }] }))
  const plain = await runScan('scan-menu', { body: { mimeType: 'image/jpeg', storagePath: PHOTO, mode: 'shelf' } })
  assert.deepEqual(plain.body.wines, [{ vintage: 'NV', winery: 'Zuccardi', name: 'Serie A', price: null }])
})

test('only a file directly in the caller’s own folder is an upload path', () => {
  assert.equal(ownScanUploadPath(UID, PHOTO), PHOTO)
  const bad = [
    `${OTHER}/a.jpg`, `${UID}/`, UID, `${UID}/..`, `${UID}/.`, `${UID}/../${OTHER}/a.jpg`, `${UID}/x/a.jpg`,
    `${UID}//a.jpg`, `/${UID}/a.jpg`, `${UID}/%2e%2e`, `${UID}x/a.jpg`, '', null, undefined, 5, [PHOTO],
  ]
  for (const path of bad) assert.equal(ownScanUploadPath(UID, path), undefined, String(path))
})

const NOW = Date.parse('2026-12-21T12:00:00Z')
const file = (path: string, hoursOld: number, bucket = 'ai-scan-uploads'): StoredFile => ({
  bucket,
  path,
  created_at: new Date(NOW - hoursOld * HOUR).toISOString(),
})

test('the daily job deletes photos older than 24 hours and nothing else', async () => {
  const store = fakeStorage([
    file(`${UID}/old.jpg`, 25),
    file(`${UID}/new.jpg`, 23),
    file(`${OTHER}/old.jpg`, 900),
    file(`${UID}/avatar.jpg`, 900, 'avatars'),
    file(`${UID}/w1/old.jpg`, 900, 'wine-photos'),
  ])
  const result = await cleanScanUploads(store as never, NOW)
  assert.deepEqual(result, { checked: 3, deleted: 2, errors: [] })
  assert.deepEqual(
    store.files.map((f) => f.path),
    [`${UID}/new.jpg`, `${UID}/avatar.jpg`, `${UID}/w1/old.jpg`],
  )
  assert.deepEqual([...store.touched], ['ai-scan-uploads'])
})

test('the daily job handles more than one page of folders and of files', async () => {
  const files = [
    ...Array.from({ length: 230 }, (_, i) => file(`${UID}/${String(i).padStart(4, '0')}.jpg`, 48)),
    ...Array.from({ length: 150 }, (_, i) => file(`user-${String(i).padStart(4, '0')}/a.jpg`, 48)),
    file(`${UID}/9999-new.jpg`, 1),
  ]
  const store = fakeStorage(files)
  const result = await cleanScanUploads(store as never, NOW)
  assert.equal(result.deleted, 380)
  assert.deepEqual(store.files.map((f) => f.path), [`${UID}/9999-new.jpg`])
})

test('the daily job deletes old files at the root and in sub-folders, and keeps new ones', async () => {
  const store = fakeStorage([
    file('root-old.jpg', 48),
    file('root-new.jpg', 1),
    file(`${UID}/a/old.jpg`, 48),
    file(`${UID}/a/b/c/old.jpg`, 48),
    file(`${UID}/a/b/new.jpg`, 1),
    file(`${UID}/a/b/old.jpg`, 48, 'wine-photos'),
    ...Array.from({ length: 130 }, (_, i) => file(`${UID}/deep/d${String(i).padStart(3, '0')}/old.jpg`, 48)),
  ])
  const result = await cleanScanUploads(store as never, NOW)
  assert.deepEqual(result, { checked: 135, deleted: 133, errors: [] })
  assert.deepEqual(
    store.files.map((f) => `${f.bucket}/${f.path}`),
    ['ai-scan-uploads/root-new.jpg', `ai-scan-uploads/${UID}/a/b/new.jpg`, `wine-photos/${UID}/a/b/old.jpg`],
  )
  assert.deepEqual([...store.touched], ['ai-scan-uploads'])
})

test('one folder failing is reported and does not stop the others', async () => {
  const store = fakeStorage([file('aaa/old.jpg', 48), file('bbb/old.jpg', 48)], { failFolder: 'aaa' })
  const result = await cleanScanUploads(store as never, NOW)
  assert.deepEqual(result, { checked: 1, deleted: 1, errors: ['list failed'] })
})

test('the daily job turns away calls without the secret', async () => {
  const call = (headers: Record<string, string>, method = 'POST') =>
    clean(new Request('https://project.supabase.co/functions/v1/clean-scan-uploads', { method, headers }))
  const store = fakeStorage([{ bucket: 'ai-scan-uploads', path: PHOTO, created_at: '2020-01-01T00:00:00Z' }])
  // A database without the guest photo clean-up (#947).
  client = { ...store, rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'no such function' } }) }

  assert.equal((await call({})).status, 401)
  assert.equal((await call({ 'x-push-dispatch-secret': 'wrong' })).status, 401)
  assert.equal((await call({ 'x-push-dispatch-secret': SECRET }, 'GET')).status, 405)
  assert.deepEqual(store.calls, [])

  const ok = await call({ 'x-push-dispatch-secret': SECRET })
  assert.equal(ok.status, 200)
  assert.deepEqual(await ok.json(), { ok: true, checked: 1, deleted: 1, guestPhotos: 0 })
})

test('the daily job turns everyone away when the secret is unset or blank', async () => {
  const store = fakeStorage([{ bucket: 'ai-scan-uploads', path: PHOTO, created_at: '2020-01-01T00:00:00Z' }])
  client = store
  try {
    for (const [i, secret] of [undefined, '', '   '].entries()) {
      env.PUSH_DISPATCH_SECRET = secret
      // The secret is read when the function starts, so each case needs a fresh copy.
      const unset = await loadFunction('clean-scan-uploads', `?secret=${i}`)
      for (const sent of [undefined, '', '   ', SECRET]) {
        const headers: Record<string, string> = sent === undefined ? {} : { 'x-push-dispatch-secret': sent }
        const res = await unset(
          new Request('https://project.supabase.co/functions/v1/clean-scan-uploads', {
            method: 'POST',
            headers,
          }),
        )
        assert.equal(res.status, 401, `secret ${JSON.stringify(secret)}, header ${JSON.stringify(sent)}`)
      }
    }
  } finally {
    resetEnv()
  }
  assert.deepEqual(store.calls, [])
})

test('the gateway lets the cron job in without a JWT, so the secret is the only check', () => {
  assert.match(
    readFileSync('supabase/config.toml', 'utf8'),
    /\[functions\.clean-scan-uploads\]\s*\nverify_jwt = false/,
  )
})
