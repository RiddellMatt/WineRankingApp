import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'
import type { ActivityEvent } from '../src/lib/activityFeed'
import type { BlockedPerson } from '../src/lib/blocksDb'
import type { Friendship } from '../src/lib/friendsDb'

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { acceptedFriendIds, messageLine, NO_FRIEND_LISTS, postsByFriends, shownFriendships, withBlocked, withLists, withoutRequest, withUnblocked } =
  (await vite.ssrLoadModule('/src/lib/friendLists.ts')) as typeof import('../src/lib/friendLists')
const { createFriendCircle } = (await vite.ssrLoadModule('/src/lib/friendCircle.ts')) as typeof import('../src/lib/friendCircle')
test.after(() => vite.close())

// What Social lists after a block, a return to the app or an unblock, whatever the next read does (#755).

const ME = 'me'
const friendship = (id: string, status: Friendship['status'] = 'accepted'): Friendship => ({
  id: `f-${id}`, requesterId: ME, addresseeId: id, status, createdAt: '', friend: { id, displayName: id },
})
const list = (...ids: string[]) => ids.map((id) => friendship(id))
const person = (id: string): BlockedPerson => ({ id, displayName: id, createdAt: '' })
const read = (at: number) => ({ userId: ME, at })
const post = (id: string, type: ActivityEvent['type'] = 'logged'): ActivityEvent => ({ id: `${id}-${type}`, type, at: 0, actor: { id, displayName: id } })
const POSTS = [post('alex'), post('alex', 'saved_to_try'), post('alex', 'badge_unlock'), post('alex', 'journey_complete'), post('kim')]
const none = new Map<string, number>()

/** What the panel shows for these lists: friends, posts and blocked people. */
function screen(lists: typeof NO_FRIEND_LISTS, gone: ReadonlyMap<string, number> = none) {
  const friends = acceptedFriendIds(shownFriendships(lists, ME, gone), ME)
  return { friends, posts: postsByFriends(POSTS, friends).map((p) => p.id), blocked: lists.blocked.map((p) => p.id) }
}
const both = () => withLists(NO_FRIEND_LISTS, read(1), list('alex', 'kim'), [])

test('a block takes the person and every kind of post at once, with no read after it', () => {
  assert.equal(screen(both()).posts.length, 5)
  const lists = withBlocked(both(), person('alex'), 3)
  assert.deepEqual(screen(lists, new Map([['alex', 2]])), { friends: ['kim'], posts: ['kim-logged'], blocked: ['alex'] })
})

test('a removal does the same, for a friend whose profile did not load too', () => {
  const lists = withLists(NO_FRIEND_LISTS, read(1), [{ ...friendship('alex'), friend: undefined }, friendship('kim')], [])
  assert.deepEqual(screen(lists).friends, ['alex', 'kim'])
  assert.deepEqual(screen(lists, new Map([['alex', 2]])).posts, ['kim-logged'])
})

test('a read asked for before the block brings nobody back, and a later one can', () => {
  const gone = new Map([['alex', 3]])
  const blocked = withBlocked(both(), person('alex'), 4)
  const late = withLists(blocked, read(2), list('alex', 'kim', 'lee'), [])
  assert.deepEqual(screen(late, gone), { friends: ['kim', 'lee'], posts: ['kim-logged'], blocked: ['alex'] }, 'the rest of the list still counts')
  assert.deepEqual(screen(withLists(late, read(5), list('alex', 'kim'), []), gone).friends, ['alex', 'kim'])
})

test('an unblock counts at once, and an older answer does not list them as blocked again', () => {
  const blocked = withLists(NO_FRIEND_LISTS, read(1), list('kim'), [person('alex'), person('lee')])
  const unblocked = withUnblocked(blocked, 'alex', 3)
  assert.deepEqual(screen(unblocked).blocked, ['lee'])
  assert.deepEqual(screen(withLists(unblocked, read(2), list('kim'), [person('alex')])).blocked, ['lee'])
  assert.deepEqual(screen(withLists(unblocked, read(4), list('alex', 'kim'), [person('lee')])), { friends: ['alex', 'kim'], posts: POSTS.map((p) => p.id), blocked: ['lee'] })
})

test('a return reads only friendships: the blocks stay, and a slower full read still fills them in', () => {
  const returned = withLists(withLists(NO_FRIEND_LISTS, read(1), list('alex'), [person('lee')]), read(3), list('kim'))
  assert.deepEqual(screen(returned), { friends: ['kim'], posts: ['kim-logged'], blocked: ['lee'] })
  assert.deepEqual(screen(withLists(returned, read(2), list('alex'), [])), { friends: ['kim'], posts: ['kim-logged'], blocked: [] })
})

test('a cancelled request stays gone when an older answer lands, and so does someone blocked before it', () => {
  const gone = new Map([['alex', 2]])
  const lists = withoutRequest(withLists(NO_FRIEND_LISTS, read(1), [...list('alex', 'kim'), friendship('lee', 'pending')], []), 'f-lee', 4, ME, gone)
  const late = withLists(lists, read(3), [...list('alex', 'kim'), friendship('lee', 'pending')])
  assert.deepEqual(shownFriendships(late, ME, gone).map((f) => f.id), ['f-kim'])
})

/** An open Social screen beside the app's own reads. */
function openSocial(server: { friends: string[]; fails?: boolean }) {
  const circle = createFriendCircle({
    async fetchFriendships() {
      if (server.fails) throw new Error('down')
      return list(...server.friends)
    },
    fetchFriendsTriedWines: async () => [],
  })
  circle.open(ME)
  let lists = NO_FRIEND_LISTS
  const close = circle.onList((r, rows) => {
    lists = withLists(lists, r, rows)
  })
  return { circle, close, shown: () => screen(lists, circle.current().gone) }
}

test('back in the app, open Social drops who blocked or removed this person and lists who accepted', async () => {
  const server = { friends: ['alex', 'kim'] }
  const { circle, close, shown } = openSocial(server)
  await circle.catchUp(ME)
  assert.deepEqual(shown().friends, ['alex', 'kim'])
  server.friends = ['kim', 'lee']
  await circle.catchUp(ME)
  assert.deepEqual(shown().friends, ['kim', 'lee'])
  assert.deepEqual(shown().posts, ['kim-logged'])
  close()
  server.friends = []
  await circle.catchUp(ME)
  assert.deepEqual(shown().friends, ['kim', 'lee'], 'closed: told nothing more')
})

test('back in the app without an answer, nothing changes', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const server = { friends: ['alex', 'kim'], fails: false }
  const { circle, shown } = openSocial(server)
  await circle.catchUp(ME)
  const before = shown()
  server.friends = []
  server.fails = true
  await circle.catchUp(ME)
  assert.deepEqual(shown(), before)
})

test('a slow return answer does not restore someone blocked meanwhile', async () => {
  const { circle, shown } = openSocial({ friends: ['alex', 'kim'] })
  const slow = circle.catchUp(ME)
  circle.drop(ME, 'alex')
  await slow
  assert.deepEqual(shown().friends, ['kim'])
})

test('a late success gives way to a newer action', () => {
  const takeLine = messageLine()
  const block = takeLine()
  const unblock = takeLine()
  assert.equal(unblock('success'), true)
  assert.equal(block('success'), false)
})

test('a failure is always said, late or not', () => {
  const takeLine = messageLine()
  const block = takeLine()
  const accept = takeLine()
  assert.equal(block('failure'), true)
  assert.equal(accept('failure'), true)
  const alone = takeLine()
  assert.equal(alone('success'), true)
})

test('clearing an older message does not wipe a failure said since the action was taken', () => {
  const takeLine = messageLine()
  const block = takeLine()
  const cancel = takeLine()
  block('failure')
  assert.equal(cancel('clear'), false)
  const next = takeLine()
  assert.equal(next('clear'), true)
  takeLine()
  assert.equal(next('clear'), false)
})

test('the panel writes each result through that rule', () => {
  const panel = readFileSync(new URL('../src/components/FriendsPanel.tsx', import.meta.url), 'utf8')
  const actions = panel.slice(panel.indexOf('async function handleAddFriend'), panel.indexOf('async function handleToggleReaction'))
  /** Every write to the line after an action's requests, with what guards it. A bare clear or reset as the action starts is not one. */
  const writes = actions.split('\n').filter((line) => /set(Error|Info)\((?!''\)$|null\)$|\(line\))/.test(line.trim()) || /if .*setError\(''\)/.test(line))
  assert.ok(writes.length > 0)
  for (const line of writes) {
    const kind = line.includes("setError('')") ? 'clear' : line.includes('setInfo(') ? 'success' : 'failure'
    assert.ok(line.includes(`if (may('${kind}')) set`), line.trim())
  }
  assert.equal(writes.filter((line) => line.includes("may('failure')")).length, 7)
})
