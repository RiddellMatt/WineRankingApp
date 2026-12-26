import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { expireSession } from '../index.mjs'
import { later, openEditProfile, savedUser, signOut, withApp } from '../check-helpers.mjs'

export const name = 'signing out, or deleting the account, turns notifications off on that phone, and a start that is offline does not (#646)'

const TOKEN = 'POST /functions/v1/register-push-token'
/** The phone's push plugin behind Capacitor's bridge, from the next load on. It notes what it is asked, across loads. */
const withPush = async (page) => {
  await page.addInitScript(() => {
    window.pushCalls = JSON.parse(sessionStorage.getItem('pushCalls') ?? '[]')
    const listeners = {}
    const note = (what) => {
      window.pushCalls.push(what)
      sessionStorage.setItem('pushCalls', JSON.stringify(window.pushCalls))
    }
    const answers = {
      checkPermissions: () => ({ receive: 'granted' }),
      requestPermissions: () => note('asked'),
      register: () => {
        note('on')
        setTimeout(() => Object.values(listeners.registration ?? {}).forEach((listen) => listen({ value: 'PHONE' })), 1)
      },
      unregister: () => note('off'),
    }
    let ids = 0
    // Not 'ios': the app would leave its tab bar to the phone, and there is none here.
    window.CapacitorCustomPlatform = { name: 'android' }
    window.Capacitor = {
      PluginHeaders: [{ name: 'PushNotifications', methods: [...Object.keys(answers).map((method) => ({ name: method, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener' }] }],
      nativePromise: async (_, method) => answers[method](),
      nativeCallback: async (_, method, { eventName, callbackId }, listen) => {
        listeners[eventName] ??= {}
        if (method === 'removeListener') return void delete listeners[eventName][callbackId]
        listeners[eventName][++ids] = listen
        return String(ids)
      },
    }
  })
  await page.reload()
}
const calls = (page) => page.evaluate(() => window.pushCalls)
const phoneOff = (page) => page.waitForFunction(() => window.pushCalls.at(-1) === 'off', null, { timeout: 10_000 })

export const check = async () => {
  /** The app with notifications on, and what the server was told. */
  const run = (answer, then) => {
    const told = []
    const routes = {
      [TOKEN]: ({ body }) => {
        told.push(body.remove ? `forget ${body.token}` : `know ${body.token}`)
        return body.remove ? answer() : { status: 200, body: { ok: true } }
      },
      'POST /functions/v1/delete-account': { ok: true },
    }
    return withApp({ account: 'free', phone: 'android', routes }, async (page) => {
      await withPush(page)
      await page.locator('.tabs-dock').waitFor()
      for (let i = 0; i < 100 && !told.length; i++) await later(100)
      assert.deepEqual([told, await calls(page)], [['know PHONE'], ['on']])
      await then(page, told)
    })
  }
  const yes = () => ({ status: 200, body: { ok: true } })
  const welcome = (page) => page.locator('.auth-choices').waitFor({ timeout: 10_000 })

  await Promise.all([
    run(yes, async (page, told) => {
      await signOut(page)
      await welcome(page)
      await phoneOff(page)
      assert.deepEqual([told, await calls(page), await savedUser(page)], [['know PHONE', 'forget PHONE'], ['on', 'off'], null])
      // The next launch finds nobody either.
      await page.reload()
      await welcome(page)
      await page.waitForFunction(() => window.pushCalls.length === 3)
      assert.deepEqual(await calls(page), ['on', 'off', 'off'])
    }),
    run(yes, async (page, told) => {
      await page.context().setOffline(true)
      await signOut(page)
      await welcome(page)
      await phoneOff(page)
      assert.deepEqual(told, ['know PHONE'])
    }),
    // Never answered: at most 2 seconds, and nothing to see meanwhile.
    run(() => new Promise(() => {}), async (page) => {
      // Timed in the page, from the tap to the welcome screen.
      await page.evaluate(() => {
        document.addEventListener('click', () => { window.tapped = performance.now() }, true)
        new MutationObserver(() => {
          if (document.querySelector('.auth-choices')) window.took ??= performance.now() - window.tapped
        }).observe(document.body, { childList: true, subtree: true })
      })
      await signOut(page)
      await welcome(page)
      const took = await page.evaluate(() => window.took)
      assert.ok(took > 1900 && took < 3000, `${took} ms`)
      assert.equal(await page.locator('.toast').count(), 0)
      await phoneOff(page)
    }),
    run(yes, async (page) => {
      await openEditProfile(page)
      await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
      await page.getByLabel('Type DELETE to confirm').fill('DELETE')
      await page.locator('.account-delete-form').getByRole('button', { name: 'Delete account' }).click()
      await welcome(page)
      await phoneOff(page)
    }),
    run(yes, async (page) => {
      await expireSession(page)
      await page.context().setOffline(true)
      await page.reload()
      await page.locator('.tabs-dock').waitFor({ timeout: 10_000 })
      await later(4000)
      assert.deepEqual([await calls(page), await savedUser(page)], [['on'], USER_ID])
    }),
  ])
}
