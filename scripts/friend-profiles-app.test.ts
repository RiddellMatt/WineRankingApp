import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

/**
 * Issue #593: what the app asks for about other people, and what it says past
 * the lookup limit. The real data code and supabase-js, with the network
 * answered here. Who may read what is in friend-profile-access.test.ts.
 */

const ME = '11111111-1111-4111-8111-111111111111'
const ALEX = '22222222-2222-4222-8222-222222222222'

type Asked = { path: string; select: string | null; body: unknown }
let asked: Asked[] = []
let answers: Record<string, () => Response> = {}

const g = globalThis as Record<string, unknown>
const stored = new Map<string, string>()
g.localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k), key: (n: number) => [...stored.keys()][n] ?? null, get length() { return stored.size } }
g.__supabase = createClient('https://example.test', 'public-key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: async (input, init) => {
      const url = new URL(String(input))
      const path = url.pathname.replace('/rest/v1/', '').replace('/auth/v1/', '')
      asked.push({ path, select: url.searchParams.get('select'), body: init?.body ? JSON.parse(String(init.body)) : null })
      const answer = answers[path]
      if (!answer) throw new Error(`Nothing answers ${path}`)
      return answer()
    },
  },
})

const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  plugins: [
    {
      name: 'fake-supabase',
      enforce: 'pre',
      load: (id) =>
        id.endsWith('/src/lib/supabase.ts')
          ? 'export const isSupabaseConfigured = true\nexport const getSupabase = () => globalThis.__supabase'
          : undefined,
    },
  ],
})
const friendsDb = await server.ssrLoadModule('/src/lib/friendsDb.ts')
const profileDb = await server.ssrLoadModule('/src/lib/profileDb.ts')
const notificationsDb = await server.ssrLoadModule('/src/lib/notificationsDb.ts')
const addresses = await server.ssrLoadModule('/src/lib/friendRequestAddresses.ts')
const clearLocal = await server.ssrLoadModule('/src/lib/clearLocalAccount.ts')
const activityFeed = await server.ssrLoadModule('/src/lib/activityFeed.ts')
test.after(() => server.close())
test.beforeEach(() => {
  asked = []
  answers = {}
  stored.clear()
})

const alexRow = { id: ALEX, display_name: 'Alex', avatar_url: null }
const alex = { id: ALEX, displayName: 'Alex', avatarUrl: undefined }
const friendship = { id: 'f1', requester_id: ME, addressee_id: ALEX, status: 'accepted', created_at: '2026-12-01T00:00:00Z' }
const wine = { id: 'w1', user_id: ALEX, name: 'Barolo', status: 'tried', added_at: 1, with_friend_ids: [] }
/** PostgREST's answer when a function isn't in the database. */
const noFunction = () => Response.json({ code: 'PGRST202', message: 'Could not find the function public.friend_profiles(ids) in the schema cache', details: null, hint: null }, { status: 404 })

test('friends, the feed and notifications ask friend_profiles for id, name and photo, and read no profile row', async () => {
  answers = {
    friendships: () => Response.json([friendship]),
    wines: () => Response.json([wine]),
    activity_events: () => Response.json([]),
    notifications: () => Response.json([{ id: 'n1', type: 'friend_accepted', actor_id: ALEX, payload: {}, read_at: null, created_at: '2026-12-01T00:00:00Z' }]),
    'rpc/friend_profiles': () => Response.json([alexRow]),
  }
  const [friend] = await friendsDb.fetchFriendships(ME)
  assert.deepEqual(friend.friend, alex)
  const [post] = await activityFeed.fetchFriendActivity([ALEX])
  assert.deepEqual(post.actor, alex)
  const [notification] = await notificationsDb.fetchNotifications()
  assert.deepEqual(notification.actor, alex)

  const profileAsks = asked.filter(({ path }) => path === 'rpc/friend_profiles')
  assert.equal(profileAsks.length, 3)
  for (const ask of profileAsks) assert.deepEqual(ask, { path: 'rpc/friend_profiles', select: 'id,display_name,avatar_url', body: { ids: [ALEX] } })
  assert.equal(asked.some(({ path }) => path === 'profiles'), false)
})

test("a friend's taste card comes from friend_profiles, and your own from your row", async () => {
  answers = { 'rpc/friend_profiles': () => Response.json([]), profiles: () => Response.json([]) }
  assert.equal(await profileDb.fetchFriendTastePrior(ALEX), null)
  assert.deepEqual(asked, [{ path: 'rpc/friend_profiles', select: 'taste_prior', body: { ids: [ALEX] } }])
  asked = []
  await profileDb.fetchTastePrior(ME)
  assert.deepEqual(asked.map(({ path }) => path), ['profiles'])
})

test('before the migration is applied, friends still have names, and no email is asked for', async () => {
  answers = { friendships: () => Response.json([friendship]), 'rpc/friend_profiles': noFunction, profiles: () => Response.json([alexRow]) }
  const [friend] = await friendsDb.fetchFriendships(ME)
  assert.deepEqual(friend.friend, alex)
  await profileDb.fetchFriendTastePrior(ALEX)
  assert.deepEqual(asked.filter(({ path }) => path === 'profiles').map(({ select }) => select), ['id,display_name,avatar_url', 'taste_prior'])
})

test('any other failure is not hidden behind the old read', async () => {
  answers = { 'rpc/friend_profiles': () => Response.json({ code: '57014', message: 'canceling statement due to statement timeout' }, { status: 500 }) }
  await assert.rejects(profileDb.fetchProfilesByIds([ALEX]), { code: '57014' })
  assert.deepEqual(asked.map(({ path }) => path), ['rpc/friend_profiles'])
})

const LOOKUP = '/functions/v1/find-friend'
const lookup = () => friendsDb.findProfileByEmail('alex@example.com').then(() => null, (error: unknown) => error)

test('a lookup goes to the find-friend function, never straight to the database', async () => {
  answers = { [LOOKUP]: () => Response.json({ profile: { ...alexRow, email: 'alex@example.com' } }) }
  assert.deepEqual(await friendsDb.findProfileByEmail(' alex@example.com '), alex, 'and drops anything but the shared fields')
  assert.deepEqual(asked, [{ path: LOOKUP, select: null, body: { email: 'alex@example.com' } }])
  answers = { [LOOKUP]: () => Response.json({ profile: null }) }
  assert.equal(await friendsDb.findProfileByEmail('nobody@example.com'), null)
})

test('past the limit the message says when to try again; other failures keep theirs', async () => {
  answers = { [LOOKUP]: () => Response.json({ error: 'server words', code: 'rate_limited' }, { status: 429 }) }
  const refused = await lookup()
  assert.equal(asked.length, 1, 'not sent again')
  assert.equal(friendsDb.friendRequestFailureMessage(refused), 'Too many tries. Try again tomorrow.')
  for (const failed of [Response.json({ error: 'raw' }, { status: 500 }), new Response('Not Found', { status: 404 })]) {
    answers = { [LOOKUP]: () => failed }
    assert.equal(friendsDb.friendRequestFailureMessage(await lookup()), "Couldn't send the request. Please try again.")
  }
  answers = { [LOOKUP]: () => { throw new TypeError('Failed to fetch') } }
  assert.match(friendsDb.friendRequestFailureMessage(await lookup()), /offline or the connection dropped/)
})

test('a sent request returns its id, to keep the typed address by', async () => {
  const client = g.__supabase as { auth: { getUser: () => Promise<unknown> } }
  client.auth.getUser = async () => ({ data: { user: { id: ME } } })
  answers = { friendships: () => Response.json({ id: 'f9' }, { status: 201 }) }
  assert.equal(await friendsDb.sendFriendRequest(ALEX), 'f9')
  assert.deepEqual(asked, [{ path: 'friendships', select: 'id', body: { requester_id: ME, addressee_id: ALEX, status: 'pending' } }])
})

test('with too many requests waiting, the message says to cancel some, and nothing is sent again', async () => {
  const client = g.__supabase as { auth: { getUser: () => Promise<unknown> } }
  client.auth.getUser = async () => ({ data: { user: { id: ME } } })
  answers = { friendships: () => Response.json({ code: 'PT429', message: 'server words', details: null, hint: null }, { status: 429 }) }
  const refused = await friendsDb.sendFriendRequest(ALEX).then(() => null, (error: unknown) => error)
  assert.equal(asked.length, 1)
  assert.equal(friendsDb.friendRequestFailureMessage(refused), 'You have a lot of requests waiting. Cancel some, then try again.')
})

test('typed addresses stay on this phone, for one account, while the request waits', () => {
  addresses.rememberFriendRequestAddress(ME, 'f1', ' sam@example.com ', [])
  addresses.rememberFriendRequestAddress(ME, 'f2', 'sam.b@example.com', ['f1'])
  assert.deepEqual(addresses.friendRequestAddresses(ME), { f1: 'sam@example.com', f2: 'sam.b@example.com' })
  addresses.rememberFriendRequestAddress(ME, 'f3', 'kim@example.com', ['f2'])
  assert.deepEqual(addresses.friendRequestAddresses(ME), { f2: 'sam.b@example.com', f3: 'kim@example.com' }, 'f1 was answered or cancelled')
  assert.deepEqual(asked, [], 'nothing is sent')

  assert.deepEqual(addresses.friendRequestAddresses(ALEX), {}, 'someone else signed in')
  assert.deepEqual(addresses.friendRequestAddresses(ME), {}, 'and the first account\'s are gone')

  addresses.rememberFriendRequestAddress(ME, 'f1', 'sam@example.com', [])
  clearLocal.clearLocalAccountData(ALEX)
  assert.equal(stored.size, 1, 'not with someone else’s')
  clearLocal.clearLocalAccountData(ME)
  assert.equal(stored.size, 0, 'cleared with the account')

  stored.set('decanti.friend-request-addresses.v1', '{broken')
  assert.deepEqual(addresses.friendRequestAddresses(ME), {})
})

test('a cancelled or answered request forgets its address at once', () => {
  const key = 'decanti.friend-request-addresses.v1'
  addresses.rememberFriendRequestAddress(ME, 'f1', 'sam@example.com', [])
  addresses.rememberFriendRequestAddress(ME, 'f2', 'kim@example.com', ['f1'])
  addresses.forgetFriendRequestAddress(ME, ['f1', 'never-sent-here'])
  assert.deepEqual(JSON.parse(stored.get(key) ?? 'null'), { userId: ME, addresses: { f2: 'kim@example.com' } })
  addresses.forgetFriendRequestAddress(ME, ['f2'])
  assert.equal(stored.size, 0, 'nothing is left behind')
})

test('someone without a name is never shown by their email', () => {
  assert.equal(friendsDb.friendDisplayLabel({ id: ALEX, displayName: ' ', email: 'alex@example.com' }), 'Someone')
})
