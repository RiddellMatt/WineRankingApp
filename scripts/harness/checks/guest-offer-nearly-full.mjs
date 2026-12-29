import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { broughtNames, buyPro, closePro, guestOffer, heldNames, offerButton, offerGone, offerWords, offeredAgain, proSheetOf, withGuestOffer } from '../check-helpers.mjs'

export const name = 'guest offer: a nearly full or full free account takes what fits and holds the rest, and at Pro every wine is there once (#897)'

const held = async (page) => (await heldNames(page, SECOND_USER_ID)).sort()
const FOUR = ['A', 'B', 'C', 'D']
const saved = (name) => [name, { status: 'wishlist', rating: 0, rating_enjoyment: 0, tried_on: null }]
const WAIT = {
  one: 'The other one stays on this device and goes in as soon as you go Pro.',
  two: 'The other 2 stay on this device and go in as soon as you go Pro.',
}
const noToast = async (page) => assert.equal(await page.locator('.toast').filter({ hasText: /stay|Couldn/ }).count(), 0)

export const check = async () => {
  // 1. Nearly full: the 2 oldest go in, whatever order they were given in.
  await withGuestOffer({ cellar: 18, guest: [['New', { added_at: 3 }], ['Old', { added_at: 1 }], ['Middle', { added_at: 2 }]] }, async (page, account, everyWine) => {
    assert.equal(await offerWords(page), `You have 3 wines on this device. Your free cellar has room for 2, so we'll bring those now. ${WAIT.one}`)
    await offerButton(page, 'Bring 2').click()
    await offerGone(page)
    await noToast(page)
    assert.deepEqual([broughtNames(account), await held(page), account.total()], [['Middle', 'Old'], ['New'], 20])
    assert.equal(await offeredAgain(page), false)
    await everyWine(['New', 'Old', 'Middle'])
  })

  // 2. Full, and over: each way to close keeps them all.
  const ways = {
    'Keep for later': (page) => offerButton(page, 'Keep for later').click(),
    backdrop: (page) => page.mouse.click(180, 20),
    swipe: async (page) => {
      const { x, y } = await guestOffer(page).locator('.share-sheet-grab').boundingBox()
      await page.mouse.move(x + 5, y + 2)
      await page.mouse.down()
      await page.mouse.move(x + 5, y + 400, { steps: 8 })
      await page.mouse.up()
    },
  }
  for (const [cellar, way] of [[20, 'Keep for later'], [23, 'backdrop'], [20, 'swipe']]) {
    const one = cellar === 23
    const guest = one ? ['A'] : ['A', 'B', 'C']
    await withGuestOffer({ cellar, guest }, async (page, account, everyWine) => {
      assert.equal(await offerWords(page), one
        ? 'You have 1 wine on this device. Your free cellar has no room for it. It stays on this device and goes in as soon as you go Pro.'
        : 'You have 3 wines on this device. Your free cellar has no room for them. They stay on this device and go in as soon as you go Pro.')
      assert.deepEqual(await guestOffer(page).getByRole('button').allInnerTexts(), ['Go Pro, bring all', 'Keep for later'])
      await ways[way](page)
      await offerGone(page)
      assert.deepEqual([broughtNames(account), await held(page), account.batches], [[], guest, 0], way)
      assert.equal(await offeredAgain(page), false, way)
      await everyWine(guest)
    })
  }

  // 3. "Go Pro, bring all", full and partly full: closed without buying, then bought from the same sheet in another run.
  for (const cellar of [20, 18]) for (const buys of [false, true]) {
    await withGuestOffer({ cellar, guest: FOUR }, async (page, account, everyWine) => {
      if (cellar === 18) assert.equal(await offerWords(page), `You have 4 wines on this device. Your free cellar has room for 2, so we'll bring those now. ${WAIT.two}`)
      await offerButton(page, 'Go Pro, bring all').click()
      await proSheetOf(page).waitFor()
      const fits = FOUR.slice(0, 20 - cellar)
      assert.deepEqual([broughtNames(account), await held(page)], [fits, FOUR.slice(20 - cellar)])
      assert.match(await proSheetOf(page).innerText(), /cellar/i)
      if (buys) {
        await buyPro(page)
        await page.locator('.toast').filter({ hasText: `Added ${4 - fits.length} wines to your cellar.` }).waitFor({ timeout: 15_000 })
        assert.deepEqual([broughtNames(account), await held(page)], [FOUR, []], 'bought')
      } else {
        await closePro(page)
        assert.equal(await guestOffer(page).count(), 0)
        assert.deepEqual([broughtNames(account), await held(page)], [fits, FOUR.slice(fits.length)], 'not bought')
      }
      await everyWine(FOUR)
    })
  }

  // 4. The wishlist's own room, with a full cellar and with an empty one.
  const paywallSays = async (page) => (await proSheetOf(page).locator('#pro-paywall-title').innerText())
  const titles = []
  for (const { cellar, wishlist, guest, fits, rest } of [
    { cellar: 1, wishlist: 4, guest: [saved('S1'), saved('S2'), 'A'], fits: ['A', 'S1'], rest: ['S2'] },
    { cellar: 20, wishlist: 4, guest: [saved('S1'), saved('S2'), 'A'], fits: ['S1'], rest: ['A', 'S2'] },
    { cellar: 20, wishlist: 5, guest: [saved('S1')], fits: [], rest: ['S1'] },
  ]) await withGuestOffer({ cellar, wishlist, guest }, async (page, account, everyWine) => {
    // With both kinds offered the count is of both, so it is the account's.
    assert.match(await offerWords(page), guest.length === 1 ? /Your free wishlist has no room for it\./ : /Your free account has room for/)
    await offerButton(page, 'Go Pro, bring all').click()
    await proSheetOf(page).waitFor()
    titles.push(await paywallSays(page))
    assert.deepEqual([broughtNames(account), await held(page)], [fits, rest])
    await everyWine([...fits, ...rest])
  })
  assert.equal(titles[0], titles[2], 'only the wishlist overflows')
  assert.notEqual(titles[0], titles[1])

  // Only the wishlist is short of room: it is named, with room for some or for none.
  for (const [wishlist, words] of [[4, "Your free wishlist has room for 1, so we'll bring that one now."], [5, 'Your free wishlist has no room for them.']]) {
    await withGuestOffer({ cellar: 3, wishlist, guest: [saved('S1'), saved('S2')] }, async (page) => {
      assert.ok((await offerWords(page)).startsWith(`You have 2 wines on this device. ${words}`), await offerWords(page))
    })
  }

  // The last row keeps clear of the native tab bar, where --safe-bottom ends at the bar's top edge.
  for (const [cellar, textScale] of [[18, 100], [18, 150], [20, 100], [20, 150]]) {
    await withGuestOffer({ cellar, guest: ['A', 'B', 'C'], textScale }, async (page) => {
      const gap = await page.evaluate(async () => {
        document.documentElement.classList.add('native-ios-tab-bar')
        document.documentElement.style.setProperty('--safe-bottom', '83px')
        const sheet = document.querySelector('.upload-local-sheet')
        await Promise.all(sheet.getAnimations().map((rise) => rise.finished))
        const lowest = Math.max(...[...sheet.querySelectorAll('button')].map((button) => button.getBoundingClientRect().bottom))
        return window.innerHeight - 83 - lowest
      })
      assert.ok(gap >= 16, `room ${cellar}, text ${textScale}: ${gap}px above the tab bar`)
    })
  }
}
