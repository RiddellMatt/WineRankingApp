import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})

const pushAsk = await server.ssrLoadModule('/src/lib/pushAsk.ts')
const exampleRanking = await server.ssrLoadModule('/src/lib/exampleRanking.ts')
const offer = await server.ssrLoadModule('/src/lib/firstSessionOffer.ts')
const guide = await server.ssrLoadModule('/src/lib/userGuide.ts')
const limits = await server.ssrLoadModule('/src/lib/cellarLimits.ts')
const paywall = await server.ssrLoadModule('/src/lib/menuPaywall.ts')
const config = await server.ssrLoadModule('/src/config.ts')

test.after(async () => {
  await server.close()
})

test('a new session does not request notification permission before an invite', () => {
  assert.equal(pushAsk.mayRequestPushPermission({ moment: 'session-start', decision: 'unknown' }), false)
  assert.equal(pushAsk.mayRequestPushPermission({ moment: 'invite', decision: 'unknown' }), true)
  assert.equal(pushAsk.mayRequestPushPermission({ moment: 'add-friend', decision: 'unknown' }), true)
  assert.equal(pushAsk.mayRequestPushPermission({ moment: 'invite', decision: 'declined' }), false)
  assert.equal(pushAsk.mayRequestPushPermission({ moment: 'add-friend', decision: 'continued' }), false)

  const pushSource = readFileSync(new URL('../src/lib/pushNotifications.ts', import.meta.url), 'utf8')
  const resumeStart = pushSource.indexOf('export async function resumeGrantedPushNotifications')
  const requestStart = pushSource.indexOf('export async function requestPushPermissionAfterExplanation')
  const resumeBody = pushSource.slice(resumeStart, requestStart)
  assert.equal(resumeBody.includes('requestPermissions'), false)
  assert.match(resumeBody, /attachPushListeners/)

  const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  assert.match(appSource, /resumeGrantedPushNotifications\(cloudUser\.id\)/)
  assert.equal(appSource.includes('startPushNotifications('), false)
  assert.match(pushSource, /requestPermissions\(\)/)
})

test('the example ranking stays out of the saved cellar and the free cap', () => {
  const examples: { id: string }[] = exampleRanking.EXAMPLE_RANKING
  assert.equal(examples.length, 3)
  assert.equal(exampleRanking.winesCountingTowardFreeCap(examples).length, 0)
  const saved = [{ id: 'real-1' }, { id: 'example-ranking-les-hauts' }]
  assert.deepEqual(
    exampleRanking.winesCountingTowardFreeCap(saved).map((wine: { id: string }) => wine.id),
    ['real-1'],
  )
  assert.equal(limits.canAddTriedWine(0, false), true)
  assert.equal(limits.canAddTriedWine(config.FREE_WINE_LIMIT, false), false)
})

test('dismissing the price still allows the first bottle', () => {
  assert.equal(
    offer.shouldShowFirstSessionPrice({
      exampleVisible: true,
      dismissed: false,
      wineCount: 0,
      pro: false,
    }),
    true,
  )
  assert.equal(
    offer.shouldShowFirstSessionPrice({
      exampleVisible: true,
      dismissed: true,
      wineCount: 0,
      pro: false,
    }),
    false,
  )
  assert.equal(
    offer.shouldShowFirstSessionPrice({
      exampleVisible: false,
      dismissed: false,
      wineCount: 0,
      pro: false,
    }),
    false,
  )
  assert.equal(offer.canLogFirstBottleAfterPriceDismiss(), true)
  assert.equal(limits.canAddTriedWine(0, false), true)
})

test('the free cap and the last menu scan still offer Pro', () => {
  assert.equal(config.FREE_WINE_LIMIT, 8)
  assert.equal(limits.canAddTriedWine(8, false), false)
  assert.equal(limits.canAddTriedWine(7, false), true)
  assert.equal(paywall.menuScanDetailsLocked(false, 0), true)
  assert.equal(paywall.menuScanDetailsLocked(false, 1), false)
  assert.equal(paywall.menuScanDetailsLocked(true, 0), false)
})

test('the cellar tour card is not the step shown over the example', () => {
  const steps = guide.USER_GUIDE_STEPS
  assert.equal(guide.guideStepCoversExample(steps[0]), true)
  const start = guide.firstGuideIndexAfterExample(steps)
  assert.equal(steps[start].id, 'wishlist')
  assert.equal(guide.guideStepCoversExample(steps[start]), false)
  assert.equal(steps.some((step: { tab: string }) => step.tab === 'insights'), false)
})
