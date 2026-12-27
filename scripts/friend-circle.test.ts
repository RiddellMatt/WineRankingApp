import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import type { Friendship } from '../src/lib/friendsDb'
import type { Wine } from '../src/types'

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { createFriendCircle, friendIdsOf, openCircle, withFriendList, withFriendWines, withoutFriend } =
  (await vite.ssrLoadModule('/src/lib/friendCircle.ts')) as typeof import('../src/lib/friendCircle')
test.after(() => vite.close())

// Whose ratings show after a block, a removal or a new friend (#738).

const ME = 'me'
const friendship = (id: string, status: Friendship['status'] = 'accepted'): Friendship => ({
  id: `f-${id}`, requesterId: ME, addresseeId: id, status, createdAt: '', friend: { id, displayName: id.toUpperCase() },
})
const list = (...ids: string[]) => ids.map((id) => friendship(id))
const rated = (...ids: string[]) => ids.map((id) => ({ userId: id, wine: { id: `w-${id}`, name: 'Barolo' } as Wine }))
const read = (at: number, userId = ME) => ({ userId, at })
const shown = (circle: { wines: { friendName: string }[] }) => circle.wines.map((w) => w.friendName)

/** Sam and Alex, with their wines, read as numbers 1 and 2. */
const both = () => withFriendWines(withFriendList(openCircle(ME), read(1), list('sam', 'alex')), read(2), ['sam', 'alex'], rated('sam', 'alex'))

test('a block or removal takes the name and the wines, and leaves the others', () => {
  const circle = withoutFriend(both(), ME, 'sam', 3)
  assert.deepEqual([...circle.names], [['alex', 'ALEX'], [ME, 'You']])
  assert.deepEqual(shown(circle), ['ALEX'])
})

test('an answer to a read started before the block cannot bring them back', () => {
  let circle = withoutFriend(both(), ME, 'sam', 5)
  circle = withFriendList(circle, read(3), list('sam', 'alex', 'kim'))
  assert.deepEqual(friendIdsOf(circle), ['alex', 'kim'], 'the rest of the list still counts')
  circle = withFriendWines(circle, read(4), ['sam', 'alex'], rated('sam', 'alex'))
  assert.deepEqual(shown(circle), ['ALEX'])
})

test('a read started after an unblock brings them back', () => {
  let circle = withoutFriend(both(), ME, 'sam', 3)
  circle = withFriendList(circle, read(4), list('sam', 'alex'))
  assert.deepEqual([...circle.winesReadFor], ['alex'], "Sam's wines have to be read again")
  circle = withFriendWines(circle, read(5), ['sam', 'alex'], rated('sam', 'alex'))
  assert.deepEqual(shown(circle), ['SAM', 'ALEX'])
})

test('an older answer never replaces a newer one', () => {
  const circle = withFriendList(both(), read(6), list('alex'))
  assert.equal(withFriendList(circle, read(5), list('sam', 'alex')), circle)
  assert.equal(withFriendWines(circle, read(2), ['sam'], rated('sam')), circle)
})

test('another account gets nothing of the last one', () => {
  const next = openCircle('other', 2)
  assert.equal(withFriendList(next, read(3), list('sam')), next)
  assert.equal(withFriendWines(next, read(3), ['sam'], rated('sam')), next)
  assert.equal(withoutFriend(next, ME, 'sam', 3), next)
  // The same person signed in again: what was asked before the sign-out is still ignored.
  const again = openCircle(ME, 5)
  assert.equal(withFriendList(again, read(4), list('sam')), again)
})

test('no friends left: only "You", and no wines', () => {
  const circle = withFriendList(both(), read(3), [friendship('sam', 'pending')])
  assert.deepEqual([...circle.names], [[ME, 'You']])
  assert.deepEqual(circle.wines, [])
})

test('the same friends keep the same wines array', () => {
  const circle = both()
  assert.equal(withFriendList(circle, read(3), list('sam', 'alex')).wines, circle.wines)
})

/** A server whose answers can be held back or made to fail. */
function server(...friends: string[]) {
  const s = {
    friends, listFails: false, winesFail: false, wineReads: [] as string[][],
    hold: null as Promise<void> | null,
  }
  const circle = createFriendCircle({
    async fetchFriendships() {
      const answer = list(...s.friends)
      await s.hold
      if (s.listFails) throw new Error('down')
      return answer
    },
    async fetchFriendsTriedWines(ids) {
      s.wineReads.push(ids)
      const answer = rated(...ids.filter((id) => s.friends.includes(id)))
      await s.hold
      if (s.winesFail) throw new Error('down')
      return answer
    },
  })
  circle.open(ME)
  return { s, circle }
}
const settle = () => new Promise((resolve) => setImmediate(resolve))
/** What the Friends list does after an answer, an unblock, opening or a pull. */
function listRead(circle: ReturnType<typeof createFriendCircle>, ...ids: string[]) {
  return circle.takeList(circle.startRead(ME), list(...ids))
}

test('a new friend, and a swap that keeps the count, read the wines at once', async () => {
  const { s, circle } = server('sam')
  await circle.catchUp(ME)
  await settle()
  assert.deepEqual(shown(circle.current()), ['SAM'])
  s.friends = ['kim']
  listRead(circle, 'kim')
  assert.deepEqual(shown(circle.current()), [], 'Sam goes before any wines are read')
  await settle()
  assert.deepEqual(shown(circle.current()), ['KIM'])
  listRead(circle, 'kim')
  assert.equal(s.wineReads.length, 2, 'the same friends: nothing more to read')
})

test('a failed read keeps what is shown, and the next one makes up for it', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { s, circle } = server('sam')
  await circle.catchUp(ME)
  await settle()
  s.friends = ['sam', 'kim']
  s.winesFail = true
  listRead(circle, 'sam', 'kim')
  await settle()
  assert.deepEqual(shown(circle.current()), ['SAM'])
  s.listFails = true
  await circle.catchUp(ME)
  assert.deepEqual(shown(circle.current()), ['SAM'])
  s.winesFail = false
  listRead(circle, 'sam', 'kim')
  await settle()
  assert.deepEqual(shown(circle.current()), ['SAM', 'KIM'])
})

test('a slow catch-up keeps the line, and loses to a block made meanwhile', async () => {
  const { s, circle } = server('sam', 'alex')
  await circle.catchUp(ME)
  await settle()
  let release = () => {}
  s.hold = new Promise((resolve) => (release = resolve))
  const slow = circle.catchUp(ME)
  await settle()
  assert.deepEqual(shown(circle.current()), ['SAM', 'ALEX'])
  circle.drop(ME, 'sam')
  assert.deepEqual(shown(circle.current()), ['ALEX'])
  release()
  await slow
  await settle()
  assert.deepEqual(shown(circle.current()), ['ALEX'])
})

test('an answer that lands after signing out is ignored', async () => {
  const { s, circle } = server('sam')
  let release = () => {}
  s.hold = new Promise((resolve) => (release = resolve))
  const late = circle.catchUp(ME)
  circle.open(null)
  release()
  await late
  assert.equal(circle.current().names.size, 0)
  circle.open(ME)
  assert.equal(circle.current().names.size, 0)
})
