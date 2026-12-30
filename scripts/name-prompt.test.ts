import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

/** Issue #610: who is asked to choose a name (criteria 7, 11 and 12), and what the app's own screens call someone without one (criterion 6). */

const stored = new Map<string, string>()
let storageBlocked = false
const allowed = () => {
  if (storageBlocked) throw new Error('blocked')
}
;(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => (allowed(), stored.get(k) ?? null),
  setItem: (k: string, v: string) => (allowed(), void stored.set(k, v)),
  removeItem: (k: string) => void stored.delete(k),
  key: (n: number) => [...stored.keys()][n] ?? null,
  get length() { return stored.size },
}

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const prompt = await server.ssrLoadModule('/src/lib/namePrompt.ts')
const names = await server.ssrLoadModule('/src/lib/displayName.ts')
const feed = await server.ssrLoadModule('/src/lib/activityFeed.ts')
const avatar = await server.ssrLoadModule('/src/lib/avatar.ts')
test.after(() => server.close())

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 11, 25)
let people = 0
/** A new account each time, so no answer carries over. */
const someone = (displayName: string, email = 'plum.tree@example.com') => ({ id: `person-${++people}`, displayName, email })
const shows = (profile: unknown, rest = {}) => prompt.namePromptShouldShow({ profile, guest: false, guideOpen: false, now: NOW, ...rest })

test('asks whoever has a blank name, Wine lover or the old default', () => {
  for (const name of ['', '   ', 'Wine lover', ' Wine lover ', 'plum.tree', 'Plum.Tree']) assert.equal(shows(someone(name)), true, `"${name}"`)
  // The address they sign in with counts when the profile has none.
  assert.equal(shows({ id: 'a', displayName: 'plum.tree' }, { signInEmail: 'plum.tree@example.com' }), true)
})

test('asks nobody with another name', () => {
  for (const name of ['Ada Vale', 'Plum', 'wine lovers', 'Guest']) assert.equal(shows(someone(name)), false, name)
  assert.equal(shows({ id: 'a', displayName: 'Ada' }), false, 'no address to compare with')
})

test('asks no guest, nobody whose profile is not read, and not over the guide', () => {
  assert.equal(shows(someone('Wine lover'), { guest: true }), false)
  assert.equal(shows(null), false)
  assert.equal(shows(someone('Wine lover'), { guideOpen: true }), false)
})

test('"Not now" hides it for 7 days, for that account only', () => {
  const [me, other] = [someone('Wine lover'), someone('Wine lover')]
  prompt.snoozeNamePrompt(me.id, NOW)
  assert.equal(shows(me), false)
  assert.equal(shows(other), true)
  assert.equal(shows(me, { now: NOW + 7 * DAY - 1 }), false)
  assert.equal(shows(me, { now: NOW + 7 * DAY }), true)
  assert.equal(shows(me, { now: NOW - 30 * DAY }), true, 'a clock set far back ends it')
  stored.set(prompt.namePromptKey(me.id), 'later:nonsense')
  assert.equal(shows(me), true)
})

test('"Not now" still counts when the phone refuses to store it', () => {
  const me = someone('Wine lover')
  storageBlocked = true
  try {
    prompt.snoozeNamePrompt(me.id, NOW)
    assert.equal(shows(me), false)
  } finally {
    storageBlocked = false
  }
})

test('saving a name ends it, even one the card would ask about, and the name is not stored', () => {
  const me = someone('plum.tree')
  prompt.snoozeNamePrompt(me.id, NOW - 8 * DAY)
  assert.equal(shows(me), true)
  prompt.noteNameSaved(me)
  assert.equal(shows(me, { now: NOW + 365 * DAY }), false)
  assert.doesNotMatch(stored.get(prompt.namePromptKey(me.id)) ?? '', /plum/)
  // Changed to the neutral one later, which they didn't choose: ask.
  assert.equal(shows({ ...me, displayName: 'Wine lover' }), true)
  const named = someone('Ada Vale')
  prompt.noteNameSaved(named)
  assert.equal(stored.has(prompt.namePromptKey(named.id)), false)
})

test('deleting the account clears its answer', async () => {
  const clear = await server.ssrLoadModule('/src/lib/clearLocalAccount.ts')
  const me = someone('Wine lover')
  prompt.snoozeNamePrompt(me.id, NOW)
  clear.clearLocalAccountData(me.id)
  assert.equal(stored.has(prompt.namePromptKey(me.id)), false)
})

test("the app's own screens say Wine lover for a blank name, and own rows say You", () => {
  for (const blank of ['', '  ', null, undefined]) assert.equal(names.ownDisplayName(blank), 'Wine lover')
  assert.equal(names.ownDisplayName(' Ada '), 'Ada')
  const actor = feed.ownActivityActor('me', ' ', undefined)
  assert.equal(actor.displayName, 'You')
  assert.equal(feed.actorLabel(actor, 'me'), 'You')
  assert.equal(avatar.avatarInitial(''), '?')
})

test("an unread profile isn't called Wine lover in the header (#610)", () => {
  assert.equal(names.headerName(null), 'You')
  assert.equal(names.headerName(null, '  '), 'You')
  assert.equal(names.headerName(null, ' Ada '), 'Ada')
  assert.equal(names.headerName({ displayName: 'Plum' }, 'Ada'), 'Plum')
  assert.equal(names.headerName({ displayName: ' ' }, 'Ada'), 'Wine lover')
})
