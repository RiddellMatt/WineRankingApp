import { OFFLINE, SETTINGS, WAYS_IN, expectNotice, tap, withApp } from '../check-helpers.mjs'

export const name = 'one odd answer to the check never locks the ways in; a refused key is named (#428)'

export const check = async () => {
  const odd = [{ status: 403, body: '<html>Blocked</html>' }, { status: 404, body: '<html>Not found</html>' }, { status: 403, body: { message: 'blocked by network policy' } }]
  await Promise.all(odd.map(async (answer) => {
    let strange = false
    await withApp({ account: 'signed-out', routes: { [SETTINGS]: () => (strange ? answer : { status: 200, body: {} }) } }, async (page) => {
      strange = true
      await expectNotice(page, WAYS_IN[2], OFFLINE)
      strange = false
      await tap(page, WAYS_IN[2])
      await page.locator('.tabs-dock').waitFor()
    })
  }))
  let refused = true
  await withApp({ account: 'signed-out', routes: { [SETTINGS]: () => (refused ? { status: 401, body: { message: 'Invalid API key' } } : { status: 200, body: {} }) } }, async (page) => {
    await page.locator('.auth-config-error').filter({ hasText: 'Invalid Supabase API key' }).waitFor()
    await tap(page, WAYS_IN[2])
    await page.locator('.form-error:not(.auth-config-error)').filter({ hasText: 'Invalid Supabase API key' }).waitFor()
    refused = false
    await tap(page, WAYS_IN[2])
    await page.locator('.tabs-dock').waitFor()
  })
}
