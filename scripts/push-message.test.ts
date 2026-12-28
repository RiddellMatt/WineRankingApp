import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { buildPushMessage, MAX_NAME, MAX_WINE_NAME, type PushNotificationType, senderName, shouldSendPushForType } from '../supabase/functions/_shared/pushMessage.ts'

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

// Bounds on the text a person wrote (#614).
const WINE_LINES: [PushNotificationType, Record<string, unknown>, (wine: string) => string][] = [
  ['wine_with_friend', {}, (wine) => `Alex tried ${wine} with you`],
  ['reaction', { reaction_type: 'nice', event_type: 'logged' }, (wine) => `Alex reacted 👏 to your wine log — ${wine}`],
  ['reaction', { reaction_type: 'nice', event_type: 'saved_to_try' }, (wine) => `Alex reacted 👏 to your want-to-try save — ${wine}`],
]
const requestFrom = (actorName: string) => buildPushMessage({ type: 'friend_request', payload: {}, actorName }).body
const characters = (text: string) => Array.from(text).length

test('a push is one short line, however long the name or wine name is', () => {
  const long = ['x'.repeat(100_000), 'Long name '.repeat(5_000), '🍷'.repeat(5_000), 'line\r\n\u2028\u2029\u0085\tbreak '.repeat(5_000)]
  for (const text of long) {
    for (const type of TYPES) {
      const { title, body } = buildPushMessage({ type, payload: { wine_name: text }, actorName: text })
      assert.equal(title, 'Decanti')
      assert.ok(characters(body) <= MAX_NAME + MAX_WINE_NAME + 80, `${type}: ${characters(body)}`)
      assert.doesNotMatch(body, /[\p{Cc}\u2028\u2029]/u, type)
      assert.ok(body.isWellFormed(), `${type}: an emoji cut in half`)
    }
  }
  assert.equal(requestFrom('x'.repeat(41)), `${'x'.repeat(39)}… sent you a friend request`)
  assert.equal(requestFrom('x'.repeat(40)), `${'x'.repeat(40)} sent you a friend request`)
  assert.equal(requestFrom(' Alex\n\nMoreau\t'), 'Alex Moreau sent you a friend request')
  assert.equal(requestFrom(' \n '), 'Someone sent you a friend request')
  for (const [type, payload, line] of WINE_LINES) {
    const body = (wine_name: unknown) => buildPushMessage({ type, payload: { ...payload, wine_name }, actorName: 'Alex' }).body
    assert.equal(body('y'.repeat(81)), line(`${'y'.repeat(79)}…`))
    assert.equal(body('y'.repeat(80)), line('y'.repeat(80)))
    assert.equal(body('Gavi\ndi Gavi'), line('Gavi di Gavi'))
    for (const none of [undefined, null, '', ' \n']) assert.equal(body(none), line('a wine'))
  }
})

test('a blocked phrase is replaced: "Someone" for a name, "a wine" for a wine', () => {
  // The last one matches only once it is cut.
  for (const phrase of ['Shit', 'kill\n yourself', `ok ${'x'.repeat(60)} porn`]) assert.equal(requestFrom(phrase), 'Someone sent you a friend request', phrase)
  assert.equal(requestFrom(`${'x'.repeat(34)} shitake`), 'Someone sent you a friend request')
  for (const [type, payload, line] of WINE_LINES) {
    assert.equal(buildPushMessage({ type, payload: { ...payload, wine_name: 'Old SHIT 2019' }, actorName: 'Alex' }).body, line('a wine'))
  }
  for (const fine of ['Scunthorpe Red', 'Shitake Hill']) assert.equal(requestFrom(fine), `${fine} sent you a friend request`)
})

test("the push function's blocked phrases are the app's", () => {
  const phrases = (file: string) => /BLOCKED_PHRASES = \[([^\]]*)\]/.exec(readFileSync(file, 'utf8'))![1].match(/'[^']+'/g)
  const app = phrases('src/lib/contentFilter.ts')
  assert.ok(app!.length > 5)
  assert.deepEqual(phrases('supabase/functions/_shared/pushMessage.ts'), app)
})

test('short, normal names read exactly as before in every kind of notice', () => {
  const badge = { badge_icon: '🍷', badge_title: 'First Pour', tier: 'gold' }
  const lines: [PushNotificationType, Record<string, unknown>, string][] = [
    ['reaction', { reaction_type: 'cheers', event_type: 'logged', wine_name: "Château d'Yquem 2015" }, "Zoë O'Neil reacted 🥂 to your wine log — Château d'Yquem 2015"],
    ['reaction', { reaction_type: 'fire', event_type: 'badge_unlock', milestone_title: 'Globetrotter' }, "Zoë O'Neil reacted 🔥 to your Globetrotter badge"],
    ['friend_request', {}, "Zoë O'Neil sent you a friend request"],
    ['friend_accepted', {}, "Zoë O'Neil accepted your friend request"],
    ['friend_badge_unlock', badge, "Zoë O'Neil earned 🍷 First Pour — Gold"],
    ['friend_journey_complete', { journey_icon: '🍇', journey_title: 'Riesling Run' }, "Zoë O'Neil completed 🍇 Riesling Run"],
    ['wine_with_friend', { wine_name: 'Gevrey-Chambertin 1er Cru "Les Cazetiers"' }, 'Zoë O\'Neil tried Gevrey-Chambertin 1er Cru "Les Cazetiers" with you'],
    ['referral_joined', {}, "Zoë O'Neil joined with your invite. You get a month of Pro when they subscribe."],
    ['referral_qualified', { role: 'invited' }, "Zoë O'Neil's invite counted. You have extra free AI scans."],
    ['referral_qualified', { role: 'referrer' }, "Zoë O'Neil rated a wine with your invite. You get a month of Pro when they subscribe."],
  ]
  assert.deepEqual([...new Set(lines.map(([type]) => type))].sort(), [...TYPES].sort())
  for (const [type, payload, line] of lines) assert.equal(buildPushMessage({ type, payload, actorName: "Zoë O'Neil" }).body, line)
  assert.equal(requestFrom('👨‍👩‍👧 Lee'), '👨‍👩‍👧 Lee sent you a friend request')
})

test('invisible and direction characters are taken out before the blank and blocked-phrase checks', () => {
  const someone = 'Someone sent you a friend request'
  for (const blank of ['\u200B', '\u200D', '\u200C\u2060', '\u202E\u2066', '\u00AD\u3164', '\uFE0F', '\u{E0041}']) assert.equal(requestFrom(blank), someone, JSON.stringify(blank))
  for (const hidden of ['sh\u200Bit', 'sh\u200Dit', 'sh\u200Cit', 'po\u00ADrn', 'sh\uFE0Fit', 'f\u2060uck', '\u202Eshit']) assert.equal(requestFrom(hidden), someone, JSON.stringify(hidden))
  assert.equal(requestFrom('Al\u202Eex\u200B \u2067Mo\u200Dreau\u200F'), 'Alex Moreau sent you a friend request')
})

test('joiners that shape emoji and names are kept', () => {
  const names = [
    '👨‍👩‍👧 Lee',
    '🧑🏽‍🦰 Ana',
    '🏳️‍🌈 Sam',
    '🐈‍⬛ Kit',
    '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} Ewan',
    'علی\u200Cرضا',
    'ശ്രീമാന\u0D4D\u200D',
  ]
  for (const name of names) assert.equal(requestFrom(name), `${name} sent you a friend request`, JSON.stringify(name))
})
