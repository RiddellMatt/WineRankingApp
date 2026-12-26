import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

/** Issue #691: what the bell says about a reaction. The push says the same: push-message.test.ts. */

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { notificationMessage, notificationFriendsTab } = await server.ssrLoadModule('/src/lib/notificationsDb.ts')
test.after(() => server.close())

const SAM = { id: 's1', displayName: 'Sam' }
const bellText = (payload: Record<string, unknown>, actor: typeof SAM | null = SAM) => {
  const row = { id: 'n1', type: 'reaction', actor, payload, readAt: null, createdAt: '2026-12-01T00:00:00Z' }
  assert.equal(notificationFriendsTab(row), 'feed')
  return notificationMessage(row)
}
const EMOJI = [['cheers', '🥂'], ['fire', '🔥'], ['nice', '👏'], ['new_kind', '✨']]
/** What the trigger for a reaction to a badge or journey writes: no wine_id, and wine_name for older app versions. */
const milestonePayload = (event_type: string, title: string, reaction_type = 'cheers') => ({
  reaction_type, event_type, milestone_event_id: 'e1', milestone_title: title, wine_name: `${title} ${event_type === 'badge_unlock' ? 'badge' : 'journey'}`,
})

test('a reaction to a badge or journey names it, not a wine log', () => {
  for (const [reaction, emoji] of EMOJI) {
    assert.equal(bellText(milestonePayload('badge_unlock', 'Globetrotter', reaction)), `Sam reacted ${emoji} to your Globetrotter badge`)
    assert.equal(bellText(milestonePayload('journey_complete', 'Tuscan Trail', reaction)), `Sam reacted ${emoji} to your Tuscan Trail journey`)
  }
  assert.equal(bellText(milestonePayload('badge_unlock', ' Globetrotter '), null), 'Someone reacted 🥂 to your Globetrotter badge')
})

test('a badge or journey without a readable title is just "badge" or "journey"', () => {
  for (const [reaction, emoji] of EMOJI) {
    for (const [event_type, noun] of [['badge_unlock', 'badge'], ['journey_complete', 'journey']]) {
      const untitled = { reaction_type: reaction, event_type, milestone_event_id: 'e1', wine_name: `a ${noun}` }
      for (const payload of [untitled, ...[undefined, null, '', ' \n ', 7, {}].map((milestone_title) => ({ ...untitled, milestone_title }))]) {
        assert.equal(bellText(payload), `Sam reacted ${emoji} to your ${noun}`)
      }
    }
  }
})

test('a reaction to a wine reads as before', () => {
  for (const [reaction_type, emoji] of EMOJI) {
    const wine = { reaction_type, wine_id: 'w1', wine_name: 'Barolo' }
    assert.equal(bellText({ ...wine, event_type: 'logged' }), `Sam reacted ${emoji} to your wine log — Barolo`)
    assert.equal(bellText({ ...wine, event_type: 'saved_to_try' }), `Sam reacted ${emoji} to your want-to-try save — Barolo`)
  }
})
