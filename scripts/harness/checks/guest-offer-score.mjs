import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { BUSY, DOWN, guestOffer, heldNames, later, offerButton, offerGone, offeredAgain, withGuestOffer } from '../check-helpers.mjs'

export const name = 'guest offer: a picked score goes onto the account’s unrated copy, with no second wine and no free place, whatever fails or changes meanwhile (#939)'

const wine = { winery: 'Guest', type: 'red', varietal: '', region: 'Napa, United States', price: null, rating: 7, ratingEnjoyment: 7, notes: 'mine', triedOn: '2026-03-04', purchasedAt: '', taste: {}, photos: [], status: 'tried', fromFile: true }

/** A free account with a full cellar, one of them "Picked" without a score, and a guest who holds it scored. */
const offer = (run) => {
  const set = {}
  return withGuestOffer({
    cellar: 19, guest: [],
    prepare: async (account, page) => {
      account.add(1, { name: 'Picked', winery: 'Guest', vintage: 2019, rating: 0, rating_enjoyment: 0, notes: 'theirs', tried_on: null })
      set.id = account.rows('Picked')[0].id
      await page.evaluate(([key, wines]) => localStorage.setItem(key, JSON.stringify(wines)), [`decanti.held-back-wines.v1.${USER_ID}`, [{ ...wine, id: crypto.randomUUID(), name: 'Picked', vintage: 2019, addedAt: 1 }]])
    },
  }, (page, account) => run(page, account, set.id))
}
const copies = (account) => account.rows('Picked').map((row) => [row.id, Number(row.rating), row.tried_on, row.notes])
const scored = (id) => [[id, 7, '2026-03-04', 'mine\n\ntheirs']]
const rateRead = ({ method, url }) => method === 'GET' && url.searchParams.get('id')?.startsWith('in.')
const bring = (page) => offerButton(page, 'Add 1 wine').click()
const settled = async (page, account, expected) => {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline && JSON.stringify(copies(account)) !== JSON.stringify(expected)) await later(200)
  assert.deepEqual([copies(account), await heldNames(page, SECOND_USER_ID), account.total()], [expected, [], 20])
}

export const check = async () => {
  await offer(async (page, account, id) => {
    await bring(page)
    await offerGone(page)
    await settled(page, account, scored(id))
    assert.ok((await page.getByText('Added your score to 1 wine in your cellar.').count()) > 0)
  })

  // The read times out or fails: the offer stays, and nothing has changed. The next tap does it.
  await offer(async (page, account, id) => {
    let down = true
    account.before = (request) => (down && rateRead(request) ? DOWN : undefined)
    await bring(page)
    await later(2000)
    assert.equal(await guestOffer(page).count(), 1)
    assert.deepEqual(copies(account), [[id, 0, null, 'theirs']])
    down = false
    await bring(page)
    await offerGone(page)
    await settled(page, account, scored(id))
  })

  // Failed, then "Not now": a score is still something to add, so it is offered again at the next launch (#946).
  await offer(async (page, account, id) => {
    account.before = (request) => (rateRead(request) ? DOWN : undefined)
    await bring(page)
    await later(2000)
    await offerButton(page, 'Not now').click()
    await offerGone(page)
    account.before = undefined
    assert.equal(await offeredAgain(page), true)
    await bring(page)
    await offerGone(page)
    await settled(page, account, scored(id))
  })

  // The save fails: the score waits in the phone's queue and arrives.
  await offer(async (page, account, id) => {
    let down = true
    account.before = ({ method }) => (down && method === 'POST' ? BUSY : undefined)
    await bring(page)
    await offerGone(page)
    await later(1500)
    assert.deepEqual(copies(account), [[id, 0, null, 'theirs']])
    down = false
    await page.reload()
    await settled(page, account, scored(id))
  })

  // Deleted on another phone meanwhile: the guest's wine goes in with its score, once.
  await offer(async (page, account) => {
    let once = true
    account.before = (request) => {
      if (once && rateRead(request)) {
        once = false
        account.remove('Picked')
      }
    }
    await bring(page)
    await later(2000)
    if (await guestOffer(page).count()) await bring(page)
    await offerGone(page)
    await later(2000)
    assert.deepEqual(account.rows('Picked').map((row) => [Number(row.rating), row.tried_on, row.notes]), [[7, '2026-03-04', 'mine']])
    assert.equal(account.total(), 20)
  })

  // Rated, or its note edited, on another phone meanwhile: that score stands; an edited note is kept beside the guest's.
  for (const [change, expected] of [
    [{ rating: 5, rating_enjoyment: 5 }, (id) => [[id, 5, null, 'theirs']]],
    [{ notes: 'edited' }, (id) => [[id, 7, '2026-03-04', 'mine\n\nedited']]],
  ]) {
    await offer(async (page, account, id) => {
      let once = true
      account.before = (request) => {
        if (once && rateRead(request)) {
          once = false
          account.edit(id, change)
        }
      }
      await bring(page)
      await offerGone(page)
      await later(2000)
      await settled(page, account, expected(id))
    })
  }
}
