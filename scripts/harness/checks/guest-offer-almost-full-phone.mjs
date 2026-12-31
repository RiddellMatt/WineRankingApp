import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { BUSY, GUEST_COPY, later, offerButton, offerGone, offeredAgain, withGuestOffer } from '../check-helpers.mjs'

export const name = 'guest offer: on an almost full phone no button costs a photo that was never uploaded (#946)'

const photo = `data:image/jpeg;base64,${'A'.repeat(4000)}`
/** Leaves room for `spare` more characters. */
const leaveRoom = (page, spare) =>
  page.evaluate((left) => {
    let kept = ''
    for (let size = 1 << 22; size >= 1; size = Math.floor(size / 2)) {
      for (;;) {
        try {
          localStorage.setItem('filler', kept + 'x'.repeat(size))
          kept += 'x'.repeat(size)
        } catch {
          break
        }
      }
    }
    localStorage.setItem('filler', kept.slice(left))
  }, spare)
/** The photos the phone has kept, with the guest's copy or with the wines that wait for Pro. */
const keptPhotos = (page) =>
  page.evaluate(([copy, held]) => {
    const read = (key) => JSON.parse(localStorage.getItem(key) ?? '[]')
    return [...read(copy).flatMap((c) => c.wines), ...read(held)].flatMap((wine) => wine.photos ?? [])
  }, [GUEST_COPY, `decanti.held-back-wines.v1.${SECOND_USER_ID}`])

export const check = async () => {
  for (const { cellar, button, fails } of [
    { cellar: 3, button: 'Add 2 wines', fails: true },
    { cellar: 19, button: 'Bring 1', fails: true },
    { cellar: 19, button: 'Go Pro, bring all', fails: true },
    { cellar: 20, button: 'Go Pro, bring all' },
    { cellar: 20, button: 'Keep for later' },
  ]) {
    for (const spare of [0, 20, 60, 200]) {
      const at = `${button}, cellar of ${cellar}, room for ${spare}`
      await withGuestOffer({ cellar, guest: [['Mine 1', { photo_urls: [photo] }], 'Mine 2'] }, async (page, account) => {
        await leaveRoom(page, spare)
        if (fails) account.before = ({ method }) => (method === 'POST' ? BUSY : undefined)
        await offerButton(page, button).click()
        if (fails) await page.locator('.toast').filter({ hasText: "Couldn't upload your wines" }).first().waitFor({ timeout: 10_000 })
        else await later(1000)
        assert.deepEqual(await keptPhotos(page), [photo], `${at}: after the tap`)
        if (!fails || cellar > 3) return
        account.before = undefined
        await offerButton(page, 'Not now').click()
        await offerGone(page)
        assert.deepEqual(await keptPhotos(page), [photo], `${at}: after "Not now"`)
        assert.equal(await offeredAgain(page), true, at)
        const uploads = []
        page.on('request', (request) => {
          if (request.method() === 'POST' && request.url().includes('/storage/v1/object/wine-photos/')) uploads.push(request.postDataBuffer().includes(Buffer.from(photo.split(',')[1], 'base64')))
        })
        await offerButton(page, button).click()
        await offerGone(page)
        assert.equal(account.all().find((row) => row.name === 'Mine 1')?.photo_urls.length, 1, `${at}: in the account`)
        assert.deepEqual(uploads, [true], `${at}: every byte of the photo was sent`)
      })
    }
  }
}
