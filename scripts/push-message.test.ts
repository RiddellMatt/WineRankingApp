import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { buildPushMessage, type PushNotificationType, senderName, shouldSendPushForType } from '../supabase/functions/_shared/pushMessage.ts'

const enabled = {
  enabled: true,
  friend_requests: true,
  friend_accepted: true,
  reactions: true,
  friend_milestones: true,
}

test('tagging a friend pushes unless that toggle is off', () => {
  assert.equal(shouldSendPushForType('wine_with_friend', enabled), true)
  assert.equal(shouldSendPushForType('wine_with_friend', { ...enabled, tagged_with_you: true }), true)
  assert.equal(shouldSendPushForType('wine_with_friend', { ...enabled, tagged_with_you: false }), false)
  assert.equal(shouldSendPushForType('wine_with_friend', { ...enabled, enabled: false }), false)
  assert.equal(shouldSendPushForType('wine_with_friend', null), false)

  const message = buildPushMessage({
    type: 'wine_with_friend',
    payload: { wine_name: 'Gavi' },
    actorName: 'Alex',
  })
  assert.match(message.body, /Alex tried Gavi with you/)
  assert.match(message.deepLink, /friends\?tab=feed/)
})

test('a joined invite pushes to the friends tab before anyone rates a wine', () => {
  assert.equal(shouldSendPushForType('referral_joined', enabled), true)
  assert.equal(shouldSendPushForType('referral_joined', { ...enabled, friend_accepted: false }), false)
  const message = buildPushMessage({
    type: 'referral_joined',
    payload: {},
    actorName: 'Alex',
  })
  assert.match(message.body, /Alex joined with your invite/)
  assert.match(message.deepLink, /friends\?tab=manage/)
})

// Every type that names the sender (#610). A new type fails to compile here until it is listed.
const TYPES = Object.keys({
  reaction: 0, friend_request: 0, friend_accepted: 0, friend_badge_unlock: 0, friend_journey_complete: 0, wine_with_friend: 0, referral_qualified: 0, referral_joined: 0,
} satisfies Record<PushNotificationType, 0>) as PushNotificationType[]

test('a sender without a readable name is "Someone" in every push, and a named one is named', async () => {
  const quiet = console.error
  console.error = () => {}
  try {
    const row = (display_name: string | null) => async () => ({ data: { display_name, email: 'plum.tree@example.com' }, error: null })
    const senders: [string, string, string | null, Parameters<typeof senderName>[1]][] = [
      ['named', 'Alex Moreau', 'a', row(' Alex Moreau ')],
      ['empty', 'Someone', 'a', row('')],
      ['spaces only', 'Someone', 'a', row('   ')],
      ['no name', 'Someone', 'a', row(null)],
      ['no profile', 'Someone', 'a', async () => ({ data: null, error: null })],
      ['lookup failed', 'Someone', 'a', async () => ({ data: null, error: { message: 'down' } })],
      ['lookup threw', 'Someone', 'a', async () => { throw new Error('down') }],
      ['no sender', 'Someone', null, async () => assert.fail('nobody to look up')],
    ]
    for (const [how, expected, actorId, lookUp] of senders) {
      const actorName = await senderName(actorId, lookUp)
      assert.equal(actorName, expected, how)
      for (const type of TYPES) {
        for (const payload of [{}, { role: 'invited' }]) {
          const { title, body } = buildPushMessage({ type, payload, actorName })
          assert.ok(body.startsWith(expected), `${how}, ${type}: ${body}`)
          assert.doesNotMatch(title + body, /plum/, `${how}, ${type}`)
        }
      }
    }
  } finally {
    console.error = quiet
  }
  assert.equal(buildPushMessage({ type: 'friend_request', payload: {}, actorName: 'Someone' }).body, 'Someone sent you a friend request')
})

test('the push function takes the sender name only from there', () => {
  const source = readFileSync('supabase/functions/dispatch-notification-push/index.ts', 'utf8')
  assert.match(source, /const actorName = await senderName\(record\.actor_id/)
  assert.match(source, /select\('display_name'\)/)
  assert.doesNotMatch(source, /email|'Someone'/)
})

// Reactions (#691). The bell says the same: notification-message.test.ts.
const reactionBody = (payload: Record<string, unknown>, actorName = 'Sam') => {
  const message = buildPushMessage({ type: 'reaction', payload, actorName })
  assert.equal(message.title, 'Decanti')
  assert.match(message.deepLink, /:\/\/friends\?tab=feed$/)
  return message.body
}
const EMOJI = [['cheers', '🥂'], ['fire', '🔥'], ['nice', '👏'], ['new_kind', '✨']]
/** What the trigger for a reaction to a badge or journey writes: no wine_id, and wine_name for older app versions. */
const milestonePayload = (event_type: string, title: string, reaction_type = 'cheers') => ({
  reaction_type, event_type, milestone_event_id: 'e1', milestone_title: title, wine_name: `${title} ${event_type === 'badge_unlock' ? 'badge' : 'journey'}`,
})

test('a reaction to a badge or journey names it, not a wine log', () => {
  for (const [reaction, emoji] of EMOJI) {
    assert.equal(reactionBody(milestonePayload('badge_unlock', 'Globetrotter', reaction)), `Sam reacted ${emoji} to your Globetrotter badge`)
    assert.equal(reactionBody(milestonePayload('journey_complete', 'Tuscan Trail', reaction)), `Sam reacted ${emoji} to your Tuscan Trail journey`)
  }
  assert.equal(reactionBody(milestonePayload('badge_unlock', ' Globetrotter '), 'Someone'), 'Someone reacted 🥂 to your Globetrotter badge')
})

test('a badge or journey without a readable title is just "badge" or "journey"', () => {
  for (const [reaction, emoji] of EMOJI) {
    for (const [event_type, noun] of [['badge_unlock', 'badge'], ['journey_complete', 'journey']]) {
      const untitled = { reaction_type: reaction, event_type, milestone_event_id: 'e1', wine_name: `a ${noun}` }
      for (const payload of [untitled, ...[undefined, null, '', ' \n ', 7, {}].map((milestone_title) => ({ ...untitled, milestone_title }))]) {
        assert.equal(reactionBody(payload), `Sam reacted ${emoji} to your ${noun}`)
      }
    }
  }
})

test('a reaction to a wine reads as before', () => {
  for (const [reaction_type, emoji] of EMOJI) {
    const wine = { reaction_type, wine_id: 'w1', wine_name: 'Barolo' }
    assert.equal(reactionBody({ ...wine, event_type: 'logged' }), `Sam reacted ${emoji} to your wine log — Barolo`)
    assert.equal(reactionBody({ ...wine, event_type: 'saved_to_try' }), `Sam reacted ${emoji} to your want-to-try save — Barolo`)
  }
})
