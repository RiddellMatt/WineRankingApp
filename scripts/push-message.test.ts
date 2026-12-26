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
