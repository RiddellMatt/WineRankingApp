import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'
import { parseEvidenceRequest } from '../supabase/functions/_shared/evidence.ts'
import { DIR, id, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'

/**
 * Issue #828: reported files are copied to a private bucket, with a record, and
 * no original goes before its copy is confirmed.
 *
 * A real Postgres (PGlite, in memory) with every migration, and the real edge
 * function. Storage is a stand-in that keeps its files in storage.objects, as
 * Supabase does. What it says about size, owner and a taken name was read off
 * Storage 1.112.1, run locally. Every name, path and file here is made up.
 */

type Handler = (req: Request) => Promise<Response>
interface Answer {
  ok: boolean
  report_id?: string
  held?: number
  not_held?: Record<string, number>
  missing?: Record<string, number>
  extra_not_found?: number
  removed?: number
  not_removed?: number
  run_again?: boolean
  error?: string
}
const MIGRATION = '20270113_evidence_store.sql'
const SECRET = 'made-up-secret-that-is-long-enough-to-count'
const URL_BASE = 'https://wqkllahjpusemdpznxfb.supabase.co'
const REPORTER = id(1)
const REPORTED = id(2)
const FRIEND = id(3)
const GUEST = id(4)
const REPORT = id(50)
const WINE = id(60)

const AVATAR = `avatars/${REPORTED}/avatar.jpg`
const PHOTO = `wine-photos/${REPORTED}/${WINE}/${id(70)}.jpg`
const CARD = `share-cards/${REPORTED}/${id(80)}.png`
const SCAN = `ai-scan-uploads/${REPORTED}/SECRETNAME.jpg`
const GUEST_PHOTO = `wine-photos/${GUEST}/${WINE}/${id(71)}.jpg`
const FRIEND_CARD = `share-cards/${FRIEND}/${id(81)}.png`
const OTHERS = [`avatars/${FRIEND}/avatar.jpg`, `wine-photos/${REPORTED}0/x/y.jpg`, `avatars/${REPORTED}`, `share-cards/${FRIEND}/${id(82)}.png`]
const MINE = [AVATAR, PHOTO, CARD, SCAN, GUEST_PHOTO]

const db = await PGlite.create()
const files = schemaFiles()
for (const { name, sql } of files) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}
// As in Supabase, where only the policies keep app users out.
await db.exec('grant all on storage.objects, storage.buckets to anon, authenticated, service_role')

const split = (full: string) => [full.slice(0, full.indexOf('/')), full.slice(full.indexOf('/') + 1)] as const
/** What is really stored. The size on a file's row can be something else, as in Supabase. */
const contents = new Map<string, string>()
async function put(full: string, content = `content of ${full}`, metadata = true) {
  const [bucket, path] = split(full)
  await db.query('delete from storage.objects where bucket_id = $1 and name = $2', [bucket, path])
  await db.query('insert into storage.objects (bucket_id, name, version, metadata, owner_id) values ($1, $2, $3, $4, $5)', [
    bucket, path, randomUUID(), metadata ? JSON.stringify({ size: content.length, mimetype: 'image/jpeg' }) : null, bucket === 'evidence' ? null : path.split('/')[0],
  ])
  contents.set(full, content)
}
const stored = async (bucket?: string) =>
  (await db.query<{ full: string }>(`select bucket_id || '/' || name as full from storage.objects where $1::text is null or bucket_id = $1 order by 1`, [bucket ?? null])).rows.map((row) => row.full)
const has = async (full: string) =>
  (await db.query('select 1 from storage.objects where bucket_id = $1 and name = $2', split(full) as unknown as string[])).rows.length > 0

/** What goes wrong, and what happens in between. */
let hooks: {
  copy?: (full: string, to: string) => Promise<'fail' | void>
  copied?: (full: string, to: string) => Promise<void>
  upload?: (full: string) => boolean
  move?: (full: string) => Promise<'fail' | void>
  measure?: (full: string) => boolean
  rpc?: (name: string) => boolean
} = {}
let calls: string[] = []
/** Real messages name the file. None of it may get out. */
const storageError = (full: string) => ({ data: null, error: new Error(`Storage says: ${full}`) })

const admin = {
  rpc: async (name: string, args: Record<string, unknown>) => {
    calls.push(`rpc ${name}`)
    if (hooks.rpc?.(name)) return { data: null, error: new Error(`failed for ${JSON.stringify(args)}`) }
    const keys = Object.keys(args)
    try {
      const { rows } = await db.query<{ out: unknown }>(`select public.${name}(${keys.map((key, i) => `${key} => $${i + 1}`)}) as out`, Object.values(args))
      return { data: rows[0]!.out, error: null }
    } catch (error) {
      return { data: null, error }
    }
  },
  storage: {
    from: (bucket: string) => ({
      copy: async (path: string, to: string, { destinationBucket }: { destinationBucket: string }) => {
        const [from, dest] = [`${bucket}/${path}`, `${destinationBucket}/${to}`]
        calls.push(`copy ${from}`)
        if ((await hooks.copy?.(from, dest)) === 'fail') return storageError(from)
        if (!(await has(from)) || (await has(dest))) return storageError(from)
        // The copy's row gets the original's recorded size, whatever was stored, and no owner.
        await db.query(
          `insert into storage.objects (bucket_id, name, version, metadata) select $1, $2, $3, metadata from storage.objects where bucket_id = $4 and name = $5`,
          [destinationBucket, to, randomUUID(), bucket, path],
        )
        contents.set(dest, contents.get(from)!)
        await hooks.copied?.(from, dest)
        return { data: { path: to }, error: null }
      },
      move: async (path: string, to: string, { destinationBucket }: { destinationBucket: string }) => {
        const [from, dest] = [`${bucket}/${path}`, `${destinationBucket}/${to}`]
        calls.push(`move ${from}`)
        if ((await hooks.move?.(from)) === 'fail') return storageError(from)
        if (!(await has(from)) || (await has(dest))) return storageError(from)
        // The same row goes, so it keeps its owner. This time the size is measured.
        await db.query(`update storage.objects set bucket_id = $1, name = $2, version = $3, metadata = metadata || $4 where bucket_id = $5 and name = $6`, [
          destinationBucket, to, randomUUID(), JSON.stringify({ size: contents.get(from)!.length }), bucket, path,
        ])
        contents.set(dest, contents.get(from)!)
        return { data: { message: 'Successfully moved' }, error: null }
      },
      upload: async (path: string, body: Blob, { upsert }: { upsert: boolean }) => {
        calls.push(`upload ${bucket}/${path}`)
        assert.equal(upsert, false)
        if (hooks.upload?.(path) || (await has(`${bucket}/${path}`))) return storageError(path)
        await put(`${bucket}/${path}`, await body.text())
        return { data: { path }, error: null }
      },
      download: async (path: string) => {
        calls.push(`download ${bucket}/${path}`)
        return (await has(`${bucket}/${path}`)) ? { data: new Blob([contents.get(`${bucket}/${path}`)!]), error: null } : storageError(path)
      },
      remove: async (paths: string[]) => {
        calls.push(`remove ${bucket} ${paths.length}`)
        const { rows } = await db.query('delete from storage.objects where bucket_id = $1 and name = any ($2) returning name', [bucket, paths])
        return { data: rows, error: null }
      },
      // delete-account lists one level at a time.
      list: async (folder: string, { limit = 100, offset = 0 } = {}) => {
        const names = new Map<string, string | null>()
        for (const full of await stored(bucket)) {
          const path = split(full)[1]
          if (folder && !path.startsWith(`${folder}/`)) continue
          const [name, ...rest] = path.slice(folder ? folder.length + 1 : 0).split('/')
          names.set(name!, rest.length > 0 ? null : 'id')
        }
        return { data: [...names].slice(offset, offset + limit).map(([name, entry]) => ({ name, id: entry, created_at: '2020-01-01' })), error: null }
      },
    }),
  },
  auth: {
    getUser: async () => ({ data: { user: { id: REPORTED, identities: [] } }, error: null }),
    admin: {
      signOut: async () => ({ error: null }),
      deleteUser: async (who: string) => {
        await db.query('delete from auth.users where id = $1', [who])
        return { error: null }
      },
    },
  },
}

const g = globalThis as Record<string, unknown>
const env: Record<string, string | undefined> = {
  SUPABASE_URL: URL_BASE,
  SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}',
  SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_test"}',
  PUSH_DISPATCH_SECRET: SECRET,
  POSTHOG_KEY: 'phc_test',
}
let handler: Handler | undefined
g.Deno = { env: { get: (key: string) => env[key] }, serve: (fn: Handler) => (handler = fn) }
g.__createClient = () => admin
const server = await createServer({
  configFile: false,
  envDir: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  plugins: [
    {
      name: 'fake-supabase-client',
      enforce: 'pre',
      transform: (code, file) =>
        file.includes('/supabase/functions/')
          ? code.replace(/import \{ createClient[^}]*\} from 'https:\/\/esm\.sh[^']+'/, 'const createClient = (...args) => globalThis.__createClient(...args)')
          : undefined,
    },
  ],
})
async function load(name: string, query = ''): Promise<Handler> {
  handler = undefined
  await server.ssrLoadModule(`/supabase/functions/${name}/index.ts${query}`)
  assert.ok(handler)
  return handler
}
const withoutSecret = await load('hold-evidence', '?none')
env.HOLD_EVIDENCE_SECRET = 'too-short'
const withShortSecret = await load('hold-evidence', '?short')
env.HOLD_EVIDENCE_SECRET = `${SECRET}\n`
const hold = await load('hold-evidence')

/** A file's own address, with the server key. HEAD and `info` would give the size on its row. */
async function readStored(full: string, headers: Headers): Promise<Response> {
  calls.push(`measure ${full}`)
  assert.equal(headers.get('authorization'), 'Bearer sb_secret_test')
  if (hooks.measure?.(full)) throw new Error(`no answer for ${full}`)
  if (!(await has(full))) return new Response('{}', { status: 400 })
  const content = contents.get(full)!
  if (!headers.has('range')) return new Response(content, { headers: { 'content-length': `${content.length}` } })
  assert.equal(headers.get('range'), 'bytes=0-0', 'no more than one byte')
  if (content.length === 0) return new Response('{}', { status: 416 })
  return new Response(content[0], { status: 206, headers: { 'content-range': `bytes 0-0/${content.length}` } })
}

/** Everything logged or sent to PostHog. */
let said: string[] = []
const real = { fetch: globalThis.fetch, log: console.log, warn: console.warn, error: console.error }
test.before(() => {
  for (const name of ['log', 'warn', 'error'] as const) console[name] = (...args: unknown[]) => void said.push(args.map(String).join(' '))
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const full = /\/storage\/v1\/object\/((?:evidence|report-holds)\/.+)$/.exec(String(url))?.[1]
    if (full) return readStored(full, new Headers(init?.headers))
    said.push(String(init?.body))
    return new Response('{}')
  }) as typeof fetch
})
test.after(async () => {
  Object.assign(console, { log: real.log, warn: real.warn, error: real.error })
  globalThis.fetch = real.fetch
  await server.close()
  await db.close()
})

const request = (body: unknown, headers: Record<string, string> = { 'x-evidence-secret': SECRET }, method = 'POST') =>
  new Request(`${URL_BASE}/functions/v1/hold-evidence`, { method, headers, ...(method === 'POST' && { body: JSON.stringify(body) }) })

/** Runs it, and checks what every run must keep to. */
async function run(more: Record<string, unknown> = {}): Promise<{ status: number; answer: Answer }> {
  said = []
  calls = []
  const before = new Map((await stored('evidence')).map((full) => [full, contents.get(full)]))
  const originals = (await stored()).filter((full) => !full.startsWith('evidence/'))
  const res = await hold(request({ report_id: REPORT, ...more }))
  const text = await res.text()
  for (const out of [text, ...said]) {
    assert.doesNotMatch(out, /SECRETNAME|Secret wine|secret@|\.jpg|\.png|Storage says/, 'nothing but counts and the report ID gets out')
    for (const who of [REPORTED, FRIEND, GUEST, WINE, REPORTER]) assert.ok(!out.includes(who))
  }
  for (const [full, content] of before) {
    assert.ok(await has(full), 'nothing held is deleted')
    assert.equal(contents.get(full), content, 'or overwritten')
  }
  const now = await stored()
  const held = new Set(now.filter((full) => full.startsWith('evidence/')).map((full) => contents.get(full)))
  const listed = (more.remove as string[] | undefined) ?? []
  for (const full of originals) {
    if (!now.includes(full) && !goneByItself.has(full)) {
      assert.ok(listed.includes(full), `${full} was not listed`)
      assert.ok(held.has(contents.get(full)), `${full} went without a copy`)
    }
  }
  return { status: res.status, answer: JSON.parse(text) as Answer }
}
const goneByItself = new Set<string>()
async function loseOriginal(full: string) {
  goneByItself.add(full)
  const [bucket, path] = split(full)
  await db.query('delete from storage.objects where bucket_id = $1 and name = $2', [bucket, path])
}
async function saved(kind: 'records' | 'results') {
  const names = (await stored('evidence')).filter((full) => full.startsWith(`evidence/${REPORT}/${kind}/`))
  return names.map((full) => JSON.parse(contents.get(full)!))
}

async function setUp() {
  hooks = {}
  goneByItself.clear()
  contents.clear()
  await db.exec('delete from auth.users; delete from storage.objects;')
  for (const who of [REPORTER, REPORTED, FRIEND, GUEST]) {
    await db.query(`insert into auth.users (id, email, created_at) values ($1, $2, '2026-06-01')`, [who, who === REPORTED ? 'secret@example.com' : `${who}@example.com`])
  }
  const address = (full: string) => `${URL_BASE}/storage/v1/object/public/${full}`
  await db.query('update public.profiles set avatar_url = $2 where id = $1', [REPORTED, `${address(AVATAR)}?v=1`])
  await db.query(`insert into public.wines (id, user_id, name, type, rating, status, added_at, photo_urls) values ($1, $2, 'Secret wine', 'Red', 8, 'tried', 1, $3)`, [
    WINE, REPORTED, [address(PHOTO), address(GUEST_PHOTO)],
  ])
  for (const card of [CARD, FRIEND_CARD]) {
    const path = split(card)[1]
    await db.query(`insert into public.wine_shares (id, user_id, wine_name, score_label, image_path) values ($1, $2, 'Secret wine', '8', $3)`, [path.slice(37, 73), path.slice(0, 36), path])
  }
  await db.query(`insert into public.user_reports (id, reporter_id, target_user_id, wine_id, reason) values ($1, $2, $3, $4, 'sexual')`, [REPORT, REPORTER, REPORTED, WINE])
  for (const full of [...MINE, FRIEND_CARD, ...OTHERS]) await put(full)
}
const deleteReported = () => db.query('delete from auth.users where id = $1', [REPORTED])
const today = () => new Date().toISOString().slice(0, 10)
const nextYear = (day: string) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`

test('app users can do nothing in the bucket, and can’t call its functions', async () => {
  await setUp()
  await put(`evidence/${REPORTED}/files/a.jpg`)
  assert.equal((await db.query<{ public: boolean }>(`select public from storage.buckets where id = 'evidence'`)).rows[0]!.public, false)
  for (const [role, who] of [['anon', null], ['authenticated', REPORTED]] as const) {
    await db.exec(`select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who }) : ''}', false); set role ${role};`)
    try {
      // The folder is the person's own ID, the one the other buckets let them into.
      assert.equal((await db.query(`select * from storage.objects where bucket_id = 'evidence'`)).rows.length, 0, 'read')
      await assert.rejects(db.query(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [`${REPORTED}/b.jpg`]), /row-level security/, 'write')
      assert.equal((await db.query(`update storage.objects set name = name where bucket_id = 'evidence' returning id`)).rows.length, 0, 'change')
      assert.equal((await db.query(`delete from storage.objects where bucket_id = 'evidence' returning id`)).rows.length, 0, 'delete')
      if (who) await assert.rejects(db.query(`update storage.objects set bucket_id = 'evidence' where bucket_id = 'avatars'`), /row-level security/, 'move in')
      for (const call of [`evidence_held('${REPORT}')`, `evidence_rows('${REPORT}')`, `evidence_files('${REPORTED}')`, `evidence_disown('${REPORT}')`]) {
        await assert.rejects(db.query(`select public.${call}`), /permission denied/, call)
      }
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`)
    }
  }
  const { rows } = await db.query<{ policyname: string; rule: string }>(
    `select policyname, concat(qual, with_check) as rule from pg_policies where schemaname = 'storage' and tablename = 'objects'`,
  )
  assert.ok(rows.length > 5)
  for (const { policyname, rule } of rows) assert.match(rule, /bucket_id = '(avatars|wine-photos|share-cards|ai-scan-uploads)'/, `${policyname} names its bucket`)
})

test('the migration runs twice, makes a public bucket private again, and its undo leaves the bucket', async () => {
  const sql = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
  const rules = async () => JSON.stringify((await db.query(RULES_SQL)).rows)
  const before = await rules()
  await db.exec(`update storage.buckets set public = true where id = 'evidence'`)
  await db.exec(sql)
  assert.equal(await rules(), before)
  await db.exec(undoOf(MIGRATION))
  assert.equal((await db.query(`select 1 from pg_proc where proname like 'evidence%'`)).rows.length, 0)
  assert.equal((await db.query(`select 1 from storage.buckets where id = 'evidence'`)).rows.length, 1)
  await db.exec(sql)
  assert.equal(await rules(), before)
})

test('a call without the secret is refused before anything is read', async () => {
  await setUp()
  calls = []
  for (const headers of [{}, { 'x-evidence-secret': '' }, { 'x-evidence-secret': `${SECRET}x` }, { authorization: `Bearer ${SECRET}` }] as Record<string, string>[]) {
    assert.equal((await hold(request({ report_id: REPORT }, headers))).status, 401)
  }
  assert.equal((await withoutSecret(request({ report_id: REPORT }, { 'x-evidence-secret': 'undefined' }))).status, 401)
  assert.equal((await withShortSecret(request({ report_id: REPORT }, { 'x-evidence-secret': 'too-short' }))).status, 401)
  assert.equal((await hold(request(null, { 'x-evidence-secret': SECRET }, 'GET'))).status, 405)
  assert.deepEqual(calls, [])
})

test('a request that isn’t right is refused, without repeating it', () => {
  const bad = [
    null, [], 'x', {}, { report_id: 'x' }, { report_id: `${REPORT}/..` },
    { report_id: REPORT, removed: [] },
    { report_id: REPORT, extra: 'avatars/x' },
    { report_id: REPORT, extra: ['evidence/SECRETNAME.jpg'] },
    { report_id: REPORT, remove: ['SECRETNAME.jpg'] },
    { report_id: REPORT, remove: ['avatars/'] },
    { report_id: REPORT, remove: Array.from({ length: 1001 }, () => AVATAR) },
    { report_id: REPORT, ncmec_reported_on: '2026-02-31' },
    { report_id: REPORT, ncmec_reported_on: '2999-01-01' },
  ]
  for (const body of bad) {
    const answer = parseEvidenceRequest(body)
    assert.equal(typeof answer, 'string', JSON.stringify(body))
    assert.doesNotMatch(answer as string, /SECRETNAME|2999/)
  }
  assert.deepEqual(parseEvidenceRequest({ report_id: REPORT.toUpperCase(), extra: [CARD, CARD] }), { reportId: REPORT, extra: [CARD], remove: [], ncmecReportedOn: null })
})

test('every file of the account is copied with a record of the rows, and nobody else’s; no original goes unasked', async () => {
  await setUp()
  const { status, answer } = await run({ extra: [FRIEND_CARD] })
  assert.equal(status, 200)
  assert.deepEqual(answer, { ok: true, report_id: REPORT, held: 6, not_held: {}, missing: {}, extra_not_found: 0, removed: 0, not_removed: 0, run_again: false })
  for (const full of [...MINE, FRIEND_CARD, ...OTHERS]) assert.ok(await has(full))

  const [record] = await saved('records')
  assert.deepEqual(record.files.map((file: { bucket: string; path: string }) => `${file.bucket}/${file.path}`).sort(), [...MINE, FRIEND_CARD].sort())
  for (const file of record.files) {
    assert.ok(file.held_as.startsWith(`${REPORT}/files/`))
    assert.equal(contents.get(`evidence/${file.held_as}`), `content of ${file.bucket}/${file.path}`)
    assert.equal(file.size, `content of ${file.bucket}/${file.path}`.length)
  }
  assert.equal(record.rows.report.id, REPORT)
  assert.equal(record.rows.account.email, 'secret@example.com')
  assert.match(record.rows.account.created_at, /^2026-06-01/)
  assert.equal(record.rows.profile.id, REPORTED)
  assert.equal(record.rows.wines[0].name, 'Secret wine')
  assert.deepEqual(record.rows.wine_shares.map((share: { user_id: string }) => share.user_id).sort(), [REPORTED, FRIEND])
  assert.equal(record.keep_until, nextYear(today()))
  assert.match(calls.find((call) => /^(copy|upload|move)/.test(call))!, /^upload evidence\/.+\/records\//, 'the record is written first')
  assert.ok(!calls.some((call) => call.startsWith('download')), 'no file is downloaded')
})

test('listed originals go once their copy is confirmed; the record stays when the account goes', async () => {
  await setUp()
  const { answer } = await run({ extra: [FRIEND_CARD], remove: [PHOTO, FRIEND_CARD] })
  assert.equal(answer.ok, true)
  assert.equal(answer.removed, 2)
  assert.deepEqual((await stored()).filter((full) => !full.startsWith('evidence/')), [AVATAR, CARD, SCAN, GUEST_PHOTO, ...OTHERS].sort())

  const { rows } = await db.query(`select 1 from storage.objects where bucket_id = 'evidence' and owner_id is not null`)
  assert.equal(rows.length, 0, 'the account owns nothing that is held, so it can be deleted')
  const [{ originals }] = await saved('results')
  assert.deepEqual(originals.map((original: { path: string }) => original.path).sort(), [PHOTO, FRIEND_CARD].sort())
  for (const { path, held_as, size } of originals) {
    assert.equal(contents.get(`evidence/${held_as}`), `content of ${path}`, 'the original itself is kept too')
    assert.equal(size, `content of ${path}`.length)
  }

  await deleteReported()
  for (const full of [AVATAR, CARD, SCAN]) await loseOriginal(full)
  const again = await run({ remove: [PHOTO, FRIEND_CARD] })
  assert.deepEqual(again.answer, { ok: true, report_id: REPORT, held: 6, not_held: {}, missing: {}, extra_not_found: 0, removed: 2, not_removed: 0, run_again: false }, 'original gone, copy present: done')
  const records = await saved('records')
  assert.equal(records.length, 2)
  assert.equal(records[0].rows.account.email, 'secret@example.com')
})

test('a copy that fails: its original stays, the rest is held, and the next run finishes', async () => {
  await setUp()
  hooks.copy = async (full) => (full === PHOTO ? 'fail' : undefined)
  const first = await run({ remove: [PHOTO, CARD] })
  assert.equal(first.status, 500)
  assert.deepEqual(first.answer, { ok: false, report_id: REPORT, held: 4, not_held: { 'wine-photos': 1 }, missing: {}, extra_not_found: 0, removed: 1, not_removed: 1, run_again: true })
  assert.ok(await has(PHOTO))
  assert.ok(!(await has(CARD)))
  assert.deepEqual((await saved('results'))[0].not_held, [PHOTO], 'named where only Matt can read it')

  hooks = {}
  const second = await run({ remove: [PHOTO, CARD] })
  assert.equal(second.answer.ok, true)
  assert.equal(second.answer.removed, 2)
  assert.deepEqual(calls.filter((call) => call.startsWith('copy')), [`copy ${PHOTO}`], 'only what was left')
})

test('a copy that is cut short is not confirmed, although its row has the right size; nor is a file without a size', async () => {
  await setUp()
  hooks.copied = async (full, to) => {
    if (full === PHOTO) contents.set(to, contents.get(to)!.slice(0, 10))
  }
  await put(SCAN, 'x', false)
  const { answer } = await run({ remove: [PHOTO, SCAN] })
  const { rows } = await db.query<{ size: number }>(`select (metadata ->> 'size')::int as size from storage.objects where bucket_id = 'evidence' and metadata ->> 'size' = $1`, [`${`content of ${PHOTO}`.length}`])
  assert.ok(rows.length > 0, 'the row doesn’t show it')
  assert.deepEqual(answer.not_held, { 'wine-photos': 1, 'ai-scan-uploads': 1 })
  assert.deepEqual([answer.ok, answer.held, answer.not_removed, answer.run_again], [false, 3, 2, true])
  assert.ok((await has(PHOTO)) && (await has(SCAN)))
})

test('a copy that can’t be measured now: its original stays, and it never counts as lost', async () => {
  await setUp()
  await run()
  await loseOriginal(AVATAR)
  hooks.measure = () => true
  const first = await run({ remove: [PHOTO] })
  assert.deepEqual([first.answer.ok, first.answer.held, first.answer.missing, first.answer.not_removed, first.answer.run_again], [false, 0, {}, 1, true])
  assert.ok(await has(PHOTO))
  hooks = {}
  const second = await run({ remove: [PHOTO] })
  assert.deepEqual([second.answer.ok, second.answer.held, second.answer.removed], [true, 5, 1])
})

test('an empty file is held and can be taken down', async () => {
  await setUp()
  await put(SCAN, '')
  const { answer } = await run({ remove: [SCAN] })
  assert.deepEqual([answer.ok, answer.held, answer.removed], [true, 5, 1])
})

test('if the record can’t be written, or a check fails, nothing is removed', async () => {
  await setUp()
  hooks.upload = (path) => path.includes('/records/')
  const noRecord = await run({ remove: [PHOTO] })
  assert.equal(noRecord.status, 500)
  assert.match(noRecord.answer.error!, /^Stopped: writing the record/)
  assert.deepEqual(calls.filter((call) => /^(copy|move)/.test(call)), [])

  // The check after the copying fails.
  let reads = 0
  hooks = { rpc: (name) => name === 'evidence_held' && ++reads === 2 }
  const noCheck = await run({ remove: [PHOTO] })
  assert.equal(noCheck.answer.ok, false)
  assert.ok(!calls.some((call) => call.startsWith('move')))
  hooks = {}
  assert.equal((await run({ remove: [PHOTO] })).answer.ok, true)
})

test('a bucket that is public or missing stops it', async () => {
  await setUp()
  for (const sql of [`update storage.buckets set public = true where id = 'evidence'`, `delete from storage.buckets where id = 'evidence'`]) {
    await db.exec(sql)
    const { status } = await run({ remove: [PHOTO] })
    assert.equal(status, 500)
    assert.deepEqual(calls, ['rpc evidence_held'])
  }
  await db.exec(readFileSync(`${DIR}/${MIGRATION}`, 'utf8'))
})

test('a removal that fails is reported, and done on the next run', async () => {
  await setUp()
  hooks.move = async () => 'fail'
  const { answer } = await run({ remove: [PHOTO] })
  assert.deepEqual([answer.ok, answer.held, answer.not_removed, answer.run_again], [false, 5, 1, true])
  hooks = {}
  assert.equal((await run({ remove: [PHOTO] })).answer.ok, true)
})

test('a run that stops halfway through the removals: the next one is right about all of them', async () => {
  await setUp()
  let moves = 0
  hooks.move = async () => (++moves > 1 ? 'fail' : undefined)
  hooks.rpc = (name) => name === 'evidence_disown'
  const first = await run({ remove: [PHOTO, CARD, SCAN] })
  assert.match(first.answer.error!, /^Stopped: /)
  assert.equal((await stored()).filter((full) => [PHOTO, CARD, SCAN].includes(full)).length, 2)
  hooks = {}
  const second = await run({ remove: [PHOTO, CARD, SCAN] })
  assert.deepEqual([second.answer.ok, second.answer.held, second.answer.removed, second.answer.missing], [true, 5, 3, {}])
  assert.equal((await saved('results')).at(-1).originals.length, 3, 'also the one the first run took')
  const { rows } = await db.query(`select 1 from storage.objects where bucket_id = 'evidence' and owner_id is not null`)
  assert.equal(rows.length, 0)
})

test('whatever is at a path when it is taken down is held', async () => {
  await setUp()
  hooks.move = async (full) => void (full === AVATAR && (await put(AVATAR, 'a later avatar')))
  const { answer } = await run({ remove: [AVATAR] })
  assert.deepEqual([answer.ok, answer.removed], [true, 1])
  const held = (await stored('evidence')).map((full) => contents.get(full))
  assert.ok(held.includes(`content of ${AVATAR}`) && held.includes('a later avatar'))
  assert.equal((await saved('results'))[0].originals[0].size, 'a later avatar'.length)

  // Storage refuses when it changes during the move itself. Then it stays, and the answer says so.
  await put(AVATAR, 'a third avatar')
  hooks.move = async (full) => {
    if (full !== AVATAR) return
    await put(AVATAR, 'a fourth avatar')
    return 'fail'
  }
  const refused = await run({ remove: [AVATAR] })
  assert.deepEqual([refused.answer.ok, refused.answer.not_held, refused.answer.not_removed, refused.answer.run_again], [false, { avatars: 1 }, 1, true])
  assert.ok(await has(AVATAR))
  hooks = {}
  assert.equal((await run({ remove: [AVATAR] })).answer.ok, true)
  const all = (await stored('evidence')).map((full) => contents.get(full))
  for (const content of [`content of ${AVATAR}`, 'a later avatar', 'a third avatar', 'a fourth avatar']) assert.ok(all.includes(content), content)
})

test('the account is deleted midway: what was gone first is reported, every time, and the rest is held', async () => {
  await setUp()
  let copies = 0
  hooks.copy = async () => {
    if (++copies !== 1) return
    await deleteReported()
    for (const full of [CARD, SCAN]) await loseOriginal(full)
  }
  const first = await run()
  assert.equal(first.answer.ok, false)
  assert.equal(first.answer.held! + Object.values(first.answer.missing!).reduce((a, b) => a + b, 0), 5)
  assert.ok(first.answer.missing!['ai-scan-uploads'])
  hooks = {}
  const second = await run()
  assert.deepEqual([second.answer.ok, second.answer.missing], [false, first.answer.missing], 'never turns into success')
  assert.equal(second.answer.run_again, false)
  assert.equal((await saved('records'))[1].account_id, REPORTED, 'the record stands in for the report')
})

test('a photo the rows name that is already gone is reported, also after the rows are gone', async () => {
  await setUp()
  await loseOriginal(PHOTO)
  assert.deepEqual((await run()).answer.missing, { 'wine-photos': 1 })
  await deleteReported()
  const { answer } = await run()
  assert.deepEqual([answer.ok, answer.missing], [false, { 'wine-photos': 1 }])
})

test('a file replaced or added during or between runs is held too, next to the earlier one', async () => {
  await setUp()
  hooks.copied = async (full) => {
    if (full === AVATAR) await put(AVATAR, 'a second avatar')
    if (full === CARD) await put(`share-cards/${REPORTED}/late.png`)
  }
  const first = await run({ remove: [AVATAR] })
  assert.deepEqual(first.answer.not_held, { avatars: 1, 'share-cards': 1 })
  assert.ok(await has(AVATAR), 'the version that is there now is not held, so it stays')
  hooks = {}
  const second = await run({ remove: [AVATAR] })
  assert.deepEqual([second.answer.ok, second.answer.held, second.answer.removed], [true, 7, 1])
  const held = (await stored('evidence')).map((full) => contents.get(full))
  assert.ok(held.includes(`content of ${AVATAR}`) && held.includes('a second avatar'))
})

test('the record of which version is held stays exact', async () => {
  const later = `CHANGED of ${AVATAR}`
  assert.equal(later.length, `content of ${AVATAR}`.length)
  const replace = async (full: string) => void (full === AVATAR && (await put(AVATAR, later)))
  // Within one run, and across two.
  for (const between of [false, true]) {
    await setUp()
    if (between) {
      hooks.copy = async (full) => (full === AVATAR ? 'fail' : undefined)
      await run()
      await replace(AVATAR)
      hooks = {}
    } else hooks.copy = replace
    const first = await run({ remove: [AVATAR] })
    assert.deepEqual(first.answer.missing, { avatars: 1 })
    hooks = {}
    const next = await run({ remove: [AVATAR] })
    assert.deepEqual([next.answer.ok, next.answer.missing, next.answer.not_held, next.answer.removed, next.answer.run_again], [false, { avatars: 1 }, {}, 1, false])
    assert.deepEqual((await saved('results')).at(-1).missing, [AVATAR])
    assert.ok((await stored('evidence')).some((full) => contents.get(full) === later))
  }
})

test('only the account’s own files and those asked for by name can be removed', async () => {
  await setUp()
  // GUEST_PHOTO is in another folder: the account's wine names it, so it is held.
  const { answer } = await run({ remove: [GUEST_PHOTO, OTHERS[0]!, `wine-photos/${REPORTED}/../${FRIEND}/avatar.jpg`] })
  assert.deepEqual([answer.ok, answer.held, answer.removed, answer.not_removed], [false, 5, 0, 3])
  for (const full of [GUEST_PHOTO, ...OTHERS]) assert.ok(await has(full))
  assert.equal((await run({ extra: [GUEST_PHOTO], remove: [GUEST_PHOTO] })).answer.removed, 1)
})

test('an extra path is compared whole: no wildcard, folder or step up finds another file', async () => {
  await setUp()
  const extra = ['avatars/%', `avatars/${FRIEND}`, `avatars/${FRIEND}/`, `avatars/${REPORTED}/../${FRIEND}/avatar.jpg`, `avatars/${FRIEND}/avatar_jpg`]
  const { answer } = await run({ extra })
  assert.deepEqual([answer.ok, answer.held, answer.extra_not_found], [false, 5, 5])
  assert.equal((await run()).answer.ok, true, 'a typing mistake doesn’t stay')
})

test('odd names, deep folders and more files than one page are all held', async () => {
  await setUp()
  const odd = [`avatars/${REPORTED}/../${FRIEND}/x.jpg`, `avatars/${REPORTED}/.hidden`, `avatars/${REPORTED}/a/b/c/d/e/f/g.JPG`, `avatars/${REPORTED}/${'long/'.repeat(190)}x.jpg`, `avatars/${REPORTED}/A_b.jpg`, `avatars/${REPORTED}/a%b.jpg`]
  for (const full of odd) await put(full)
  for (let i = 0; i < 1100; i++) await put(`wine-photos/${REPORTED}/${WINE}/n${i}.jpg`, `n${i}`)
  const { answer } = await run({ remove: odd })
  assert.deepEqual([answer.ok, answer.held, answer.removed], [true, 5 + odd.length + 1100, odd.length])
  assert.ok((await stored('evidence')).every((full) => full.length < 150))
  assert.ok(await has(OTHERS[0]!))
})

test('out of time: it stops copying, says so, and the next run goes on', async (t) => {
  await setUp()
  const { holdEvidence, measureStored } = (await server.ssrLoadModule('/supabase/functions/_shared/evidence.ts')) as typeof import('../supabase/functions/_shared/evidence.ts')
  const ask = { reportId: REPORT, extra: [], remove: [PHOTO], ncmecReportedOn: null }
  const answer = await holdEvidence(admin as never, ask, URL_BASE, measureStored(URL_BASE, 'sb_secret_test', fetch), { copy: 0, measure: 1e5, move: 1e5 })
  assert.deepEqual([answer.ok, answer.held, answer.not_removed, answer.run_again], [false, 0, 1, true])
  assert.ok(await has(PHOTO))
  await t.test('and goes on', async () => assert.equal((await run({ remove: [PHOTO] })).answer.ok, true))
})

test('two runs at the same time hold everything once', async () => {
  await setUp()
  const both = await Promise.all([1, 2].map(async () => (await hold(request({ report_id: REPORT, remove: [PHOTO] }))).json() as Promise<Answer>))
  assert.ok(both.some((answer) => answer.ok))
  assert.equal((await run({ remove: [PHOTO] })).answer.held, 5)
  assert.equal((await stored('evidence')).filter((full) => full.includes('/files/')).length, 5)
})

test('keep_until is a year after the NCMEC report, and never gets earlier', async () => {
  await setUp()
  await db.query(`update public.user_reports set created_at = '2026-12-30T10:00:00Z' where id = $1`, [REPORT])
  await run()
  await run({ ncmec_reported_on: '2026-12-31' })
  await run()
  assert.deepEqual((await saved('records')).map((record) => record.keep_until).sort(), ['2027-12-30', '2027-12-31', '2027-12-31'])
})

test('a mistyped NCMEC day on the first run doesn’t make keep_until too early', async () => {
  await setUp()
  await db.query(`update public.user_reports set created_at = '2026-12-30T10:00:00Z' where id = $1`, [REPORT])
  await run({ ncmec_reported_on: '2016-01-02' })
  await run({ ncmec_reported_on: '2026-12-31' })
  assert.deepEqual((await saved('records')).map((record) => record.keep_until).sort(), ['2027-12-30', '2027-12-31'])
})

test('a report nobody made, or whose rows went before the first run, is a clear no', async () => {
  await setUp()
  await deleteReported()
  const { status, answer } = await run()
  assert.equal(status, 404)
  assert.match(answer.error!, /no such report/)
  assert.deepEqual(await stored('evidence'), [])
})

test('deleting the account and the daily clean-up leave the evidence alone', async () => {
  await setUp()
  await run()
  const evidence = await stored('evidence')
  assert.ok(evidence.length > 5)
  const deleted = await (await load('delete-account'))(
    new Request(URL_BASE, { method: 'POST', headers: { Authorization: 'Bearer x' }, body: '{"confirm":"DELETE"}' }),
  )
  assert.equal(deleted.status, 200)
  const cleaned = await (await load('clean-scan-uploads'))(new Request(URL_BASE, { method: 'POST', headers: { 'x-push-dispatch-secret': SECRET } }))
  assert.equal(cleaned.status, 200)
  assert.ok(!(await has(AVATAR)) && !(await has(SCAN)), 'they did run')
  assert.deepEqual(await stored('evidence'), evidence)
})

test('no other code names the bucket, and the function makes no link and deletes nothing', () => {
  const code = ['src', 'supabase/functions', 'supabase/migrations', 'scripts', '.github/workflows'].flatMap((dir) =>
    (readdirSync(dir, { recursive: true }) as string[]).filter((file) => /(?<!\.test)\.(tsx?|mjs|js|sql|ya?ml|sh|py)$/.test(file)).map((file) => `${dir}/${file}`),
  )
  const naming = code.filter((file) => /['"`]evidence['"`/]|EVIDENCE_BUCKET|hold-evidence/.test(readFileSync(file, 'utf8'))).sort()
  assert.deepEqual(naming, ['supabase/functions/_shared/evidence.ts', 'supabase/functions/hold-evidence/index.ts', `supabase/migrations/${MIGRATION}`])
  const source = readFileSync('supabase/functions/_shared/evidence.ts', 'utf8')
  assert.doesNotMatch(source, /createSigned|getPublicUrl|\.remove\(|upsert: true/)
  // Files go one way: into the bucket.
  assert.deepEqual([...source.matchAll(/from\(([\w.]+)\)\.(copy|move)\([^\n]*destinationBucket: (\w+)/g)].map((match) => match.slice(1).join(' ')), ['file.bucket copy EVIDENCE_BUCKET', 'file.bucket move EVIDENCE_BUCKET'])
  assert.equal([...source.matchAll(/\.(copy|move)\(/g)].length, 2)
  assert.match(source, /SOURCE_BUCKETS = \['avatars', 'wine-photos', 'share-cards', 'ai-scan-uploads'\]/)
})
