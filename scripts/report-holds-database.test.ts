import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test, { type TestContext } from 'node:test'
import { createServer } from 'vite'
import { DIR, id, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'

/**
 * Issue #1138: reports are kept for 90 days after an account is deleted, and
 * nothing about that can stop, hold up or break a deletion.
 *
 * A real Postgres (PGlite, in memory, one connection) with every migration, and
 * the real delete-account and clean-scan-uploads. Storage is a stand-in that
 * keeps its files in storage.objects, as in evidence-database.test.ts. The
 * account API refuses an account that owns files, as Supabase says it does.
 * Every name, path and file here is made up.
 */

type Handler = (req: Request) => Promise<Response>
const MIGRATION = '20270118_report_holds.sql'
const SQL = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
const URL_BASE = 'https://wqkllahjpusemdpznxfb.supabase.co'
const SECRET = 'made-up-secret'
const REPORTER = id(1)
const REPORTED = id(2)
const OTHER = id(3)
const GUEST = id(4)
const REPORT = id(50)
const WINE = id(60)
const WINE_2 = id(61)
const AVATAR = `avatars/${REPORTED}/avatar.jpg`
const PHOTO = `wine-photos/${REPORTED}/${WINE}/${id(70)}.jpg`
const PHOTO_2 = `wine-photos/${REPORTED}/${WINE_2}/${id(71)}.jpg`
const SCAN = `ai-scan-uploads/${REPORTED}/scan.jpg`
const CARD = `share-cards/${REPORTED}/card.png`
const GUEST_PHOTO = `wine-photos/${GUEST}/${id(62)}/${id(72)}.jpg`
const REPORTERS = `avatars/${REPORTER}/avatar.jpg`
const ABOUT = [AVATAR, PHOTO]
const ALL = [AVATAR, PHOTO, PHOTO_2, SCAN, CARD]

const db = await PGlite.create()
for (const { name, sql } of schemaFiles()) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}
await db.exec('grant all on storage.objects, storage.buckets to anon, authenticated, service_role')

const one = async <T>(sql: string, params: unknown[] = []) => Object.values((await db.query<Record<string, T>>(sql, params)).rows[0] ?? {})[0] as T
const split = (full: string) => [full.slice(0, full.indexOf('/')), full.slice(full.indexOf('/') + 1)] as const
const address = (full: string) => `${URL_BASE}/storage/v1/object/public/${full}`
const contents = new Map<string, string>()
async function put(full: string, content = `content of ${full}`) {
  const [bucket, path] = split(full)
  await db.query('delete from storage.objects where bucket_id = $1 and name = $2', [bucket, path])
  await db.query(`insert into storage.objects (bucket_id, name, version, metadata, owner_id, created_at, updated_at) values ($1, $2, $3, $4, $5, now() - interval '50 days', now() - interval '50 days')`, [
    bucket, path, randomUUID(), JSON.stringify({ size: content.length }), bucket === 'evidence' ? null : path.split('/')[0],
  ])
  contents.set(full, content)
}
const stored = async (bucket?: string) =>
  (await db.query<{ full: string }>(`select bucket_id || '/' || name as full from storage.objects where $1::text is null or bucket_id = $1 order by 1`, [bucket ?? null])).rows.map((row) => row.full)
const has = async (full: string) => (await stored()).includes(full)
/** What the held copies contain. */
const copies = async () => (await stored('report-holds')).map((full) => contents.get(full)).sort()
const contentOf = (files: string[]) => files.map((full) => `content of ${full}`).sort()
const states = async () => (await db.query<{ state: string }>('select state from private.report_hold_files order by 1')).rows.map((row) => row.state)
interface Hold { report_id: string; reporter_id: string; target_user_id: string; reason: string; note: string; days: number; content: { display_name: string; avatar_url: string; wines: Record<string, unknown>[] } }
const holds = async () =>
  (await db.query<Hold>(`select *, round(extract(epoch from delete_after - now()) / 86400)::int as days from private.report_holds order by report_id`)).rows

type Trouble = 'fails' | 'throws' | 'hangs' | undefined
/** What goes wrong, by step: the name of a database function, or copy, measure, remove <bucket>. */
let trouble: (step: string) => Trouble
let calls: string[] = []
/** A real message can name the file. */
const LEAK = 'SECRETMESSAGE'
async function go<T>(step: string, work: () => Promise<T>): Promise<T | { data: null; error: Error }> {
  calls.push(step)
  const what = trouble(step)
  if (what === 'hangs') return new Promise(() => {})
  if (what === 'throws') throw new Error(LEAK)
  if (what === 'fails') return { data: null, error: new Error(LEAK) }
  return work()
}
let migrated = true
let signedIn = REPORTED
const admin = {
  rpc: (name: string, args: Record<string, unknown>) =>
    go(name, async () => {
      if (!migrated && name.startsWith('report_hold')) return { data: null, error: { code: 'PGRST202', message: 'no such function' } }
      const keys = Object.keys(args)
      await db.exec('set role service_role')
      try {
        return { data: await one(`select public.${name}(${keys.map((key, i) => `${key} => $${i + 1}`)})`, Object.values(args)), error: null }
      } catch (error) {
        return { data: null, error }
      } finally {
        await db.exec('reset role')
      }
    }),
  storage: {
    from: (bucket: string) => ({
      copy: (path: string, to: string, { destinationBucket }: { destinationBucket: string }) =>
        go('copy', async () => {
          const [from, dest] = [`${bucket}/${path}`, `${destinationBucket}/${to}`]
          if (!(await has(from)) || (await has(dest))) return { data: null, error: new Error(LEAK) }
          await db.query(`insert into storage.objects (bucket_id, name, version, metadata) select $1, $2, $3, metadata from storage.objects where bucket_id = $4 and name = $5`, [destinationBucket, to, randomUUID(), bucket, path])
          contents.set(dest, cutShort ? 'cut' : contents.get(from)!)
          return { data: { path: to }, error: null }
        }),
      remove: (paths: string[]) =>
        go(`remove ${bucket}`, async () => {
          assert.ok(paths.length <= 100)
          const { rows } = await db.query('delete from storage.objects where bucket_id = $1 and name = any ($2) returning name', [bucket, paths])
          return { data: rows, error: null }
        }),
      // One level at a time. A folder has no id.
      list: async (folder: string, { limit = 100, offset = 0 } = {}) => {
        const { rows } = await db.query(
          `select split_part(rest, '/', 1) as name, case when bool_or(rest like '%/%') then null else 'id' end as id, '2999-01-01' as created_at
           from (select case when $2 = '' then name else substr(name, length($2) + 2) end as rest from storage.objects where bucket_id = $1 and ($2 = '' or name like $2 || '/%')) o
           group by 1 order by 1 limit $3 offset $4`, [bucket, folder, limit, offset])
        return { data: rows, error: null }
      },
    }),
  },
  auth: {
    getUser: async () => ({ data: { user: { id: signedIn, identities: [] } }, error: null }),
    admin: {
      signOut: async () => ({ error: null }),
      getUserById: (who: string) =>
        go('lookup', async () =>
          (await one('select exists (select 1 from auth.users where id = $1)', [who])) ? { data: { user: { id: who } }, error: null } : { data: { user: null }, error: Object.assign(new Error('User not found'), { status: 404 }) },
        ),
      deleteUser: async (who: string) => {
        calls.push('account')
        if (overtaken) {
          await deletesByHand(who)
          return { error: new Error('Database error deleting user') }
        }
        if (refuses-- > 0 || (await one(`select exists (select 1 from storage.objects where owner_id = $1)`, [who]))) return { error: new Error('Database error deleting user') }
        await db.query('delete from auth.users where id = $1', [who])
        return { error: null }
      },
    },
  },
}
/** A copy is stored shorter than its row says. */
let cutShort = false
/** How often the account API refuses for another reason. */
let refuses = 0
/** Another call deletes the account first, and this one is refused. */
let overtaken = false

const g = globalThis as Record<string, unknown>
const env: Record<string, string> = {
  SUPABASE_URL: URL_BASE, SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}', SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_test"}', PUSH_DISPATCH_SECRET: SECRET, POSTHOG_KEY: 'phc_test',
}
let handler: Handler
g.Deno = { env: { get: (key: string) => env[key] }, serve: (fn: Handler) => (handler = fn) }
g.__createClient = () => admin
const server = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
  plugins: [{
    name: 'fakes', enforce: 'pre',
    transform: (code, file) => file.includes('/supabase/functions/')
      ? code.replace(/import \{ createClient[^}]*\} from 'https:\/\/esm\.sh[^']+'/, 'const createClient = (...args) => globalThis.__createClient(...args)')
      : undefined,
  }],
})
const load = async (name: string) => (await server.ssrLoadModule(`/supabase/functions/${name}/index.ts`), handler)
const deletion = await load('delete-account')
const daily = await load('clean-scan-uploads')

/** Everything logged, answered or sent to PostHog. */
let said: string[] = []
/** What was sent to PostHog. */
let reports: string[] = []
const real = { fetch: globalThis.fetch, log: console.log, warn: console.warn, error: console.error }
test.before(() => {
  for (const name of ['log', 'warn', 'error'] as const) console[name] = (...args: unknown[]) => void said.push(args.map(String).join(' '))
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const full = /\/storage\/v1\/object\/(report-holds\/.+)$/.exec(String(url))?.[1]
    if (full) {
      const answer = await go('measure', async () => {
        assert.equal(new Headers(init?.headers).get('range'), 'bytes=0-0')
        const content = contents.get(full)
        return (await has(full)) ? new Response(content![0], { status: 206, headers: { 'content-range': `bytes 0-0/${content!.length}` } }) : new Response('{}', { status: 400 })
      })
      return answer instanceof Response ? answer : new Response('{}', { status: 500 })
    }
    said.push(String(init?.body))
    reports.push(String(init?.body))
    if (trouble('posthog') === 'hangs') return new Promise(() => {})
    return new Response('{}')
  }) as typeof fetch
})
test.after(async () => {
  Object.assign(console, { log: real.log, warn: real.warn, error: real.error })
  globalThis.fetch = real.fetch
  await server.close()
  await db.close()
})

async function call(fn: Handler) {
  said = []
  reports = []
  calls = []
  const response = await fn(new Request(URL_BASE, { method: 'POST', headers: { Authorization: 'Bearer x', 'x-push-dispatch-secret': SECRET }, body: '{"confirm":"DELETE"}' }))
  const text = await response.text()
  for (const out of [text, ...said]) {
    assert.doesNotMatch(out, /SECRET(NAME|NOTE|WINE|PLACE|MESSAGE)|\.jpg|\.png/, 'no name, note or path gets out')
    for (const who of [REPORTER, REPORTED, GUEST, WINE, REPORT]) assert.ok(!out.includes(who), 'no id gets out')
  }
  return { status: response.status, body: JSON.parse(text) as Record<string, unknown> }
}
/** In the app. It always succeeds. */
async function deletes(who: string) {
  signedIn = who
  assert.deepEqual(await call(deletion), { status: 200, body: { ok: true } })
  assert.equal(await one('select exists (select 1 from auth.users where id = $1)', [who]), false, 'the account is gone')
}
const runDaily = async (status = 200) => assert.equal((await call(daily)).status, status)
/** As Supabase's dashboard does it, or a hand in SQL. */
const deletesByHand = (who: string) => db.query('delete from auth.users where id = $1', [who])
const later = (days: number) => db.query(`update private.report_hold_files set left_at = left_at - make_interval(days => $1)`, [days])
const ends = () => db.query('update private.report_holds set delete_after = now()')
const snapshot = () => one<string>(`select jsonb_build_array((select jsonb_agg(to_jsonb(h) order by report_id) from private.report_holds h),
  (select jsonb_agg(to_jsonb(f) - 'tried_at' order by held_as) from private.report_hold_files f), (select jsonb_agg(to_jsonb(o) order by id) from storage.objects o))::text`)

async function setUp({ wine = WINE as string | null, report = true } = {}) {
  trouble = () => undefined
  cutShort = false
  refuses = 0
  overtaken = false
  migrated = true
  contents.clear()
  await db.exec('delete from public.user_reports; delete from auth.users; delete from storage.objects; delete from private.report_holds; delete from private.report_hold_files; delete from private.guest_photo_moves;')
  for (const who of [REPORTER, REPORTED, OTHER, GUEST]) await db.query('insert into auth.users (id, email, is_anonymous) values ($1, $2, $3)', [who, `${who}@example.com`, who === GUEST])
  await db.query(`update public.profiles set display_name = 'SECRETNAME', avatar_url = $2 where id = $1`, [REPORTED, `${address(AVATAR)}?v=1`])
  for (const [n, photo] of [[WINE, PHOTO], [WINE_2, PHOTO_2]]) {
    await db.query(`insert into public.wines (id, user_id, name, winery, type, rating, price, status, added_at, notes, purchased_at, photo_urls) values ($1, $2, $3, 'Winery', 'Red', 8, 40, 'tried', 1, 'SECRETNOTE', 'SECRETPLACE', $4)`, [n, REPORTED, `SECRETWINE ${n}`, [address(photo!)]])
  }
  if (report) await db.query(`insert into public.user_reports (id, reporter_id, target_user_id, wine_id, reason, note) values ($1, $2, $3, $4, 'hate', 'SECRETNOTE why')`, [REPORT, REPORTER, REPORTED, wine])
  for (const full of [...ALL, REPORTERS]) await put(full)
}

test('the reporter deletes: the report and what it is about are held, and the other person’s files stay', async () => {
  await setUp()
  await deletes(REPORTER)
  const [hold, ...more] = await holds()
  assert.equal(more.length, 0)
  assert.deepEqual([hold!.report_id, hold!.reporter_id, hold!.target_user_id, hold!.reason, hold!.note, hold!.days], [REPORT, REPORTER, REPORTED, 'hate', 'SECRETNOTE why', 90])
  assert.deepEqual(hold!.content, {
    display_name: 'SECRETNAME', avatar_url: `${address(AVATAR)}?v=1`,
    wines: [{ id: WINE, name: `SECRETWINE ${WINE}`, winery: 'Winery', notes: 'SECRETNOTE', place: 'SECRETPLACE', photo_urls: [address(PHOTO)] }],
  }, 'the reported wine and the profile, nothing else')
  assert.deepEqual(await copies(), contentOf(ABOUT))
  assert.deepEqual(await states(), ['held', 'held'])
  for (const full of ALL) assert.ok(await has(full), 'the original stays')
  assert.ok(!(await has(REPORTERS)))
  assert.deepEqual(reports, [])
})

test('the reported person deletes: it is held, and every file of theirs goes, each only after its copy is measured', async () => {
  await setUp()
  await deletes(REPORTED)
  assert.equal((await holds()).length, 1)
  assert.deepEqual(await copies(), contentOf(ABOUT))
  assert.deepEqual((await stored()).filter((full) => !full.startsWith('report-holds/')), [REPORTERS])
  assert.ok(calls.lastIndexOf('measure') < calls.findIndex((step) => step.startsWith('remove')))
})

test('a report about an account holds the same fields for all its wines', async () => {
  await setUp({ wine: null })
  await deletes(REPORTED)
  const [{ content }] = await holds() as [Hold]
  assert.deepEqual(content.wines.map((wine) => wine.id), [WINE, WINE_2])
  assert.deepEqual(Object.keys(content.wines[0]!).sort(), ['id', 'name', 'notes', 'photo_urls', 'place', 'winery'])
  assert.deepEqual(await copies(), contentOf([...ABOUT, PHOTO_2]))
})

test('both delete: one hold, and the second deletion doesn’t move its date or its content', async () => {
  for (const [first, second] of [[REPORTER, REPORTED], [REPORTED, REPORTER]] as const) {
    await setUp()
    await deletes(first)
    await db.query(`update private.report_holds set delete_after = now() + interval '30 days'`)
    const before = await one<string>('select to_jsonb(h)::text from private.report_holds h')
    await deletes(second)
    assert.equal(await one('select to_jsonb(h)::text from private.report_holds h'), before)
    assert.equal((await holds()).length, 1)
    assert.deepEqual(await copies(), contentOf(ABOUT))
    assert.deepEqual((await stored()).filter((full) => !full.startsWith('report-holds/')), [])
  }
})

test('copies fail: both deletions succeed, the files wait without an owner, and the daily job finishes', async () => {
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTER)
  assert.deepEqual(await states(), ['waiting', 'waiting'])
  await runDaily()
  assert.match(reports.join(), /"waiting":2/, 'reported as a count')
  await deletes(REPORTED)
  assert.deepEqual(await stored(), [...ABOUT].sort(), 'only what still has to be copied')
  assert.equal(await one('select count(*)::int from storage.objects where owner is not null or owner_id is not null'), 0)
  await runDaily()
  assert.deepEqual(await stored(), [...ABOUT].sort())
  trouble = () => undefined
  await runDaily()
  assert.deepEqual(await copies(), contentOf(ABOUT))
  assert.deepEqual(await stored(), await stored('report-holds'), 'held, so the originals went')
  const all = await snapshot()
  await runDaily()
  assert.equal(await snapshot(), all, 'a second run changes nothing')
})

test('a copy that is cut short doesn’t count, and its original stays', async () => {
  await setUp()
  cutShort = true
  await deletes(REPORTED)
  for (const full of ABOUT) assert.ok(await has(full))
  assert.deepEqual(await states(), ['waiting', 'waiting'])
})

test('still not copied after 7 days: the original goes, and the record stays until its date', async () => {
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTED)
  await runDaily()
  await later(6)
  await runDaily()
  for (const full of ABOUT) assert.ok(await has(full), '6 days')
  await later(2)
  await runDaily()
  assert.deepEqual(await stored(), [REPORTERS])
  assert.deepEqual(await states(), ['lost', 'lost'])
  assert.equal((await holds()).length, 1)
})

test('the 7 days only count once an account is gone: the original of someone who is still here never goes', async () => {
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTER)
  await runDaily()
  await later(30)
  await runDaily()
  assert.deepEqual(await states(), ['waiting', 'waiting'])
  await ends()
  await runDaily()
  assert.deepEqual(await holds(), [])
  for (const full of ALL) assert.ok(await has(full))
})

test('an account deleted from the dashboard: the record is saved, and a report Matt deletes by hand isn’t', async () => {
  await setUp()
  await db.query('delete from public.user_reports')
  assert.deepEqual(await holds(), [])
  for (const who of [REPORTER, REPORTED]) {
    await setUp()
    await deletesByHand(who)
    const [hold] = await holds()
    assert.deepEqual([hold!.report_id, hold!.note, hold!.days], [REPORT, 'SECRETNOTE why', 90])
    assert.deepEqual(await stored('report-holds'), [], 'no files')
  }
  // What docs/REPORTS.md says to run first keeps all of it: the daily job copies, and the answer goes to 0.
  await setUp()
  const first = async () => {
    await db.query('select public.report_hold_save($1)', [REPORTED])
    return one<number>('select jsonb_array_length(public.report_hold_start($1))', [REPORTED])
  }
  assert.equal(await first(), 2)
  await runDaily()
  assert.equal(await first(), 0)
  for (const full of ALL) assert.ok(await has(full))
  await deletesByHand(REPORTED)
  assert.equal((await holds())[0]!.content.wines.length, 1)
  assert.deepEqual(await copies(), contentOf(ABOUT))
  // The reporter is deleted from the dashboard, and then the reported person deletes in the app: now the files are held too.
  await setUp()
  await deletesByHand(REPORTER)
  assert.equal((await holds())[0]!.content.wines.length, 1)
  await deletes(REPORTED)
  assert.deepEqual(await copies(), contentOf(ABOUT))
})

test('whatever goes wrong while saving a report, an account can still be deleted from the dashboard', async () => {
  await setUp()
  await db.exec('alter table private.report_holds rename to gone')
  try {
    await deletesByHand(REPORTED)
  } finally {
    await db.exec('alter table private.gone rename to report_holds')
  }
  assert.equal(await one('select count(*)::int from auth.users where id = $1', [REPORTED]), 0)
  assert.deepEqual(await holds(), [])
})

/** Runs a deletion on a clock that only this moves, and says how many milliseconds it took. */
async function timed(t: TestContext, who: string): Promise<number> {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const start = Date.now()
  let took: number | undefined
  const done = deletes(who).then(() => (took = Date.now() - start))
  done.catch(() => (took = -1))
  for (let i = 0; took === undefined && i < 400; i++) {
    // Whatever isn't waiting for the clock gets to finish first.
    for (let n = 0; n < 40; n++) await new Promise((resolve) => setImmediate(resolve))
    if (took === undefined) t.mock.timers.tick(100)
  }
  t.mock.timers.reset()
  await done
  return took!
}

for (const how of ['fails', 'throws', 'hangs'] as const) {
  for (const which of ['report_hold_save', 'report_hold_start', 'copy', 'measure', 'report_hold_confirm', 'every one of them']) {
    test(`${which} ${how}: the account is deleted all the same, within 15 seconds more`, async (t) => {
      for (const who of [REPORTED, REPORTER]) {
        await setUp()
        // Sending the error report hangs as well.
        trouble = (step) => (step === 'posthog' ? 'hangs' : step === which || (which === 'every one of them' && /^(report_hold|copy|measure)/.test(step)) ? how : undefined)
        const took = await timed(t, who)
        // The database can wait 1 second more, for a lock, while the account goes.
        assert.ok(took >= 0 && took <= 14_000, `${took} ms`)
        // The trigger saves the report even when delete-account couldn't.
        assert.equal((await holds()).length, 1)
        const mine = (await stored()).filter((full) => full.includes(`/${who}/`) && !full.startsWith('report-holds/'))
        const waits = who === REPORTED && ['copy', 'measure'].includes(which)
        assert.deepEqual(mine, waits ? [...ABOUT].sort() : [], waits ? 'kept until they are copied' : 'the files go as today')
        if (which.startsWith('report_hold') || which === 'every one of them') assert.match(reports.join(), /Report hold not finished: (record|list|confirm)/)
      }
      // And the next day it is put right, as far as a copy or an original is left.
      trouble = () => undefined
      await runDaily()
      assert.ok(!(await states()).includes('waiting'))
    })
  }
}

test('a copy that was made but not written down is found the next day, also with its original gone', async () => {
  await setUp()
  trouble = (step) => (step === 'report_hold_confirm' ? 'fails' : undefined)
  await deletes(REPORTED)
  assert.ok(!(await has(PHOTO)))
  trouble = () => undefined
  await runDaily()
  assert.deepEqual(await states(), ['held', 'held'])
  assert.deepEqual(await copies(), contentOf(ABOUT))
})

test('the account API refuses while files are left: they go too, and it is asked once more', async () => {
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  refuses = 1
  await deletes(REPORTED)
  assert.deepEqual(await stored(), [REPORTERS])
  assert.equal(calls.filter((step) => step === 'account').length, 2)
})

test('an account that couldn’t be deleted after all keeps its files, and a second try starts the 90 days again', async () => {
  await setUp()
  refuses = 1
  signedIn = REPORTER
  assert.equal((await call(deletion)).status, 500)
  await db.query(`update private.report_holds set delete_after = now() + interval '5 days'`)
  await runDaily()
  for (const full of ALL) assert.ok(await has(full))
  await deletes(REPORTER)
  assert.equal((await holds())[0]!.days, 90)
  assert.deepEqual(await copies(), contentOf(ABOUT), 'nothing is copied twice')
})

test('no report, or no migration yet: the deletion and the daily job do what they did before', async () => {
  await setUp({ report: false })
  await deletes(REPORTED)
  const plain = ['report_hold_save', 'remove avatars', 'remove wine-photos', 'remove wine-photos', 'remove ai-scan-uploads', 'remove share-cards', 'account', 'guest_photo_cleanup']
  assert.deepEqual(calls, plain)
  assert.deepEqual(await holds(), [])
  assert.deepEqual(await stored(), [REPORTERS])

  await setUp()
  migrated = false
  await deletes(REPORTED)
  assert.deepEqual(calls, plain)
  assert.deepEqual(reports, [])
  const { status, body } = await call(daily)
  assert.deepEqual([status, body], [200, { ok: true, checked: 0, deleted: 0, guestPhotos: 0 }])
  assert.deepEqual(calls.filter((step) => step.startsWith('report_hold')), ['report_hold_start'])
})

test('more files than a page, some of which stay: exactly those stay', async () => {
  await setUp({ wine: null })
  const shown = Array.from({ length: 130 }, (_, n) => `wine-photos/${REPORTED}/${WINE}/${id(1000 + 2 * n)}.jpg`)
  const unnamed = Array.from({ length: 130 }, (_, n) => `wine-photos/${REPORTED}/${WINE}/${id(1001 + 2 * n)}.jpg`)
  // And more wines than a page, each with a folder of its own.
  const folders = Array.from({ length: 130 }, (_, n) => `wine-photos/${REPORTED}/${id(2000 + n)}/${id(1)}.jpg`)
  for (const full of [...shown, ...unnamed, ...folders]) await put(full)
  const kept = [...shown, ...folders.filter((_, n) => n % 3 > 0)]
  await db.query('update public.wines set photo_urls = $2 where id = $1', [WINE, kept.map(address)])
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTED)
  assert.deepEqual(await stored(), [...kept, AVATAR, PHOTO_2, REPORTERS].sort())
  trouble = () => undefined
  await runDaily()
  await runDaily()
  assert.deepEqual((await stored()).filter((full) => !full.startsWith('report-holds/')), [REPORTERS])
  assert.equal((await copies()).length, kept.length + 2)
})

test('after its date a hold goes with its files; one kept for the law stays, and so does all evidence', async () => {
  await setUp()
  await db.query(`insert into public.user_reports (id, reporter_id, target_user_id, wine_id, reason) values ($1, $2, $3, $4, 'sexual')`, [id(51), OTHER, REPORTED, WINE_2])
  const evidence = [`evidence/${REPORT}/files/a.jpg`, `evidence/${REPORTED}/b.jpg`]
  for (const full of evidence) await put(full)
  await deletes(REPORTED)
  assert.deepEqual(await copies(), contentOf([AVATAR, PHOTO, PHOTO_2]))
  await db.query(`update private.report_holds set delete_after = now() + interval '1 minute'`)
  await runDaily()
  assert.deepEqual(await copies(), contentOf([AVATAR, PHOTO, PHOTO_2]))
  assert.equal((await holds()).length, 2)

  await ends()
  await db.query('update private.report_holds set legal = true where report_id = $1', [id(51)])
  trouble = (step) => (step === 'remove report-holds' ? 'fails' : undefined)
  await runDaily(500)
  assert.match(reports.join(), /report holds: copies/)
  assert.equal((await holds()).length, 2, 'a file that couldn’t be deleted keeps its row')
  trouble = () => undefined
  await runDaily()
  assert.deepEqual((await holds()).map((hold) => hold.report_id), [id(51)])
  assert.deepEqual(await copies(), contentOf([AVATAR, PHOTO_2]), 'the profile photo belongs to both')
  // Nothing left to delete for it doesn't end it either.
  await db.query(`update private.report_holds set files = '{}'`)
  await runDaily()
  assert.deepEqual((await holds()).map((hold) => hold.report_id), [id(51)])
  assert.deepEqual(await stored('evidence'), evidence.sort())
})

test('a hold ended while files still wait: the originals go first, then the row', async () => {
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTED)
  await ends()
  trouble = (step) => (step === 'copy' || step === 'remove avatars' ? 'fails' : undefined)
  await runDaily(500)
  assert.equal((await holds()).length, 1)
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await runDaily()
  assert.deepEqual([await holds(), await stored()], [[], [REPORTERS]])
})

test('a hold kept for the law goes on waiting for its files, past the 7 days and its date', async () => {
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTED)
  await runDaily()
  await db.query('update private.report_holds set legal = true, delete_after = now()')
  await later(30)
  await runDaily()
  assert.deepEqual(await states(), ['waiting', 'waiting'])
  for (const full of ABOUT) assert.ok(await has(full))
})

const report = (n: number, from: string, wine: string | null, about = REPORTED) =>
  db.query(`insert into public.user_reports (id, reporter_id, target_user_id, wine_id, reason) values ($1, $2, $3, $4, 'other')`, [id(n), from, about, wine])
const heldFiles = async () => (await db.query<{ files: string[] }>('select files from private.report_holds order by report_id')).rows.map((row) => row.files)

test('a file that was replaced between two holds: its original waits for both versions', async () => {
  await setUp()
  await report(51, OTHER, WINE)
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTER)
  await put(AVATAR, 'a new photo')
  await deletes(REPORTED)
  const versions = (await db.query<{ held_as: string }>('select held_as from private.report_hold_files where path = $1 order by size desc', [split(AVATAR)[1]])).rows
  assert.equal(versions.length, 2)
  await db.query(`update private.report_hold_files set state = 'held' where held_as = $1`, [versions[0]!.held_as])
  await runDaily()
  assert.ok(await has(AVATAR))
  trouble = () => undefined
  await runDaily()
  assert.deepEqual((await stored()).filter((full) => !full.startsWith('report-holds/')), [])
})

test('many reports about the same content: each file is copied once, and stays until the last of them ends', async () => {
  await setUp()
  for (let n = 100; n < 140; n++) await report(n, OTHER, WINE)
  await deletes(REPORTED)
  assert.equal(calls.filter((step) => step === 'copy').length, 2)
  assert.deepEqual(await copies(), contentOf(ABOUT))
  const files = await heldFiles()
  assert.equal(files.length, 41)
  for (const names of files) assert.deepEqual(names.map((name) => `report-holds/${name}`), await stored('report-holds'))
  await db.query('update private.report_holds set delete_after = now() where report_id <> $1', [REPORT])
  await runDaily()
  assert.deepEqual((await holds()).map((hold) => hold.report_id), [REPORT])
  assert.deepEqual(await copies(), contentOf(ABOUT))
  await ends()
  await runDaily()
  assert.deepEqual([await holds(), await stored('report-holds'), await states()], [[], [], []])
})

test('the reports are saved in a call of their own, before any photo is looked up', async () => {
  await setUp()
  let saved = -1
  trouble = (step) => (step === 'report_hold_start' ? 'fails' : undefined)
  const look = admin.rpc
  admin.rpc = async (name, args) => {
    if (name === 'report_hold_start') saved = (await holds())[0]?.content.wines.length ?? 0
    return look(name, args)
  }
  try {
    await deletes(REPORTED)
  } finally {
    admin.rpc = look
  }
  assert.equal(saved, 1)
  assert.equal((await holds())[0]!.content.wines.length, 1)
  assert.match(reports.join(), /Report hold not finished: list/)
})

test('the reported wine is gone before either account: the record, the name and the profile photo are held, and no other wine', async () => {
  // From the dashboard, the reported account's name goes with it.
  for (const [how, name] of [[() => deletes(REPORTER), 'SECRETNAME'], [() => deletes(REPORTED), 'SECRETNAME'], [() => deletesByHand(REPORTER), 'SECRETNAME'], [() => deletesByHand(REPORTED), null]] as const) {
    await setUp()
    await db.query('delete from public.wines where id = $1', [WINE])
    await how()
    const [hold] = await holds()
    assert.deepEqual([hold!.report_id, hold!.content.display_name, hold!.content.wines], [REPORT, name, []])
  }
  await setUp()
  await db.query('delete from public.wines where id = $1', [WINE])
  await deletes(REPORTED)
  assert.deepEqual(await copies(), contentOf([AVATAR]))
})

test('a report that names a wine of someone else holds nothing of that wine', async () => {
  await setUp()
  await db.query(`insert into public.wines (id, user_id, name, type, rating, status, added_at, notes) values ($1, $2, 'x', 'Red', 8, 'tried', 1, 'SECRETNOTE')`, [id(64), OTHER])
  await report(51, REPORTER, id(64))
  await deletes(REPORTER)
  const [, hold] = await holds()
  assert.deepEqual([hold!.report_id, hold!.content.wines], [id(51), []])
})

test('the server gives each report its ID: one that comes with the ID of a held report is saved under a new one, and that hold keeps its date', async () => {
  await setUp()
  await deletes(REPORTER)
  await db.query(`update private.report_holds set delete_after = now() + interval '5 days'`)
  const asApp = async (sent: Record<string, unknown>) => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ sub: OTHER })}', false); set role authenticated;`)
    try {
      const keys = Object.keys(sent)
      await db.query(`insert into public.user_reports (${keys.join()}) values (${keys.map((_, n) => `$${n + 1}`).join()})`, Object.values(sent))
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`)
    }
  }
  // As reportsDb.ts sends it, and with an ID.
  const sent = { reporter_id: OTHER, target_user_id: REPORTED, wine_id: WINE, reason: 'spam', note: '' }
  await asApp(sent)
  await asApp({ id: REPORT, ...sent })
  assert.equal(await one('select count(*)::int from public.user_reports where id <> $1', [REPORT]), 2)
  await deletes(OTHER)
  assert.equal((await holds()).length, 3)
  assert.deepEqual((await holds()).map((hold) => hold.days).sort(), [5, 90, 90].sort())
  // Put in by hand, where the ID is taken as it is: still not the same report.
  await report(50, GUEST, WINE)
  await deletes(GUEST)
  const [hold] = await holds()
  assert.deepEqual([hold!.report_id, hold!.reporter_id, hold!.days], [REPORT, REPORTER, 5])
})

test('one wait for a lock per deletion, and a cancelled statement doesn’t stop it', async () => {
  // Stands in for a hold that another session has locked: counts the tries, and those that could wait a second.
  await db.exec(`
    create sequence public.tries; create sequence public.waits;
    create function public.locked() returns trigger language plpgsql as $$ begin
      perform nextval('public.tries');
      if current_setting('lock_timeout') = '1s' then perform nextval('public.waits'); end if;
      if current_setting('test.only', true) in ('', new.report_id::text) then
        raise exception using errcode = current_setting('test.code'), message = 'stopped';
      end if;
      return new;
    end $$;
    create trigger locked before insert on private.report_holds for each row execute function public.locked();`)
  const counts = async () => [await one('select last_value::int - 1 from public.tries'), await one('select last_value::int - 1 from public.waits')]
  const run = async (code: string, only = '') => {
    await setUp()
    for (let n = 100; n < 111; n++) await report(n, OTHER, WINE)
    await db.exec(`select setval('public.tries', 1), setval('public.waits', 1), set_config('test.code', '${code}', false), set_config('test.only', '${only}', false)`)
    await deletesByHand(REPORTED)
    assert.equal(await one('select count(*)::int from auth.users where id = $1', [REPORTED]), 0)
    return [...(await counts()), (await holds()).length]
  }
  try {
    assert.deepEqual(await run('55P03'), [12, 1, 0], 'locked: one wait, and the others are tried without one')
    const [first] = (await db.query<{ id: string }>('select $1::text as id', [REPORT])).rows
    assert.deepEqual(await run('55P03', first!.id), [12, 1, 11], 'the ones that aren’t locked are saved')
    assert.deepEqual(await run('57014'), [1, 1, 0], 'cancelled: the others are passed over')
  } finally {
    await db.exec('drop trigger locked on private.report_holds; drop function public.locked(); drop sequence public.tries; drop sequence public.waits;')
  }
  await setUp()
  await deletesByHand(REPORTED)
  assert.equal((await holds()).length, 1, 'the next deletion saves as usual')
})

test('only the deleted account’s own files lose their owner, and they are copied first', async () => {
  await setUp()
  // The reported wine shows a photo in the folder of the reporter, who stays.
  const theirs = `wine-photos/${REPORTER}/${id(62)}/${id(73)}.jpg`
  await put(theirs)
  await db.query('update public.wines set photo_urls = $2 where id = $1', [WINE, [address(PHOTO), address(theirs)]])
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTED)
  const owner = (full: string) => one('select owner_id from storage.objects where bucket_id = $1 and name = $2', [...split(full)])
  assert.deepEqual([await owner(theirs), await owner(PHOTO), await owner(AVATAR)], [REPORTER, null, null])
  // And its own are the first to be copied.
  await setUp()
  await put(theirs)
  await db.query('update public.wines set photo_urls = $2 where id = $1', [WINE, [address(PHOTO), address(theirs)]])
  await db.query('select public.report_hold_save($1)', [REPORTED])
  const files = await one<{ path: string }[]>('select public.report_hold_start($1)', [REPORTED])
  assert.deepEqual(files.map((file) => file.path.split('/')[0]), [REPORTED, REPORTED, REPORTER])
  // Also when there are more than one run takes.
  await setUp()
  const many = Array.from({ length: 501 }, (_, n) => `wine-photos/${REPORTER}/${id(62)}/${id(3000 + n)}.jpg`)
  for (const full of many) await put(full)
  await db.query('update public.wines set photo_urls = $2 where id = $1', [WINE, [...many, PHOTO].map(address)])
  await db.query('select public.report_hold_save($1)', [REPORTED])
  const batch = await one<{ path: string }[]>('select public.report_hold_start($1)', [REPORTED])
  assert.equal(batch.length, 500)
  assert.deepEqual(batch.slice(0, 2).map((file) => file.path.split('/')[0]), [REPORTED, REPORTED])
})

test('a hold kept for the law keeps its date at a deletion', async () => {
  await setUp()
  await db.query('select public.report_hold_save($1)', [REPORTED])
  await db.query(`update private.report_holds set legal = true, delete_after = now() + interval '300 days'`)
  await deletes(REPORTED)
  assert.equal((await holds())[0]!.days, 300)
})

test('the photos are looked up once, at the first deletion', async () => {
  await setUp()
  await deletes(REPORTER)
  const before = await heldFiles()
  await put(AVATAR, 'a new photo')
  await deletes(REPORTED)
  assert.deepEqual(await heldFiles(), before)
  assert.deepEqual(await copies(), contentOf(ABOUT))
})

test('nothing is copied for a hold that has ended, and a copy that comes in after it is gone is deleted', async () => {
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTER)
  const [files] = await heldFiles()
  await ends()
  trouble = () => undefined
  await runDaily()
  assert.ok(!calls.includes('copy'))
  assert.deepEqual([await holds(), await states()], [[], []])
  await put(`report-holds/${files![0]}`)
  await runDaily()
  assert.deepEqual(await stored('report-holds'), [])
  for (const full of ALL) assert.ok(await has(full))
})

test('another call deleted the account first: the files that wait stay, and are copied the next day', async (t) => {
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  overtaken = true
  signedIn = REPORTED
  assert.equal((await call(deletion)).status, 500)
  assert.deepEqual(await stored(), [...ABOUT, REPORTERS].sort())
  trouble = () => undefined
  await runDaily()
  assert.deepEqual(await copies(), contentOf(ABOUT))
  // No answer to whether it still exists: the deletion comes first.
  await setUp()
  trouble = (step) => (step === 'copy' ? 'fails' : step === 'lookup' ? 'hangs' : undefined)
  refuses = 1
  assert.ok((await timed(t, REPORTED)) <= 15_000)
  assert.deepEqual(await stored(), [REPORTERS])
})

test('the daily job never hangs or breaks the rest, whatever step fails', async () => {
  for (const step of ['report_hold_start', 'report_hold_confirm', 'report_hold_due', 'remove wine-photos', 'report_hold_end']) {
    await setUp()
    trouble = (what) => (what === 'copy' ? 'fails' : undefined)
    await deletes(REPORTED)
    trouble = (what) => (what === step ? 'throws' : undefined)
    const { status, body } = await call(daily)
    assert.deepEqual([status, body.failed, body.checked], [500, 1, 0], step)
    trouble = () => undefined
    await runDaily()
    assert.deepEqual(await copies(), contentOf(ABOUT), step)
    assert.deepEqual((await stored()).filter((full) => !full.startsWith('report-holds/')), [REPORTERS], step)
  }
})

/** As the app's hand-in leaves it, 40 days ago. */
const move = (guest: string, account: string) =>
  db.query(
    `insert into private.guest_photo_moves (guest_id, account_id, ticket_hash, created_at, expires_at, handed_in_at, copied_at)
     select $1::uuid, $2::uuid, sha256($1::text::bytea), t, t, t, t from (select now() - interval '40 days' as t) at`, [guest, account])

/** The guest's wine went to the reported account, whose wine still shows the photo in the guest's folder. */
async function guestMoved() {
  await setUp()
  await put(GUEST_PHOTO)
  await db.query('update public.wines set photo_urls = $2 where id = $1', [WINE, [address(GUEST_PHOTO)]])
  await move(GUEST, REPORTED)
}

test('a photo in a guest’s folder is held too, and stays there until it is', async () => {
  for (const first of [REPORTED, REPORTER]) {
    await guestMoved()
    trouble = (step) => (step === 'copy' ? 'fails' : undefined)
    await deletes(first)
    await runDaily()
    assert.ok(await has(GUEST_PHOTO), 'after the first deletion')
    await deletes(first === REPORTED ? REPORTER : REPORTED)
    await runDaily()
    assert.ok(await has(GUEST_PHOTO), 'after both')
    trouble = () => undefined
    await runDaily()
    await runDaily()
    assert.ok(!(await has(GUEST_PHOTO)), 'once held, the clean-up goes on')
    assert.deepEqual(await copies(), contentOf([AVATAR, GUEST_PHOTO]))
  }
  await guestMoved()
  await deletes(REPORTED)
  assert.ok(!(await has(GUEST_PHOTO)), 'held at once, so it goes at once')
  assert.deepEqual(await copies(), contentOf([AVATAR, GUEST_PHOTO]))
  // 7 days on it isn't waited for any more.
  await guestMoved()
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTED)
  await runDaily()
  await later(8)
  await runDaily()
  await runDaily()
  assert.ok(!(await has(GUEST_PHOTO)))
})

test('the clean-up leaves a file that another guest’s reported wine or account shows', async () => {
  const cleaned = async () => ((await one<{ files: string[] }>('select public.guest_photo_cleanup()')).files)
  for (const [target, wine] of [[OTHER, id(63)], [id(5), null]] as const) {
    await setUp({ report: false })
    await put(GUEST_PHOTO)
    // Two guests whose wines went to the same account. The second one's wine shows the first one's photo.
    await db.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id(5)])
    await db.query(`insert into public.wines (id, user_id, name, type, rating, status, added_at, photo_urls) values ($1, $2, 'x', 'Red', 8, 'tried', 1, $3)`, [id(63), id(5), [address(GUEST_PHOTO)]])
    for (const guest of [GUEST, id(5)]) await move(guest, REPORTED)
    assert.deepEqual(await cleaned(), [split(GUEST_PHOTO)[1]], 'without a report it goes')
    await db.query(`insert into public.user_reports (reporter_id, target_user_id, wine_id, reason) values ($1, $2, $3, 'other')`, [REPORTER, target, wine])
    assert.deepEqual(await cleaned(), [])
  }
})

test('the leftover guest clean-up passes over a guest whose photo still waits', async () => {
  await guestMoved()
  const looksAt = async () => Object.keys((await one<{ kept: object }>('select public.leftover_guests()')).kept).length > 0
  trouble = (step) => (step === 'copy' ? 'fails' : undefined)
  await deletes(REPORTER)
  assert.equal(await looksAt(), false)
  trouble = () => undefined
  await runDaily()
  assert.equal(await looksAt(), true)
})

test('app users can’t read or write a hold, its files or its functions', async () => {
  await setUp()
  await deletes(REPORTER)
  for (const [role, who] of [['anon', null], ['authenticated', REPORTED]] as const) {
    await db.exec(`select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who }) : ''}', false); set role ${role};`)
    try {
      for (const table of ['report_holds', 'report_hold_files']) {
        for (const sql of [`select * from private.${table}`, `delete from private.${table}`, `insert into private.${table} default values`]) await assert.rejects(db.query(sql), /permission denied/, sql)
      }
      for (const fn of [`report_hold_save('${REPORTED}')`, 'report_hold_start()', `report_hold_confirm('{}')`, 'report_hold_due()', 'report_hold_end()']) await assert.rejects(db.query(`select public.${fn}`), /permission denied/, fn)
      assert.equal((await db.query(`select 1 from storage.objects where bucket_id = 'report-holds'`)).rows.length, 0)
      await assert.rejects(db.query(`insert into storage.objects (bucket_id, name) values ('report-holds', $1)`, [`${REPORTED}/x.jpg`]), /row-level security/)
      assert.equal((await db.query(`update storage.objects set name = name where bucket_id = 'report-holds' returning 1`)).rows.length, 0)
      assert.equal((await db.query(`delete from storage.objects where bucket_id = 'report-holds' returning 1`)).rows.length, 0)
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`)
    }
  }
  assert.equal(await one(`select public from storage.buckets where id = 'report-holds'`), false)
})

test('the migration: its check as it stands, running it twice, what it changes, and the undo', async () => {
  const check = /\/\*\n([\s\S]*?)\*\//.exec(SQL)![1]!
  const fresh = await PGlite.create()
  for (const { name, sql } of schemaFiles(MIGRATION)) if (name !== MIGRATION) await fresh.exec(sql)
  const state = async () => {
    await fresh.exec('begin read only')
    const { rows } = await fresh.query(check)
    await fresh.exec('commit')
    return rows[0]
  }
  const rules = async () => new Map((await fresh.query<{ kind: string; name: string }>(RULES_SQL)).rows.map((row) => [`${row.kind} ${row.name}`, JSON.stringify(row)]))
  const before = await rules()
  const old = { ready: true, private: null, tables: 0, columns: 0, functions: 0, triggers: 0, replaced: 0, open_to_app_users: 0, without_empty_path: 0, tables_open: 0, policies: 0 }
  assert.deepEqual(await state(), old)
  await fresh.exec(SQL)
  assert.deepEqual(await state(), { ...old, private: true, tables: 2, columns: 1, functions: 5, triggers: 3, replaced: 2 })
  const applied = await rules()
  assert.deepEqual([...before].filter(([name, is]) => applied.get(name) !== is).map(([name]) => name), ['function guest_photo_cleanup(uuid,integer)', 'function leftover_guests(uuid,integer)'])
  await fresh.exec(SQL)
  assert.deepEqual(await rules(), applied)
  const part = (file: string, name: string) => {
    const sql = readFileSync(`${DIR}/${file}`, 'utf8')
    const start = sql.indexOf(`create or replace function ${name}`)
    return sql.slice(start, sql.indexOf('\n$$;', start) + 4)
  }
  await fresh.exec(part('20270117_guest_photos_kept_for_reports.sql', 'public.guest_photo_cleanup'))
  await fresh.exec(part('20270114_leftover_guests.sql', 'public.leftover_guests'))
  await fresh.exec(undoOf(MIGRATION))
  const undone = await rules()
  undone.delete('bucket report-holds')
  // What Postgres leaves of a dropped column.
  for (const name of undone.keys()) if (name.startsWith('column user_reports.') && name.includes('pg.dropped')) undone.delete(name)
  assert.deepEqual(undone, before)
  await fresh.close()
})
