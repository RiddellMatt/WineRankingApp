import assert from 'node:assert/strict'
import { assertClearOfTabBar } from '../index.mjs'
import { WAYS_IN, tap, withApp } from '../check-helpers.mjs'

export const name = 'large text: the example wine in an empty cellar breaks only between words, and its badge, name and score stay inside the card, apart (#668)'

const LOOKS = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 125, 150].map((textScale) => ({ size, theme, textScale }))))

export const check = async () => {
  // Every look is checked before failing, so one run names them all.
  const results = await Promise.allSettled(LOOKS.map((look) => withApp({ account: 'signed-out', tabBar: 'ios', ...look }, async (page) => {
    const at = Object.values(look).join(' ')
    await tap(page, WAYS_IN[2])
    await page.locator('.cellar-example-card').waitFor()
    await page.evaluate(() => document.fonts.ready)
    if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/example-${at.replaceAll(' ', '-')}.png` })

    const seen = await page.evaluate(() => {
      const card = document.querySelector('.cellar-example-card')
      const box = (element) => element.getBoundingClientRect().toJSON()
      const range = document.createRange()
      /** The box of the words themselves, which can spill out of their element. */
      const words = (selector) => {
        const element = card.querySelector(selector)
        range.selectNodeContents(element)
        return { ...box(range), text: element.textContent }
      }
      // A word on more than one line has more than one box.
      const broken = [...card.querySelectorAll('.wine-name, .wine-winery')].flatMap((element) => [...element.textContent.matchAll(/\S+/g)].filter((word) => {
        range.setStart(element.firstChild, word.index)
        range.setEnd(element.firstChild, word.index + word[0].length)
        return range.getClientRects().length !== 1
      }).map(String))
      return {
        broken,
        card: box(card),
        parts: { badge: box(card.querySelector('.rank-badge')), name: words('.wine-name'), winery: words('.wine-winery'), score: box(card.querySelector('.score-readout')), number: words('.score-readout-num') },
        cut: [card, ...card.querySelectorAll('.wine-name, .wine-winery')].filter((element) => element.scrollWidth > element.clientWidth || getComputedStyle(element).textOverflow === 'ellipsis').map((element) => element.className),
        sizes: ['.wine-name', '.wine-winery', '.score-readout-num'].map((selector) => parseFloat(getComputedStyle(card.querySelector(selector)).fontSize)),
        sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    const { card, parts } = seen
    assert.deepEqual(seen.broken, [], `${at}: words broken across lines`)
    assert.deepEqual([parts.name.text, parts.winery.text, parts.number.text], ['Pinot Noir', 'Sample Winery', '9/10'], at)
    for (const [part, box] of Object.entries(parts)) {
      assert.ok(box.left >= card.left && box.right <= card.right && box.top >= card.top && box.bottom <= card.bottom, `${at}: the ${part} is outside the card`)
    }
    const apart = (a, b) => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5
    for (const [a, b] of [['badge', 'name'], ['badge', 'winery'], ['badge', 'score'], ['name', 'score'], ['winery', 'score']]) {
      assert.ok(apart(parts[a], parts[b]), `${at}: the ${a} and the ${b} overlap`)
    }
    assert.deepEqual(seen.cut, [], `${at}: text cut off`)
    assert.deepEqual(seen.sizes, [20, 15, 17].map((px) => (px * look.textScale) / 100), `${at}: text sizes`)
    // At the normal size the card is still one row.
    if (look.textScale === 100) assert.ok(parts.score.left >= parts.name.right && parts.score.top < parts.winery.bottom && parts.score.bottom > parts.name.top, `${at}: the score left the row`)
    assert.ok(seen.sideways <= 0, `${at}: the page scrolls sideways by ${seen.sideways}px`)

    const buttons = await page.locator('.cellar-example button').all()
    assert.ok(buttons.length >= 2, `${at}: the buttons are missing`)
    for (const button of buttons) {
      await button.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await assertClearOfTabBar(button)
      const reached = await button.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect()
        return element.contains(document.elementFromPoint(left + width / 2, top + height / 2))
      })
      assert.ok(reached, `${at}: "${await button.innerText()}" is covered`)
    }
    if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/example-${at.replaceAll(' ', '-')}-end.png` })
  })))
  const failed = results.filter((result) => result.status === 'rejected').map((result) => result.reason.message)
  assert.equal(failed.length, 0, `${failed.length} of ${LOOKS.length} looks failed:\n${failed.join('\n')}`)
}
