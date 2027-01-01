import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { after, beforeEach } from 'node:test'
import type { User } from '@supabase/supabase-js'
import { createServer } from 'vite'

// #616: no scan photo goes to Google before the person says yes, and the answer
// belongs to their account. The screens themselves are walked in Chromium by
// scripts/harness/checks/ai-scan-consent.mjs.

const store = new Map<string, string>()
let blocked = false
const guard = () => {
  if (blocked) throw new Error('storage blocked')
}
const localStorage = {
  getItem: (k: string) => (guard(), store.get(k) ?? null),
  setItem: (k: string, v: string) => (guard(), void store.set(k, v)),
  removeItem: (k: string) => void store.delete(k),
}
Object.assign(globalThis, { localStorage })

const vite = await createServer({ configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', define: { __HARNESS__: 'false' },
  plugins: [{
    name: 'fakes',
    enforce: 'pre',
    // The account's server and the photo resize (which needs a canvas) are stand-ins.
    load(id) {
      if (id.endsWith('/src/lib/supabase.ts')) return 'export const getSupabase = () => globalThis.fakeSupabase; export const isSupabaseConfigured = true'
      if (id.endsWith('/src/lib/aiScanImage.ts')) return "export const prepareImageForAiScan = async () => ({ base64: 'AAAA', mimeType: 'image/jpeg', blob: {} })"
      return null
    },
  }],
})
after(() => vite.close())

type Consent = typeof import('../src/lib/aiScanConsent.ts')
type Sync = typeof import('../src/lib/aiScanConsentSync.ts')
type Away = typeof import('../src/lib/accountAway.ts')
/** The app opened afresh: only what was saved is still there. */
async function open() {
  vite.moduleGraph.invalidateAll()
  const consent = (await vite.ssrLoadModule('/src/lib/aiScanConsent.ts')) as Consent
  const sync = (await vite.ssrLoadModule('/src/lib/aiScanConsentSync.ts')) as Sync
  const away = (await vite.ssrLoadModule('/src/lib/accountAway.ts')) as Away
  const request = (await vite.ssrLoadModule('/src/lib/aiScanRequest.ts')) as typeof import('../src/lib/aiScanRequest.ts')
  return { ...consent, ...sync, ...away, ...request }
}

const { AI_SCAN_CONSENT_VERSION: VERSION, AI_SCAN_CONSENT_COPY: COPY } = (await vite.ssrLoadModule('/src/lib/aiScanConsentCopy.ts')) as typeof import('../src/lib/aiScanConsentCopy.ts')

/** Accounts on the server, who is signed in, and what was sent. */
const accounts = new Map<string, Record<string, unknown>>()
let signedIn = 'ann'
let refuse = false
let uploads: string[] = []
const userOf = (id: string) => ({ id, user_metadata: accounts.get(id) ?? {} }) as unknown as User
Object.assign(globalThis, {
  fakeSupabase: {
    auth: {
      getSession: async () => ({ data: { session: signedIn ? { user: userOf(signedIn) } : null } }),
      getUser: async () => ({ data: { user: userOf(signedIn) } }),
      updateUser: async ({ data }: { data: Record<string, unknown> }) => {
        if (refuse) return { error: new Error('down') }
        accounts.set(signedIn, { ...accounts.get(signedIn), ...data })
        return { error: null }
      },
    },
    storage: { from: () => ({ upload: async (path: string) => (uploads.push(path), { error: null }) }) },
  },
})
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const SHEET = { from: 'sheet', kind: 'menu' } as const

beforeEach(() => {
  store.clear()
  accounts.clear()
  uploads = []
  signedIn = 'ann'
  refuse = blocked = false
})

test('nobody has said yes until they do, and an unreadable answer is not one', async () => {
  const saved = [
    undefined, '{', 'null', '[]', '{"ann":true}', '{"ann":{"allowed":"yes","version":1,"at":1}}',
    '{"ann":{"allowed":true,"at":1}}', '{"ann":{"allowed":true,"version":1}}',
  ]
  for (const raw of saved) {
    store.clear()
    if (raw) store.set('decanti.ai-scan-consent.v1', raw)
    assert.equal((await open()).aiScanConsent('ann'), 'unset', String(raw))
  }
  blocked = true
  const app = await open()
  assert.equal(app.aiScanConsent('ann'), 'unset')
  // With storage blocked the answer still holds until the app closes.
  app.chooseAiScan('ann', true, SHEET)
  assert.equal(app.aiScanConsent('ann'), 'allowed')
  assert.equal(app.aiScanConsent(undefined), 'unset')
})

test('an answer is kept over a relaunch, a no as well as a yes', async () => {
  for (const allowed of [true, false]) {
    ;(await open()).chooseAiScan('ann', allowed, SHEET)
    await settle()
    assert.equal((await open()).aiScanConsent('ann'), allowed ? 'allowed' : 'off')
  }
})

test('the last stop: nothing is uploaded unless the account signed in said yes', async () => {
  const app = await open()
  const photo = {} as File
  await assert.rejects(app.buildAiScanInvokeBody(photo))
  app.chooseAiScan('ann', false, SHEET)
  await assert.rejects(app.buildAiScanInvokeBody(photo))
  assert.deepEqual(uploads, [])
  app.chooseAiScan('ann', true, { from: 'settings' })
  await app.buildAiScanInvokeBody(photo)
  assert.equal(uploads.length, 1)
  await assert.rejects(app.buildAiScanInvokeBody(photo, 'bob'))
  assert.equal(uploads.length, 1)
  await app.buildAiScanInvokeBody(photo, 'ann')
  assert.equal(uploads.length, 2)
  // Someone else signs in while a photo is on its way.
  signedIn = 'bob'
  await assert.rejects(app.buildAiScanInvokeBody(photo))
  assert.equal(uploads.length, 2)
})

test('the last stop fails closed when who is signed in is not known', async () => {
  const app = await open()
  const photo = {} as File
  app.chooseAiScan('ann', true, SHEET)
  signedIn = ''
  await assert.rejects(app.buildAiScanInvokeBody(photo))
  // The account can't be reached: the request is refused later, and carries no photo.
  app.setAccountAway('offline')
  assert.deepEqual(await app.buildAiScanInvokeBody(photo), { mimeType: 'image/jpeg' })
  app.setAccountAway(null)
  assert.deepEqual(uploads, [])
})

test('the answer follows the account to a reinstalled app, and to nobody else', async () => {
  ;(await open()).chooseAiScan('ann', true, SHEET)
  await settle()
  store.clear()
  const app = await open()
  assert.equal(app.aiScanConsent('ann'), 'unset')
  app.syncAiScanConsent(userOf('ann'))
  assert.equal(app.aiScanConsent('ann'), 'allowed')
  signedIn = 'bob'
  app.syncAiScanConsent(userOf('bob'))
  await settle()
  assert.equal(app.aiScanConsent('bob'), 'unset')
  assert.deepEqual(accounts.get('bob'), undefined)
  // A copy of Ann's answer that landed on Bob's account counts for nothing.
  accounts.set('bob', accounts.get('ann')!)
  app.syncAiScanConsent(userOf('bob'))
  assert.equal(app.aiScanConsent('bob'), 'unset')
})

test('a save the account refused holds on the phone and is sent again', async () => {
  const app = await open()
  refuse = true
  app.chooseAiScan('ann', false, SHEET)
  await settle()
  assert.equal(app.aiScanConsent('ann'), 'off')
  assert.equal(accounts.get('ann'), undefined)
  refuse = false
  // Not while the account is out of reach.
  app.setAccountAway('offline')
  app.syncAiScanConsent(userOf('ann'))
  await settle()
  assert.equal(accounts.get('ann'), undefined)
  app.setAccountAway(null)
  app.syncAiScanConsent(userOf('ann'))
  await settle()
  assert.equal((accounts.get('ann')!.ai_scan_consent as { allowed: boolean }).allowed, false)
})

test('nothing is saved to someone else who has signed in meanwhile', async () => {
  const app = await open()
  signedIn = 'bob'
  app.chooseAiScan('ann', true, SHEET)
  await settle()
  assert.equal(accounts.size, 0)
})

test('the newer of the phone and the account wins, both ways, and two quick changes end on the last', async () => {
  const app = await open()
  app.chooseAiScan('ann', true, SHEET)
  app.chooseAiScan('ann', false, { from: 'settings' })
  await settle()
  const saved = () => accounts.get('ann')!.ai_scan_consent as { allowed: boolean; at: number }
  assert.equal(saved().allowed, false)
  // Allowed since on another phone, whose clock is a day ahead.
  accounts.set('ann', { ai_scan_consent: { ...saved(), allowed: true, at: Date.now() + 86_400_000 } })
  app.syncAiScanConsent(userOf('ann'))
  assert.equal(app.aiScanConsent('ann'), 'allowed')
  // Off here now: still the newer one.
  app.chooseAiScan('ann', false, { from: 'settings' })
  await settle()
  app.syncAiScanConsent(userOf('ann'))
  assert.deepEqual([app.aiScanConsent('ann'), saved().allowed], ['off', false])
})

test('an answer to other wording asks again', async () => {
  for (const allowed of [true, false]) for (const version of [VERSION - 1, VERSION + 1]) {
    store.set('decanti.ai-scan-consent.v1', JSON.stringify({ ann: { allowed, version, at: 1 } }))
    assert.equal((await open()).aiScanConsent('ann'), 'unset')
  }
})

test('the shelf card says why, and blames no limit', async () => {
  const { aiScanOffFailure } = (await vite.ssrLoadModule('/src/lib/scanFailure.ts')) as typeof import('../src/lib/scanFailure.ts')
  const card = aiScanOffFailure()
  assert.deepEqual([card.title, card.detail, card.basicFallback], [COPY.shelfOffTitle, COPY.shelfOffDetail, undefined])
})

test('the event is typed and documented, and the policy says what the sheet says', () => {
  assert.match(readFileSync('src/lib/analytics.ts', 'utf8'), /name: 'ai_scan_consent'/)
  assert.match(readFileSync('docs/ANALYTICS.md', 'utf8'), /`ai_scan_consent`/)
  const policy = readFileSync('public/privacy.html', 'utf8').replace(/\s+/g, ' ')
  assert.match(policy, /menu, shelf, or label photo you pick is sent to Google \(Gemini\)/)
  assert.match(policy, /does not use these photos to improve its products/)
  assert.match(policy, /More → Edit profile → Privacy/)
  assert.match(COPY.body, /Google \(Gemini\)/)
  for (const words of [policy, COPY.body, COPY.settingDetail]) assert.match(words, /for abuse and safety checks, and for legal requirements\./)
})
