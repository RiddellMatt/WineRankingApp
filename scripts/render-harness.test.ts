import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../src/config.ts'
import { FREE_AI_SCANS } from '../supabase/functions/_shared/scanQuota.ts'
// @ts-expect-error plain JavaScript, no types
import { placesFromPhoton } from '../src/lib/placeSearch.ts'
import { BACKEND, createBackend, SECOND_USER_ID, USER_ID, withRows } from './harness/backend.mjs'
// @ts-expect-error plain JavaScript, no types
import { INVENTED } from './store/fixture.mjs'

/** In the Pro sheet's harness-only footer (src/components/ProPaywallSheet.tsx). */
const MARKER = 'decanti-harness-footer'
/** Only in the stand-in phone (scripts/harness/phone.ts). */
const PHONE_MARKER = 'harnessPhone'
/** The stand-in store's switch (scripts/harness/store.ts), which can say an account paid. */
const STORE_SWITCH = 'harnessReconcile'
const root = new URL('..', import.meta.url).pathname
/** Only in the stand-in tab bar (scripts/harness/tabBar.ts). */
const TAB_BAR_MARKER = 'harnessNativeTabs'
const FAKE_ENV = { VITE_SUPABASE_URL: 'https://fakeproj.supabase.co', VITE_SUPABASE_ANON_KEY: 'eyJfake.eyJmYWtl.sig' }

function build(mode: string, outDir: string, env: Record<string, string> = FAKE_ENV): void {
  execFileSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--mode', mode, '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: root, env: { ...process.env, ...env }, stdio: 'pipe',
  })
}

/** Every built script in one string. */
function scripts(outDir: string): string {
  return readdirSync(join(outDir, 'assets')).filter((name) => name.endsWith('.js')).map((name) => readFileSync(join(outDir, 'assets', name), 'utf8')).join('\n')
}

test('the harness Pro footer is in the harness bundle and never in the mobile one (#424)', () => {
  const out = mkdtempSync(join(tmpdir(), 'decanti-bundles-'))
  try {
    // Names someone might expect to switch it on: only the build mode does.
    build('mobile', join(out, 'mobile'), { ...FAKE_ENV, __HARNESS__: 'true', VITE_HARNESS: '1', HARNESS: '1', HARNESS_STORE: '1' })
    const mobile = scripts(join(out, 'mobile'))
    assert.ok(mobile.includes('pro-paywall-footer'), 'the mobile bundle has the Pro sheet')
    assert.ok(mobile.includes('Purchases are unavailable in this build.'))
    assert.ok(!mobile.includes(MARKER), 'the marker reached the mobile bundle')
    assert.ok(!mobile.includes(STORE_SWITCH), 'the stand-in store reached the mobile bundle')
    assert.ok(!mobile.includes('__HARNESS__'), 'the switch is not compiled away')
    for (const producer of INVENTED.producers) assert.ok(!mobile.includes(producer), `the store screenshots' ${producer} reached the mobile bundle (#514)`)

    // Real keys in the environment stay out of the harness bundle.
    build('harness', join(out, 'harness'), { VITE_SUPABASE_URL: 'https://realproj.supabase.co', VITE_SUPABASE_ANON_KEY: 'eyJreal.x.y', VITE_POSTHOG_KEY: 'phc_real' })
    const harness = scripts(join(out, 'harness'))
    assert.ok(harness.includes(MARKER), 'the harness bundle has no marker')
    assert.ok(harness.includes(BACKEND))
    assert.doesNotMatch(harness, /realproj|eyJreal|phc_real/)
    // The stand-in store is only in a harness build that asks for it.
    assert.ok(!harness.includes(STORE_SWITCH))
    build('harness', join(out, 'store'), { ...FAKE_ENV, HARNESS_STORE: '1' })
    assert.ok(scripts(join(out, 'store')).includes(STORE_SWITCH), 'the switch has another name')
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('the stand-in phone is only in a harness bundle that asks for it, never in the mobile or website one (#458)', () => {
  const out = mkdtempSync(join(tmpdir(), 'decanti-phone-'))
  try {
    const asked = { ...FAKE_ENV, HARNESS_PHONE: '1', HARNESS_STORE: '1', HARNESS_TAB_BAR: '1' }
    for (const mode of ['mobile', 'production']) {
      build(mode, join(out, mode), asked)
      const files = readdirSync(join(out, mode), { recursive: true, withFileTypes: true }).filter((file) => file.isFile() && /\.(js|html)$/.test(file.name))
      assert.ok(files.length > 0, mode)
      for (const file of files) assert.ok(!readFileSync(join(file.parentPath, file.name), 'utf8').includes(PHONE_MARKER), `${mode}: ${file.name}`)
      for (const file of files) assert.ok(!readFileSync(join(file.parentPath, file.name), 'utf8').includes(TAB_BAR_MARKER), `the stand-in tab bar in ${mode}: ${file.name}`)
    }
    assert.ok(scripts(join(out, 'mobile')).includes('browserFinished'), 'the mobile bundle has the real sign-in')
    build('harness', join(out, 'plain'), { HARNESS_PHONE: '' })
    assert.ok(!scripts(join(out, 'plain')).includes(PHONE_MARKER), 'not unless asked for')
    assert.ok(!scripts(join(out, 'plain')).includes(TAB_BAR_MARKER), 'nor the stand-in tab bar')
    build('harness', join(out, 'phone'), { HARNESS_PHONE: '1', HARNESS_TAB_BAR: '1' })
    assert.ok(scripts(join(out, 'phone')).includes(TAB_BAR_MARKER), 'the marker has another name')
    assert.ok(scripts(join(out, 'phone')).includes(PHONE_MARKER))
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('a browser sign-in code works once, saves the guest or opens the second person (#458)', () => {
  const backend = createBackend({ account: 'guest', emailAccount: 'pro' })
  const trade = (code: string, verifier = 'v') => backend.handle({ method: 'POST', url: `${BACKEND}/auth/v1/token?grant_type=pkce`, body: { auth_code: code, code_verifier: verifier } })
  assert.equal(trade('link-google-1', '').status, 404)
  const saved = trade('link-google-1').body.user
  assert.deepEqual([saved.id, saved.is_anonymous, saved.app_metadata.provider], [USER_ID, false, 'google'])
  assert.equal(trade('link-google-1').status, 404)
  assert.equal(trade('signin-apple-2').body.user.id, SECOND_USER_ID)
})

test('a harness build refuses to write to dist/, which cap sync ships (#424)', () => {
  assert.throws(() => build('harness', 'dist'), /must not write to dist/)
})

test('nor to a folder inside dist/, or a symlink that leads there (#424)', () => {
  const inside = join(root, 'dist', `harness-guard-${process.pid}`)
  const out = mkdtempSync(join(tmpdir(), 'decanti-link-'))
  try {
    assert.throws(() => build('harness', inside), /must not write to dist/)
    symlinkSync(inside, join(out, 'link'))
    assert.throws(() => build('harness', join(out, 'link')), /must not write to dist/)
    assert.ok(!existsSync(inside), 'nothing was written into dist/')
  } finally {
    rmSync(inside, { recursive: true, force: true })
    rmSync(out, { recursive: true, force: true })
  }
})

const get = (backend: ReturnType<typeof createBackend>, path: string, method = 'GET') => backend.handle({ method, url: BACKEND + path })

test('the free account sits at every free limit (#424)', () => {
  const backend = createBackend({ account: 'free' })
  const wines = get(backend, `/rest/v1/wines?user_id=eq.${USER_ID}`).body as { status: string }[]
  assert.equal(wines.filter((wine) => wine.status === 'tried').length, FREE_WINE_LIMIT)
  assert.equal(wines.filter((wine) => wine.status === 'wishlist').length, FREE_WISHLIST_LIMIT)
  assert.equal(get(backend, '/rest/v1/menu_scan_usage?counted=eq.true', 'HEAD').headers['content-range'], `*/${FREE_AI_SCANS}`)
})

test('a wines answer with other rows carries their count (#900)', () => {
  const answer = get(createBackend({ account: 'guest' }), `/rest/v1/wines?user_id=eq.${USER_ID}`)
  const none = withRows(answer, [])
  assert.deepEqual([none.body, none.headers['content-range'], none.status], [[], '*/0', answer.status])
})

test('no seeded bottle shows twice, in the cellar or on the wishlist (#424)', () => {
  for (const account of ['guest', 'free', 'pro']) {
    const wines = get(createBackend({ account }), `/rest/v1/wines?user_id=eq.${USER_ID}`).body as { name: string }[]
    assert.equal(new Set(wines.map((wine) => wine.name)).size, wines.length, account)
  }
})

test('signed out, an anonymous sign-up makes an empty guest and a form sign-up is unknown (#428)', () => {
  const backend = createBackend({ account: 'signed-out' })
  const signUp = (body: object) => backend.handle({ method: 'POST', url: `${BACKEND}/auth/v1/signup`, body })
  assert.equal(signUp({ data: {} }).body.user.is_anonymous, true)
  assert.equal(signUp({ email: 'a@example.com' }), undefined)
  assert.deepEqual(get(backend, `/rest/v1/wines?user_id=eq.${USER_ID}`).body, [])
})

test('the fake backend knows what it answers, and routes come first (#424)', () => {
  const backend = createBackend({ account: 'pro', routes: { 'POST /functions/v1/scan-menu': { wines: [] }, 'https://example.com/a': () => null } })
  assert.equal(get(backend, '/rest/v1/table_nobody_mocked'), undefined)
  assert.equal(get(backend, '/rest/v1/rpc/nobody'), undefined)
  assert.equal(backend.handle({ method: 'GET', url: 'https://example.com/b' }), undefined)
  assert.equal(backend.handle({ method: 'GET', url: 'https://example.com/a' }), null)
  assert.deepEqual(get(backend, '/functions/v1/scan-menu', 'POST').body, { wines: [] })
})

test("the place search finds nothing unless a check says otherwise, and nothing else on the map's server is answered (#556)", () => {
  const search = 'https://photon.komoot.io/api/'
  const ask = (url: string, routes = {}) => createBackend({ account: 'pro', routes }).handle({ method: 'GET', url })
  assert.deepEqual(placesFromPhoton((ask(`${search}?q=Zq&limit=8&lang=en`) as { body: unknown }).body), [])
  assert.equal(ask(`${search}?q=Zq`, { [`GET ${search}`]: () => null }), null)
  assert.equal(ask('https://photon.komoot.io/reverse?lat=1&lon=1'), undefined)
})
