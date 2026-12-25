import assert from 'node:assert/strict'
import { ACCOUNTS, NOW, USER_ID } from '../backend.mjs'
import { DAY, askedAt, assertNeverFree, isFree, isPro, later, looks, missedMember, openEditProfile, openProfile, rankingQuestion, savedPlan, setPlan, tab, watchForFree, withSilentStore } from '../check-helpers.mjs'

export const name = 'launch limit: a store that never answers holds the profile, Edit profile, the ranking question and the quiz card for 5 seconds, and nobody\'s Pro changes (#564 gap 3, criteria 1, 2 and 6)'

export const check = async () => {
  ACCOUNTS.none = { ...ACCOUNTS.free, tried: 0 }
  try {
    await Promise.all(looks.flatMap((look) => ['free', 'member'].map((who) => withSilentStore(who, look, async (page, store, server) => {
      const where = `${who} ${Object.values(look).join(' ')}`
      server.set({ ranking_preference: null })
      await watchForFree(page)
      await page.reload()
      const asked = await askedAt(store, 1)
      // Before the limit: as on `main`.
      await openProfile(page)
      await page.getByText('Loading profile…', { exact: true }).waitFor()
      await later(asked + 3500 - Date.now())
      assert.ok(await page.getByText('Loading profile…', { exact: true }).isVisible(), `${where}: before the limit`)
      assert.equal(await rankingQuestion(page).count(), 0, where)
      // The ranking question is asked over whatever is open, so it is the first to be seen.
      await rankingQuestion(page).waitFor({ timeout: 20_000 })
      const took = Date.now() - asked
      assert.ok(took > 4500 && took < 8000, `${where}: shown after ${took} ms`)
      await rankingQuestion(page).getByRole('button', { name: /not now/i }).click()
      assert.equal(await page.locator('.profile-panel-name').innerText(), 'Harper Ness', where)
      assert.equal(await page.locator('.profile-panel .pro-badge').count(), who === 'member' ? 1 : 0, where)
      const name = await openEditProfile(page)
      assert.equal(await name.inputValue(), 'Harper Ness', where)
      assert.ok(await page.getByRole('button', { name: 'Save name' }).isEnabled(), where)
      await tab(page, 'Cellar')
      // Long past the limit, and past the 10 seconds after which this open counts as one that couldn't confirm the plan.
      await later(asked + 13_000 - Date.now())
      if (who === 'free') {
        await isFree(page)
        assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, where)
      } else {
        await isPro(page)
        await assertNeverFree(page)
        const { flag, plan } = await savedPlan(page)
        assert.deepEqual([flag, plan.accountId, plan.paid, plan.unconfirmedOpens], ['active', USER_ID, true, 1], where)
        assert.equal(await page.locator('.pro-paywall').count(), 0, where)
      }
    }))))
    // The quiz card is offered in an empty cellar.
    await Promise.all(looks.flatMap((look) => ['free', 'member'].map((who) => withSilentStore(who, { ...look, account: 'none' }, async (page, store) => {
      const where = `quiz, ${who} ${Object.values(look).join(' ')}`
      await page.evaluate((key) => localStorage.removeItem(key), `decanti.taste-quiz-skipped.v1.${USER_ID}`)
      await page.reload()
      const asked = await askedAt(store, 1)
      await later(asked + 3500 - Date.now())
      assert.equal(await page.locator('.taste-quiz-prompt').count(), 0, `${where}: before the limit`)
      await page.locator('.taste-quiz-prompt').waitFor({ timeout: 20_000 })
      const took = Date.now() - asked
      assert.ok(took > 4500 && took < 8000, `${where}: shown after ${took} ms`)
    }))))
  } finally {
    delete ACCOUNTS.none
  }
  // The open that uses up the 140 ends Pro 10 seconds in, as before, and the ads follow; until then none.
  const ads = { phone: 'ios', ads: 'eea' }
  const adCalls = (page) => page.evaluate(() => window.harnessPhone.adCalls)
  await Promise.all([140, 1].map((opens) => missedMember(ads, async (page, store) => {
    await setPlan(page, { unconfirmedSince: NOW - DAY, unconfirmedOpens: opens })
    await page.reload()
    const asked = await askedAt(store, 1)
    await later(asked + 8000 - Date.now())
    await isPro(page)
    assert.deepEqual(await adCalls(page), [], `${opens} opens`)
    await later(asked + 14_000 - Date.now())
    if (opens === 1) {
      await isPro(page)
      assert.deepEqual([await adCalls(page), (await savedPlan(page)).plan.unconfirmedOpens], [[], 2])
    } else {
      await isFree(page)
      assert.ok((await adCalls(page)).includes('showBanner'), 'the 141st open is free, ads and all')
    }
  })))
}
