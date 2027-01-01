import assert from 'node:assert/strict'
import { shortTaps, withApp } from '../check-helpers.mjs'

export const name = 'the cellar search box shows a typed word whole, while typing and after, with every order name and a filter on, at large text on a small phone (#1014)'

const ORDERS = ['Recently added', 'Best first', 'Highest price', 'A to Z', 'Newest vintage']
// "barolo" is the case that was cut; "vouvray" is the longer word the testers tried.
const WORDS = ['barolo', 'vouvray']

const measure = (page) => page.evaluate(() => {
  const input = document.querySelector('.cellar-search-input')
  const order = document.querySelector('.cellar-order-btn')
  const label = order.querySelector('.cellar-order-label')
  const style = getComputedStyle(input)
  const pen = document.createElement('canvas').getContext('2d')
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const [box, button] = [input.getBoundingClientRect(), order.getBoundingClientRect()]
  const clear = document.querySelector('.cellar-search-clear svg')?.getBoundingClientRect()
  const icon = document.querySelector('.cellar-search-icon').getBoundingClientRect()
  const textStart = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft)
  const words = document.createRange()
  words.selectNodeContents(label)
  const said = words.getBoundingClientRect()
  return {
    word: pen.measureText(input.value).width,
    // The caret takes a pixel.
    // Not clientWidth, which Chromium does not give as the padding box for a search field.
    room: box.width - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 1,
    scrolled: input.scrollLeft,
    underIcon: icon.right > textStart,
    underClear: !!clear && textStart + pen.measureText(input.value).width > clear.left,
    oneRow: Math.abs(box.top - button.top) < 1,
    labelCut: said.left < button.left || said.right > button.right - 1 || said.top < button.top || said.bottom > button.bottom,
  }
})

export const check = async () => {
  const wrong = []
  for (const theme of ['red', 'white']) {
    for (const textScale of [100, 125, 135, 150]) {
      await withApp({ account: 'pro', tabBar: 'ios', size: '375x667', theme, textScale }, async (page) => {
        const search = page.getByRole('searchbox', { name: 'Search by name, winery, region or tag' })
        const sheet = page.locator('.cellar-view-sheet')
        const choose = async (button) => {
          await page.locator('.cellar-order-btn').click()
          await button.click()
          await sheet.locator('.btn.primary').click()
          await sheet.waitFor({ state: 'detached' })
        }
        for (const filtered of [false, true]) {
          if (filtered) await choose(sheet.getByRole('button', { name: /^Red, \d+ wines?$/ }))
          for (const order of ORDERS) {
            await choose(sheet.getByRole('button', { name: order, exact: true }))
            for (const word of WORDS) {
              await search.fill('')
              await search.pressSequentially(word)
              for (const when of ['while typing', 'after']) {
                if (when === 'after') await search.blur()
                const seen = await measure(page)
                const at = `${theme} ${textScale}%, "${word}" ${when}, ${order}${filtered ? ', 1 filter' : ''}`
                if (seen.word > seen.room || seen.scrolled > 0) wrong.push(`${at}: the word needs ${Math.ceil(seen.word)}px and has ${Math.floor(seen.room)}px`)
                if (seen.underIcon) wrong.push(`${at}: the magnifier is over the word`)
                if (seen.underClear) wrong.push(`${at}: the clear button is over the word`)
                if (!seen.oneRow) wrong.push(`${at}: the search and the order button are on two rows`)
                if (seen.labelCut) wrong.push(`${at}: the order's name spills out of its button`)
              }
            }
            wrong.push(...(await shortTaps(page)).map((what) => `${theme} ${textScale}%, ${order}: ${what}`))
            const clear = await page.locator('.cellar-search-clear').boundingBox()
            if (clear.width < 44 || clear.height < 44) wrong.push(`${theme} ${textScale}%: the clear button is ${clear.width}x${clear.height}`)
          }
        }
        if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/search-word-${theme}-${textScale}.png` })
      })
    }
  }
  assert.equal(wrong.length, 0, [...new Set(wrong)].join('\n'))
}
