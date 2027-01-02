import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const f = await server.ssrLoadModule('/src/lib/scanFailure.ts')

test.after(async () => {
  await server.close()
})

const DEV_WORDS = /supabase|edge function|gemini|invalid session|stack|undefined|null/i

test('a photo with no wines says so and offers another photo', () => {
  const menu = f.noWinesFailure('menu', true)
  assert.match(menu.title, /Couldn't spot any wines/)
  assert.match(menu.detail, /closer/)
  assert.equal(menu.anotherPhoto, true)
  assert.equal(menu.retrySame, false)
  assert.equal(menu.scanKept, true)
  assert.match(f.noWinesFailure('shelf', true).title, /labels/)
  // The on-device reader never touches the free allowance, so there's nothing to say.
  assert.equal(f.noWinesFailure('menu', false).scanKept, false)
})

test('offline failures say so and suggest trying again when connected', () => {
  for (const mode of ['menu', 'shelf']) {
    const failure = f.scanRequestFailure(mode, { message: 'x', code: 'network_error' }, false)
    assert.equal(failure.title, "You're offline")
    assert.match(failure.detail, /once you're connected/)
    assert.equal(failure.anotherPhoto, true)
    assert.equal(failure.retrySame, true)
    assert.equal(failure.scanKept, false)
    assert.equal(failure.reason, 'offline')
  }
  // Offline wins even when the error is a plain network error or unknown.
  assert.equal(f.scanRequestFailure('menu', null, false).title, "You're offline")
})

test('a dropped connection while online offers the same photo again', () => {
  const failure = f.scanRequestFailure('menu', { message: 'x', code: 'network_error' }, true)
  assert.equal(failure.title, "Couldn't connect")
  assert.equal(failure.retrySame, true)
  assert.equal(failure.anotherPhoto, true)
  // The request may have reached the server, so don't promise the scan was kept.
  assert.equal(failure.scanKept, false)
})

test('server failures say what went wrong in plain words, with a next step', () => {
  const upstream = f.scanRequestFailure('menu', { message: 'Gemini 503 upstream', code: 'upstream_error' }, true)
  assert.equal(upstream.title, "The scan didn't go through")
  assert.doesNotMatch(upstream.detail, DEV_WORDS)
  // Ours, so the words don't point at the photo (#1011). The AI gave nothing usable, which the photo can cause, so another one is offered.
  assert.equal(upstream.detail, 'Something went wrong on our side. Try again in a moment.')
  assert.equal(upstream.anotherPhoto, true)
  assert.equal(f.scanRequestFailure('menu', { message: 'x', code: 'server_error' }, true).anotherPhoto, false)
  assert.equal(upstream.retrySame, true)
  assert.equal(upstream.scanKept, true)

  const bad = f.scanRequestFailure('menu', { message: 'That photo is too large. Try a smaller one.', code: 'bad_image' }, true)
  assert.equal(bad.detail, 'That photo is too large. Try a smaller one.')
  assert.equal(bad.anotherPhoto, true)
  assert.equal(bad.retrySame, false)

  // The phone couldn't get the photo ready, so nothing was sent.
  const unsent = f.scanRequestFailure('menu', null, true)
  assert.equal(unsent.title, "Couldn't read that photo")
  assert.equal(unsent.anotherPhoto, true)
  assert.equal(unsent.retrySame, false)
  assert.equal(unsent.scanKept, true)
  assert.equal(unsent.reason, 'error')
})

test('limits are explained without photo buttons that cannot help', () => {
  for (const code of ['pro_required', 'quota_exceeded', 'auth_required', 'rate_limited']) {
    const failure = f.scanRequestFailure('menu', { message: 'Invalid session.', code }, true)
    assert.equal(failure.anotherPhoto, false, code)
    assert.equal(failure.retrySame, false, code)
    // Refused before a scan was held. Out of scans, the line would say nothing.
    assert.equal(failure.scanKept, code === 'auth_required' || code === 'rate_limited', code)
    assert.ok(failure.title.length > 0)
  }
  const auth = f.scanRequestFailure('shelf', { message: 'Invalid session.', code: 'auth_required' }, true)
  assert.equal(auth.detail, 'Sign in to scan a shelf.')
  const pro = f.scanRequestFailure('menu', { message: '', code: 'pro_required' }, true)
  assert.ok(pro.detail.length > 0)
})

// Acceptance criterion 3: a failed scan doesn't use up a free scan.
test('the free count only changes from the server answer, never from a failed request', () => {
  // A scan with wines: the server's count, which includes this scan.
  assert.equal(f.freeScansAfter({ kind: 'answered', remaining: 2 }, false), 2)
  // A scan with no wines: the server leaves it out of `remaining`, so the count holds.
  assert.equal(f.freeScansAfter({ kind: 'answered', remaining: 3 }, false), 3)
  // Every kind of failure leaves the count alone.
  for (const code of [undefined, 'network_error', 'upstream_error', 'scan_failed', 'bad_image', 'rate_limited', 'quota_exceeded', 'auth_required']) {
    assert.equal(f.freeScansAfter({ kind: 'failed', code }, false), null, String(code))
  }
  // The server saying no free scans are left is the one failure that sets it.
  assert.equal(f.freeScansAfter({ kind: 'failed', code: 'pro_required' }, false), 0)
  // Pro accounts don't use the free count.
  assert.equal(f.freeScansAfter({ kind: 'answered', remaining: 40 }, true), null)
})

test('offline only promises the scan was kept when the request never left the phone', () => {
  assert.equal(f.offlineFailure('menu', true, false).scanKept, true)
  assert.equal(f.offlineFailure('menu', true, true).scanKept, false)
  // Offline when a sent request fails: it may have reached the server.
  assert.equal(f.scanRequestFailure('menu', { message: 'x', code: 'network_error' }, false).scanKept, false)
  // The server had answered that it released the scan, whatever the connection did next.
  assert.equal(f.scanRequestFailure('menu', { message: 'x', code: 'upstream_error' }, false).scanKept, true)
})

test('whether a failed request used a scan is said only when it is certain (#1011)', () => {
  const kept = (code?: string, lost?: boolean) => f.requestUsedNoScan({ message: 'x', code, lost })
  for (const code of ['upstream_error', 'scan_failed', 'server_error', 'bad_image', 'bad_request', 'no_data', 'rate_limited', 'auth_required', 'not_configured']) {
    assert.equal(kept(code, false), true, code)
  }
  // No answer, a gateway's, or a code this build doesn't know.
  for (const [code, lost] of [[undefined, true], [undefined, false], ['network_error', true], ['network_error', undefined], ['made_up', false]] as const) {
    assert.equal(kept(code, lost), false, `${code}, ${lost}`)
  }
  // Never sent.
  assert.equal(kept('network_error', false), true)
  assert.equal(f.requestUsedNoScan(null), true)
})

// The codes above are promises about the server: each is sent after a release, or before a scan is held.
test('the scan functions hold no scan when they answer with a code the card trusts', () => {
  for (const name of ['scan-menu', 'scan-label']) {
    const src = readFileSync(`supabase/functions/${name}/index.ts`, 'utf8')
    const held = src.indexOf('const attemptSamples')
    assert.ok(held > 0, name)
    const answers = [...src.matchAll(/code: '(\w+)'/g)].filter(({ index }) => index > held)
    assert.ok(answers.length >= 3, name)
    for (const { index, 1: code } of answers) {
      const own = src.lastIndexOf('return jsonResponse(', index)
      assert.match(src.slice(src.lastIndexOf('return jsonResponse(', own - 1), own), /reservation\?\.release\(\)/, `${name}: ${code}`)
    }
  }
})

// The server side is tested behaviourally in scan-reservation.test.ts ("releasing a
// failed scan gives the scan back"). The scan-menu handler itself can't run under
// Node (Deno.serve, esm.sh imports, Gemini), so this one check pins the rule that
// an empty result is released rather than counted.
test('scan-menu releases a scan that found no wines', () => {
  const src = readFileSync('supabase/functions/scan-menu/index.ts', 'utf8')
  assert.match(src, /if \(wines\.length === 0\) \{\s*await reservation\?\.release\(\)/)
})

// The on-device reader ships with the app, so when it fails the copy is about
// the photo, never "you're offline", whatever the connection.
test('a failed on-device menu scan shows the device failure, online or not', () => {
  const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
  const start = src.indexOf("console.warn('Menu scan failed on this device'")
  assert.ok(start > 0)
  const block = src.slice(start, src.indexOf('}\n  }', start))
  assert.match(block, /failure: deviceFailure\(\)/)
  assert.doesNotMatch(block, /offlineFailure|isOnline/)
  const device = f.deviceFailure()
  assert.doesNotMatch(`${device.title} ${device.detail}`, /offline|connection/i)
  // Nor the photo: the reader can fail on a good one (#959).
  assert.match(device.detail, /may not be the photo/)
  assert.doesNotMatch(device.detail, /blur|light|glare|clearer|closer/i)
  assert.equal(device.retrySame, false)
})

// #564 gap 2: the app shows Pro, the server has missed the purchase.
test('a member the server missed is told Pro isn\'t linked, never that free scans ran out', () => {
  const server = { message: "You've used your free AI scans. Decanti Pro includes 30 menu and shelf scans a month.", code: 'pro_required' }
  for (const mode of ['menu', 'shelf']) {
    const failure = f.scanRequestFailure(mode, server, true, true)
    // Matt's wording (#603), character for character.
    assert.equal(failure.title, "Pro isn't linked yet")
    assert.equal(failure.detail, 'AI scans start once your account has it. Tap Try again, or see More > Subscription.')
    assert.equal(failure.retrySame, true, mode)
    assert.equal(failure.anotherPhoto, false, mode)
    assert.equal(failure.scanKept, false, mode)
    assert.equal(failure.basicFallback, mode === 'menu', mode)
    assert.equal(failure.reason, 'pro_required')
    // Free and guest accounts get their own card, with its own way on (#775).
    assert.deepEqual(f.scanRequestFailure(mode, server, true, false), {
      title: 'No free AI scans left', detail: server.message, anotherPhoto: false, retrySame: false, scanKept: false, reason: 'pro_required',
      basicFallback: mode === 'menu', offerPro: true,
    })
    assert.notEqual(failure.offerPro, true, mode)
    // Every other answer, and no connection, reads the same with or without Pro.
    for (const code of [undefined, 'quota_exceeded', 'rate_limited', 'auth_required', 'network_error', 'upstream_error', 'bad_image']) {
      assert.deepEqual(f.scanRequestFailure(mode, { message: 'x', code }, true, true), f.scanRequestFailure(mode, { message: 'x', code }, true, false), String(code))
    }
    assert.equal(f.scanRequestFailure(mode, server, false, true).title, "You're offline")
  }
})

// #775: the photo can still be read on the phone, and Pro is offered on the card.
test('no free scans left: Go Pro on the card, until the plan is Pro, then the same photo again', () => {
  const menu = f.scanRequestFailure('menu', { message: '', code: 'pro_required' }, true)
  const shelf = f.scanRequestFailure('shelf', { message: '', code: 'pro_required' }, true)
  const counted = f.shelfNeedsProFailure()
  assert.equal(counted.title, 'No free AI scans left')
  assert.equal(counted.detail, 'Pro includes shelf scans.')
  assert.deepEqual([menu, shelf, counted].map(({ offerPro, retrySame }) => [offerPro, retrySame]), [[true, false], [true, false], [true, false]])
  // The on-device reader can't read a shelf.
  assert.deepEqual([menu, shelf, counted].map(({ basicFallback }) => Boolean(basicFallback)), [true, false, false])
  for (const failure of [menu, shelf, counted]) {
    assert.equal(f.failureOnPlan(failure, false, 0), failure)
    assert.deepEqual(f.failureOnPlan(failure, true, 0), { ...failure, offerPro: false, retrySame: true, retryLeads: true })
    // Free scans again, given back or from saving the account: the same offer, and it stops saying none are left (#957).
    const again = f.failureOnPlan(failure, false, 3)
    assert.deepEqual(again, { ...f.failureOnPlan(failure, true, 0), title: 'Ready to scan again', detail: 'Your photo is still here. Tap Try again to scan it with AI.' })
    // One may still come back.
    assert.deepEqual(f.failureOnPlan(failure, false, 0, true), { ...failure, note: "We're still checking your free scan." })
    // The count isn't known: nothing new to say.
    assert.equal(f.failureOnPlan(failure, false, null), failure)
  }
  // No other card offers Pro, on either plan.
  const others = [
    ...[undefined, 'quota_exceeded', 'rate_limited', 'auth_required', 'network_error', 'upstream_error', 'bad_image'].map((code) => f.scanRequestFailure('menu', { message: 'x', code }, true)),
    f.scanRequestFailure('menu', { message: '', code: 'pro_required' }, true, true),
    f.offlineFailure('menu', true, false), f.noWinesFailure('menu', true), f.aiScanOffFailure(), f.deviceFailure(), f.labelNetworkFailure(true), f.basicReadFailure('x'),
  ]
  for (const failure of others) {
    assert.notEqual(failure.offerPro, true, failure.title)
    assert.equal(f.failureOnPlan(failure, true, 0), failure, failure.title)
    assert.equal(f.failureOnPlan(failure, false, 3), failure, failure.title)
  }
})

// Mounting the screen needs a browser (scripts/harness/checks/scan-pro-not-linked.mjs);
// `onUpgrade` is the only way it opens Pro, and App.tsx sends paywall_viewed there.
test('a refused scan opens Pro only for someone not shown as Pro, on the Add tab, when the answer lands', () => {
  const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
  const start = src.indexOf('const failure = scanRequestFailure(')
  const block = src.slice(start, src.indexOf('} finally {', start))
  assert.match(src.slice(start - 60, start), /const proNow = proRef\.current/)
  assert.match(block, /online,\s*proNow,\s*\)/)
  assert.equal((block.match(/onUpgrade\(/g) ?? []).length, 1)
  assert.match(block, /if \(scanError\?\.code === 'pro_required' && !proNow && session\.onScreen\(\)\) onUpgrade\(/)
})

// #957
test('an app failure offers the same photo again, or what is left without a free scan', () => {
  for (const [mode, basic] of [['menu', true], ['shelf', false]] as const) {
    const failure = f.appFailure(mode)
    assert.deepEqual(f.failureOnPlan(failure, false, 1), failure, mode)
    assert.deepEqual(f.failureOnPlan(failure, true, 0), failure, `${mode}, Pro`)
    const out = f.failureOnPlan(failure, false, 0)
    assert.deepEqual([out.retrySame, out.offerPro, out.basicFallback, out.scanKept], [false, true, basic, false], mode)
    assert.equal(out.title, failure.title)
    assert.equal(out.note, 'You have no free AI scans left.')
    assert.deepEqual(f.failureOnPlan(failure, false, 0, true), { ...out, note: "We're still checking your free scan." })
    assert.deepEqual(f.failureOnPlan(failure, false, 1, true), failure, 'nothing to explain while Try again is there')
    assert.equal(out.detail, 'Your photo was fine. Something went wrong in the app.')
  }
  assert.equal(f.appFailure('menu', true).scanKept, true)
  assert.equal(f.labelNetworkFailure(true, true).scanKept, true)
  assert.equal(f.labelNetworkFailure(true).scanKept, false)
})

test('a label app failure says the fault was ours, and without a free scan no label card offers "Try again"', () => {
  const app = f.labelAppFailure()
  assert.equal(app.title, "Couldn't fill in the details")
  assert.equal(app.detail, 'Your photo was fine. Something went wrong in the app. Try again in a moment.')
  assert.equal(f.labelAppFailure(true).scanKept, true)
  for (const failure of [app, f.labelNetworkFailure(true), f.labelNetworkFailure(false), f.labelNoneLeftFailure()]) {
    assert.equal(f.failureOnPlan(failure, false, 1).retrySame, true, failure.title)
    const out = f.failureOnPlan(failure, false, 0)
    assert.deepEqual([out.retrySame, out.basicFallback, Boolean(out.offerPro)], [false, true, false], failure.title)
    assert.equal([out.title, out.note].filter((words) => /no free AI scans left/i.test(words)).length, 1, `${failure.title}: says why, once`)
    assert.equal(f.failureOnPlan(failure, false, 0, true).note, "We're still checking your free scan.")
    assert.equal(f.failureOnPlan(failure, true, 0), failure, 'Pro')
  }
})
