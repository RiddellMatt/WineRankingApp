import assert from 'node:assert/strict'
import { BACKEND, SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { BUSY, buyPro, later, offerButton, offerGone, proSheetOf, savedCopy, withGuestOffer, tab, wineCard } from '../check-helpers.mjs'

export const name = 'guest photos: once a guest’s wines are added, their photos are copied into the account and still load when the guest account is deleted (#947)'

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const PUBLIC = `${BACKEND}/storage/v1/object/public/wine-photos/`
const TICKET = 'c'.repeat(64)
const file = (n) => `99999999-0000-4000-8000-00000000000${n}.jpg`
const guestPhoto = (n) => `${USER_ID}/88888888-0000-4000-8000-000000000001/${file(n)}`
const CORS = { 'access-control-allow-origin': '*' }

/**
 * Photos by path, and the ticket calls, in order. `tickets: false`: a server from before them.
 * `uploaded` waits before an upload is answered, `listed` hears a folder being listed, and
 * `unreachable` photos don't load.
 */
function photoStore({ tickets = true } = {}) {
  const store = { photos: new Set([guestPhoto(1), guestPhoto(2)]), calls: [], fail: false, copying: 0, uploaded: async () => {}, listed: () => {}, unreachable: () => false }
  store.listen = async (page) => {
    await page.context().route(/\/storage\/v1\/object\/(public\/|list\/)?wine-photos(\/|$)/, async (route) => {
      const request = route.request()
      if (request.method() === 'OPTIONS') return route.fallback()
      const path = request.url().split('/wine-photos/')[1]
      if (request.url().includes('/object/list/')) {
        const { prefix } = request.postDataJSON()
        store.listed(prefix)
        return route.fulfill({ headers: CORS, json: [...store.photos].filter((name) => name.startsWith(`${prefix}/`)).map((name) => ({ id: name, name: name.slice(prefix.length + 1) })) })
      }
      if (request.method() === 'DELETE') {
        for (const name of request.postDataJSON().prefixes) store.photos.delete(name)
        return route.fulfill({ headers: CORS, json: [] })
      }
      if (request.method() === 'GET') {
        if (store.unreachable(path)) return route.abort('internetdisconnected')
        return store.photos.has(path)
          ? route.fulfill({ headers: CORS, contentType: 'image/png', body: PIXEL })
          : route.fulfill({ status: 400, headers: CORS, json: { statusCode: '404', error: 'not_found', message: 'Object not found' } })
      }
      if (request.method() !== 'POST') return route.fallback()
      store.copying++
      if (store.fail) return route.fulfill({ status: BUSY.status, headers: CORS, json: BUSY.body })
      store.photos.add(path)
      await store.uploaded(path)
      return route.fulfill({ headers: CORS, json: { Id: '1', Key: path } })
    })
    await page.context().route(/\/rpc\/(request_guest_move_ticket|hand_in_guest_move|finish_guest_move)$/, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback()
      const what = route.request().url().split('/').at(-1)
      const args = route.request().postDataJSON()
      store.calls.push(what)
      if (!tickets) return route.fulfill({ status: 404, headers: CORS, json: { code: 'PGRST202', message: 'no such function' } })
      assert.equal(args.for_guest ?? args.for_account, what === 'request_guest_move_ticket' ? USER_ID : SECOND_USER_ID)
      if (args.ticket) assert.equal(args.ticket, TICKET)
      return route.fulfill({ headers: CORS, json: what === 'request_guest_move_ticket' ? TICKET : true })
    })
    // The guest's cellar was open before anyone listened.
    await page.reload()
    await wineCard(page, 'Mine 1').waitFor({ timeout: 15_000 })
    await later(500)
  }
  return store
}
const GUEST = [['Mine 1', { photo_urls: [guestPhoto(1), guestPhoto(2)].map((path) => PUBLIC + path) }], 'Mine 2']
const mine = (account) => account.all().find((row) => row.name === 'Mine 1')
const copies = (account) => [1, 2].map((n) => `${PUBLIC}${SECOND_USER_ID}/${mine(account).id}/${file(n)}`)
async function until(what, isSo) {
  for (const end = Date.now() + 20_000; Date.now() < end; await later(200)) if (await isSo()) return
  assert.fail(`not in time: ${what}`)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const messages = (page) => page.locator('.toast, .cellar-load-error').count()

export const check = async () => {
  for (const tickets of [true, false]) {
    const store = photoStore({ tickets })
    await withGuestOffer({ cellar: 3, guest: GUEST, first: store.listen }, async (page, account) => {
      // The app is closed and opened between the guest and the answer.
      await page.reload()
      await offerButton(page, 'Add 2 wines').waitFor({ timeout: 15_000 })
      store.fail = true
      await offerButton(page, 'Add 2 wines').click()
      await offerGone(page)
      assert.deepEqual(mine(account).photo_urls, GUEST[0][1].photo_urls, 'saved without waiting for a copy')
      await until('a copy that fails', () => store.copying > 0)
      await later(1000)
      assert.deepEqual(mine(account).photo_urls, GUEST[0][1].photo_urls, 'the old addresses stay')
      assert.equal(await messages(page), 0, 'and nothing is said')

      store.fail = false
      await page.reload()
      await until('both photos copied', () => same(mine(account).photo_urls, copies(account)))
      if (tickets) await until('finished', () => store.calls.at(-1) === 'finish_guest_move')
      const { id: _, photo_urls: __, ...rest } = mine(account)
      assert.equal(rest.name, 'Mine 1')
      if (tickets) assert.deepEqual(store.calls, ['request_guest_move_ticket', 'hand_in_guest_move', 'finish_guest_move'])
      assert.equal(await messages(page), 0)
      assert.ok(!(await savedCopy(page, SECOND_USER_ID)).includes(`/wine-photos/${USER_ID}/`), 'the phone’s copy has the new addresses too')

      // The guest account goes, and its photos with it.
      for (const path of [...store.photos]) if (path.startsWith(USER_ID)) store.photos.delete(path)
      store.copying = 0
      await page.reload()
      await wineCard(page, 'Mine 1').click()
      const pictures = page.locator(`img[src*="/wine-photos/${SECOND_USER_ID}/"]`)
      await pictures.first().waitFor({ timeout: 10_000 })
      await until('the pictures', () => pictures.evaluateAll((all) => all.length > 0 && all.every((img) => img.complete && img.naturalWidth > 0)))
      await later(4000)
      assert.equal(store.copying, 0, 'nothing is copied twice')
    })
  }

  // "Not now": nothing moved, so nothing is handed in.
  const declined = photoStore()
  await withGuestOffer({ cellar: 3, guest: GUEST, first: declined.listen }, async (page) => {
    await offerButton(page, 'Not now').click()
    await offerGone(page)
    await later(4000)
    assert.deepEqual(declined.calls, ['request_guest_move_ticket'])
    assert.equal(declined.copying, 0)
  })

  // Held for Pro: copied while they wait.
  const waiting = photoStore()
  await withGuestOffer({ cellar: 20, guest: GUEST, first: waiting.listen }, async (page, account, everyWine) => {
    await offerButton(page, 'Keep for later').click()
    await offerGone(page)
    await until('finished', () => waiting.calls.at(-1) === 'finish_guest_move')
    for (const path of [...waiting.photos]) if (path.startsWith(USER_ID)) waiting.photos.delete(path)
    await everyWine(['Mine 1', 'Mine 2'])
    assert.deepEqual(mine(account).photo_urls, copies(account))
    assert.ok(copies(account).every((url) => waiting.photos.has(url.slice(PUBLIC.length))))
  })

  // Pro is bought while a photo is being copied, and the send of the held wines finds the copy.
  const buying = photoStore()
  await withGuestOffer({ cellar: 20, guest: GUEST, first: buying.listen }, async (page, account) => {
    const up = Promise.withResolvers()
    const listed = Promise.withResolvers()
    let copied = false
    buying.uploaded = async () => {
      if (copied) return
      copied = true
      up.resolve()
      await listed.promise
    }
    buying.listed = (prefix) => void (copied && prefix.startsWith(SECOND_USER_ID) && listed.resolve())
    // The wine's row takes a while to be saved.
    account.before = async (request) => void (request.method === 'POST' && (await later(2000)))
    await offerButton(page, 'Go Pro, bring all').click()
    await proSheetOf(page).waitFor()
    await up.promise
    await buyPro(page)
    await until('the held wines in the account', () => mine(account))
    await later(1000)
    const lost = () => mine(account).photo_urls.filter((url) => !buying.photos.has(url.slice(PUBLIC.length)))
    assert.deepEqual(lost(), [], 'every address has its file')
    account.before = undefined
    await page.reload()
    await until('both photos copied', () => same(mine(account).photo_urls, copies(account)))
    assert.deepEqual(lost(), [])
  })

  // The address changes while the wine is open, and the new one doesn't load: the picture stays.
  const changing = photoStore()
  await withGuestOffer({ cellar: 3, guest: GUEST, first: changing.listen }, async (page, account) => {
    const open = Promise.withResolvers()
    changing.uploaded = () => open.promise
    changing.unreachable = (path) => path.startsWith(SECOND_USER_ID)
    await offerButton(page, 'Add 2 wines').click()
    await offerGone(page)
    await tab(page, 'Cellar')
    await wineCard(page, 'Mine 1').click()
    const thumbs = page.locator('.wine-photo-thumb img')
    const shown = (pictures) => pictures.evaluateAll((all) => all.map((img) => [img.getAttribute('src'), img.complete && img.naturalWidth > 0]))
    const old = GUEST[0][1].photo_urls
    await until('the pictures', async () => same(await shown(thumbs), old.map((url) => [url, true])))
    await page.getByRole('button', { name: 'Open photo 1', exact: true }).click()
    const large = page.locator('.wine-photo-lightbox img')
    await until('the large picture', async () => same(await shown(large), [[old[0], true]]))
    open.resolve()
    await until('both photos copied', () => same(mine(account).photo_urls, copies(account)))
    await later(2000)
    assert.deepEqual(await shown(thumbs), old.map((url) => [url, true]))
    assert.deepEqual(await shown(large), [[old[0], true]])
    // Another photo never stands in for the one asked for.
    await page.getByRole('button', { name: 'Next photo' }).click()
    await later(1000)
    assert.deepEqual(await shown(large), [[copies(account)[1], false]])
  })
}
