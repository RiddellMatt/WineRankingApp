import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { finishSignIn } from '../index.mjs'
import { GOOGLE, buyPro, goProFromImport, heldNames, importSheet, importTitle, later, pickImport, proSheetOf, refuseLogin, saveSheet, startSignIn, tap, withImport } from '../check-helpers.mjs'

export const name = 'import: "Go Pro, import all" as a guest who saves the account or signs in to another, and with a promo code (#877)'

const arrived = (page, count) => page.locator('.toast').filter({ hasText: `Added ${count} wines to your cellar.` }).waitFor({ timeout: 15_000 })

export const check = async () => {
  const guest = { account: 'guest', cellar: 3 }
  // The account is saved first; the import and the Pro sheet are still there.
  await withImport({ server: guest }, async (page, server) => {
    await pickImport(page)
    await goProFromImport(page)
    await tap(page, 'Save your account to continue')
    await saveSheet(page).waitFor()
    await startSignIn(page, GOOGLE)
    await finishSignIn(page)
    await saveSheet(page).waitFor({ state: 'detached' })
    assert.equal((await heldNames(page)).length, 30)
    await proSheetOf(page).getByRole('button', { name: 'Continue with yearly' }).waitFor()
    await buyPro(page)
    await importTitle(page, 'Added 30 wines')
    assert.deepEqual([server.imported(), server.total(), await heldNames(page)], [[30, 30], 33, []])
  })

  // The login has an account already: it is offered the guest's cellar and the picked wines together.
  const uploaded = []
  const note = { 'POST /rest/v1/wines': (request) => {
    const claims = Buffer.from(request.headers.authorization.split('.')[1], 'base64url').toString()
    if (claims.includes(SECOND_USER_ID)) uploaded.push(...[request.body].flat().map((row) => row.name))
    return undefined
  } }
  await withImport({ server: guest, emailAccount: 'pro', routes: note }, async (page) => {
    await pickImport(page)
    await goProFromImport(page)
    await tap(page, 'Save your account to continue')
    await saveSheet(page).waitFor()
    await startSignIn(page, GOOGLE)
    await startSignInAgain(page, await refuseLogin(page, GOOGLE))
    const offer = page.getByRole('dialog').filter({ has: page.locator('#upload-local-title') })
    await offer.waitFor({ timeout: 15_000 })
    // 3 tasted, 1 to try and the 30 picked.
    assert.match(await offer.innerText(), /34/)
    assert.equal(await importSheet(page).count(), 0, 'the import was for the guest')
    await offer.locator('.btn.primary').click()
    await offer.waitFor({ state: 'detached' })
    await later(500)
    const imported = uploaded.filter((each) => each.startsWith('Import Wine'))
    assert.deepEqual([imported.length, new Set(imported).size, uploaded.length], [30, 30, 34])
    assert.deepEqual([await heldNames(page), await heldNames(page, SECOND_USER_ID)], [[], []])
  })

  // A promo code: both sheets close, Settings opens, and the wines go in once it is redeemed.
  let database
  const code = { 'POST /functions/v1/redeem-pro': () => {
    database.pro()
    return { status: 200, body: { ok: true } }
  } }
  await withImport({ routes: code }, async (page, server) => {
    database = server
    await pickImport(page)
    await goProFromImport(page)
    await proSheetOf(page).getByRole('button', { name: 'Promo code' }).click()
    await page.getByRole('heading', { name: 'Decanti Pro' }).first().waitFor()
    assert.deepEqual([await proSheetOf(page).count(), await importSheet(page).count()], [0, 0])
    await tap(page, 'Promo code')
    await page.getByLabel('Promo code').fill('HARNESS')
    await tap(page, 'Redeem')
    await arrived(page, 30)
    assert.deepEqual([server.imported(), server.total(), await heldNames(page)], [[30, 30], 50, []])
  })
}

async function startSignInAgain(page, button) {
  await startSignIn(page, button)
  await finishSignIn(page)
}
