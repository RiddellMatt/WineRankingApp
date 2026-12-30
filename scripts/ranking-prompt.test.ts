// #376: the "Personalize your rankings" question can be skipped with "Not now".
// Skipping saves nothing and snoozes the question for 7 days on this device;
// answering still saves to the profile and the local keys.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const memory = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value)
    },
    removeItem: (key: string) => {
      memory.delete(key)
    },
    clear: () => {
      memory.clear()
    },
    key: (index: number) => [...memory.keys()][index] ?? null,
    get length() {
      return memory.size
    },
  },
})

// A stand-in Supabase client that records what updateRankingPreference sends.
type Update = { table: string; values: Record<string, unknown>; id: unknown }
const updates: Update[] = []
;(globalThis as Record<string, unknown>).__rankingTestSupabase = {
  auth: { getUser: async () => ({ data: { user: { id: 'user-a' } } }) },
  from(table: string) {
    let values: Record<string, unknown> = {}
    const chain = {
      update(v: Record<string, unknown>) {
        values = v
        return chain
      },
      eq(_column: string, id: unknown) {
        updates.push({ table, values, id })
        return chain
      },
      select() {
        return chain
      },
      single: async () => ({
        data: { id: 'user-a', display_name: 'A', email: null, avatar_url: null, is_pro: false, ranking_preference: values.ranking_preference },
        error: null,
      }),
    }
    return chain
  },
}

const STUB_ID = '\0ranking-test-supabase'
const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  plugins: [
    {
      name: 'stub-supabase-client',
      enforce: 'pre',
      resolveId(id, importer) {
        if (id === './supabase' && importer?.endsWith('/src/lib/profileDb.ts')) return STUB_ID
        return null
      },
      load(id) {
        if (id !== STUB_ID) return null
        return 'export function getSupabase() { return globalThis.__rankingTestSupabase }'
      },
    },
  ],
})
const ranking = await server.ssrLoadModule('/src/lib/ranking.ts')
const profileDb = await server.ssrLoadModule('/src/lib/profileDb.ts')
const clearLocal = await server.ssrLoadModule('/src/lib/clearLocalAccount.ts')

test.after(async () => {
  await server.close()
})

const DAY = 24 * 60 * 60 * 1000
const T0 = Date.UTC(2026, 11, 20, 12)

function openInput(over: Record<string, unknown> = {}) {
  return {
    due: true,
    otherSheetOpen: false,
    profilePref: null,
    profilePending: false,
    skippedThisSession: false,
    userId: 'user-a',
    now: T0,
    ...over,
  }
}

test('an unanswered account sees the question once 3 wines are rated and nothing else is open', () => {
  memory.clear()
  assert.equal(ranking.rankingPromptShouldOpen(openInput()), true)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ due: false })), false)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ otherSheetOpen: true })), false)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ profilePending: true })), false)
})

test('"Not now" writes only the snooze key: no preference, no setup flag, rankings stay balanced', () => {
  memory.clear()
  updates.length = 0
  ranking.snoozeRankingPrompt('user-a', T0)
  assert.deepEqual([...memory.keys()], ['decanti.ranking-prompt-snoozed.user-a'])
  assert.equal(updates.length, 0)
  assert.equal(ranking.loadLocalRankingPreference(), null)
  assert.equal(ranking.hasCompletedRankingPreferenceSetup(), false)
  assert.equal(ranking.resolveRankingPreference(null), 'balanced')
  // Still unanswered, so the taste quiz keeps its ranking question.
  assert.equal(ranking.needsRankingPreferenceSetup(null), true)
})

test('a skipped question stays hidden for the rest of the session', () => {
  memory.clear()
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ skippedThisSession: true })), false)
})

test('after "Not now" the question stays away on every launch for 7 days, then comes back', () => {
  memory.clear()
  ranking.snoozeRankingPrompt('user-a', T0)
  for (const after of [1, 60_000, DAY, 3 * DAY, 7 * DAY - 1]) {
    assert.equal(ranking.rankingPromptShouldOpen(openInput({ now: T0 + after })), false, `hidden ${after}ms later`)
  }
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ now: T0 + 7 * DAY })), true)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ now: T0 + 30 * DAY })), true)
})

test('skipping again on its return snoozes another 7 days', () => {
  memory.clear()
  ranking.snoozeRankingPrompt('user-a', T0)
  ranking.snoozeRankingPrompt('user-a', T0 + 8 * DAY)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ now: T0 + 10 * DAY })), false)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ now: T0 + 15 * DAY })), true)
})

test('the snooze is per account, and a clock moved far back does not hide it for good', () => {
  memory.clear()
  ranking.snoozeRankingPrompt('user-a', T0)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ userId: 'user-b', now: T0 + DAY })), true)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ userId: null, now: T0 + DAY })), true)
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ now: T0 - 30 * DAY })), true)
  memory.set('decanti.ranking-prompt-snoozed.user-a', 'not-a-number')
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ now: T0 + DAY })), true)
})

test('answering saves to the profile and the local keys, and the question never returns', async () => {
  for (const preference of ['taste_first', 'balanced', 'value_first']) {
    memory.clear()
    updates.length = 0
    const profile = await profileDb.updateRankingPreference(preference)
    assert.deepEqual(updates, [{ table: 'profiles', values: { ranking_preference: preference }, id: 'user-a' }])
    assert.equal(profile.rankingPreference, preference)
    assert.equal(memory.get('decanti.ranking-preference'), preference)
    assert.equal(memory.get('decanti.ranking-preference-setup-done'), '1')
    // Reload on this device.
    assert.equal(ranking.rankingPromptShouldOpen(openInput({ profilePref: null, now: T0 + 30 * DAY })), false)
    // A new device: empty localStorage, the profile carries the answer.
    memory.clear()
    assert.equal(ranking.rankingPromptShouldOpen(openInput({ profilePref: preference, now: T0 + 30 * DAY })), false)
  }
})

test('answering after a snooze still wins', () => {
  memory.clear()
  ranking.snoozeRankingPrompt('user-a', T0)
  ranking.saveLocalRankingPreference('value_first')
  assert.equal(ranking.rankingPromptShouldOpen(openInput({ now: T0 + 30 * DAY })), false)
  assert.equal(ranking.resolveRankingPreference(null), 'value_first')
})

test('a session skip belongs to the account that chose it: sign-out and in as someone else asks again', () => {
  memory.clear()
  const skippedBy = ranking.rankingPromptAccount('user-a')
  assert.equal(ranking.rankingPromptSkippedFor(null, 'user-a'), false)
  assert.equal(ranking.rankingPromptSkippedFor(skippedBy, 'user-a'), true)
  assert.equal(ranking.rankingPromptSkippedFor(skippedBy, 'user-b'), false)
  assert.equal(ranking.rankingPromptSkippedFor(skippedBy, null), false)
  assert.equal(ranking.rankingPromptSkippedFor(ranking.rankingPromptAccount(null), undefined), true)
  // user-a skipped (session flag + snooze); user-b signs in without a reload.
  ranking.snoozeRankingPrompt('user-a', T0)
  const forB = openInput({ userId: 'user-b', skippedThisSession: ranking.rankingPromptSkippedFor(skippedBy, 'user-b') })
  assert.equal(ranking.rankingPromptShouldOpen(forB), true)
})

test('a progress reset clears that account\'s snooze, and leaves other accounts\' alone', () => {
  memory.clear()
  ranking.snoozeRankingPrompt('user-a', T0)
  ranking.snoozeRankingPrompt('user-b', T0)
  clearLocal.clearLocalProgressData('user-a')
  assert.equal(memory.has('decanti.ranking-prompt-snoozed.user-a'), false)
  assert.equal(memory.has('decanti.ranking-prompt-snoozed.user-b'), true)
  ranking.snoozeRankingPrompt(null, T0)
  clearLocal.clearLocalProgressData()
  assert.equal(memory.has('decanti.ranking-prompt-snoozed.guest'), false)
})

test('clearing the account on this phone drops its ranking snooze and the signed-out one, not another account’s (#768)', () => {
  memory.clear()
  ranking.snoozeRankingPrompt('user-a', T0)
  ranking.snoozeRankingPrompt('user-b', T0)
  ranking.snoozeRankingPrompt(null, T0)
  memory.set('decanti.theme', 'classic')
  clearLocal.clearLocalAccountData('user-a')
  assert.deepEqual([...memory.keys()].filter((k) => k.includes('ranking-prompt')), ['decanti.ranking-prompt-snoozed.user-b'])
  assert.equal(memory.get('decanti.theme'), 'classic')
})
