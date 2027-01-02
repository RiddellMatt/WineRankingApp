import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer, type ViteDevServer } from 'vite'

// #334: when an AI scan can't reach the server, offer a basic (on-device) scan
// of the same photo. Never automatic, never counted.

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const f = await server.ssrLoadModule('/src/lib/scanFailure.ts')
const card = await server.ssrLoadModule('/src/components/ScanFailedCard.tsx')

test.after(async () => {
  await server.close()
})

const menuSrc = readFileSync('src/components/MenuScan.tsx', 'utf8')
const formSrc = readFileSync('src/components/WineForm.tsx', 'utf8')

function renderCard(failure: unknown, withBasic = true): string {
  const noop = () => {}
  return renderToStaticMarkup(
    createElement(card.ScanFailedCard, {
      failure,
      showScanKept: false,
      onAnotherPhoto: noop,
      onRetrySame: noop,
      onBasicScan: withBasic ? noop : undefined,
      onGoPro: noop,
    }),
  )
}

function functionBody(src: string, signature: string): string {
  const start = src.indexOf(signature)
  assert.ok(start >= 0, `missing ${signature}`)
  return src.slice(start, src.indexOf('\n  }\n', start))
}

// Criterion 1: menu scan, offline or a network-type error.
test('an offline menu scan offers "Use basic scan" on the same photo', () => {
  const before = f.offlineFailure('menu', true, false)
  assert.equal(before.basicFallback, true)
  assert.equal(before.retrySame, true)
  assert.match(before.detail, /use a basic scan on this phone/)
  // A request that was sent and then lost the connection offers it too.
  assert.equal(f.scanRequestFailure('menu', { message: 'x', code: 'upstream_error' }, false).basicFallback, true)
  assert.equal(f.scanRequestFailure('menu', null, false).basicFallback, true)
  const html = renderCard(before)
  assert.match(html, /Use basic scan/)
  // It leads: with no connection, it's the step that works now. Another photo
  // would fail the same way, so the card offers basic scan and Try again.
  assert.match(html, /scan-failed-main"[^>]*>Use basic scan/)
  assert.ok(html.indexOf('>Use basic scan</button>') < html.indexOf('>Try again</button>'))
  assert.doesNotMatch(html, /Try another photo/)
  // Without the basic option, the card is as before.
  assert.match(renderCard(before, false), /scan-failed-main"[^>]*><svg[\s\S]*?Try another photo/)
})

test('a network error while online offers "Use basic scan" for menus', () => {
  const failure = f.scanRequestFailure('menu', { message: 'x', code: 'network_error' }, true)
  assert.equal(failure.title, "Couldn't connect")
  assert.equal(failure.basicFallback, true)
  assert.match(renderCard(failure), /Use basic scan/)
})

test('shelf scans never offer a basic scan: the on-device reader can\'t read a shelf', () => {
  assert.notEqual(f.offlineFailure('shelf', true, false).basicFallback, true)
  assert.notEqual(f.scanRequestFailure('shelf', { message: 'x', code: 'network_error' }, true).basicFallback, true)
  assert.notEqual(f.scanRequestFailure('shelf', null, false).basicFallback, true)
  assert.doesNotMatch(renderCard(f.offlineFailure('shelf', true, false)), /Use basic scan/)
})

// #775: no free scans left is a refusal, not a bad photo, so the same photo still works on this phone.
test('no free scans left offers "Use basic scan" first and "Go Pro" on a menu, only "Go Pro" on a shelf', () => {
  const buttons = (html: string) => [...html.matchAll(/<button[^>]*class="([^"]*)"[^>]*>([^<]*)<\/button>/g)].map(([, classes, label]) => [label, classes.includes('scan-failed-main')])
  const refused = (mode: string) => f.scanRequestFailure(mode, { message: 'Server words.', code: 'pro_required' }, true)
  assert.deepEqual(buttons(renderCard(refused('menu'))), [['Use basic scan', true], ['Go Pro', false]])
  assert.deepEqual(buttons(renderCard(refused('shelf'))), [['Go Pro', true]])
  assert.deepEqual(buttons(renderCard(f.shelfNeedsProFailure())), [['Go Pro', true]])
  assert.deepEqual(buttons(renderCard(f.failureOnPlan(refused('menu'), true, 0))), [['Try again', true], ['Use basic scan', false]])
  assert.deepEqual(buttons(renderCard(f.failureOnPlan(refused('shelf'), true, 0))), [['Try again', true]])
  assert.doesNotMatch(renderCard(refused('menu')), /class="[^"]*primary/)
})

// Criterion 5: other failures keep today's messages and offer no basic scan.
test('non-network failures keep their messages and offer no basic scan', () => {
  const cases = [
    { code: 'bad_image', title: "That photo can't be scanned" },
    { code: 'quota_exceeded', title: 'No AI scans left this month' },
    { code: 'upstream_error', title: "The scan didn't go through" },
    { code: 'rate_limited', title: 'Scans are paused for now' },
  ]
  for (const { code, title } of cases) {
    const failure = f.scanRequestFailure('menu', { message: 'Server words.', code }, true)
    assert.equal(failure.title, title, code)
    assert.notEqual(failure.basicFallback, true, code)
    assert.doesNotMatch(renderCard(failure), /Use basic scan|Go Pro/, code)
  }
  assert.notEqual(f.noWinesFailure('menu', true).basicFallback, true)
  assert.notEqual(f.deviceFailure().basicFallback, true)
})

test('the card shows no basic scan button when the screen gives no handler', () => {
  assert.doesNotMatch(renderCard(f.offlineFailure('menu', true, false), false), /Use basic scan/)
})

// Criterion 2: label scan.
test('a label scan that can\'t connect offers a basic scan and the same photo again', () => {
  for (const online of [false, true]) {
    const failure = f.labelNetworkFailure(online)
    assert.equal(failure.title, online ? "Couldn't connect" : "You're offline")
    assert.equal(failure.basicFallback, true)
    assert.equal(failure.retrySame, true)
    // Another photo won't help without a connection.
    assert.equal(failure.anotherPhoto, false)
    assert.equal(failure.scanKept, false)
    const html = renderCard(failure)
    assert.match(html, /Use basic scan/)
    assert.match(html, /Try again/)
    assert.doesNotMatch(html, /Try another photo/)
  }
})

test('only offline or network errors count as a label network failure', () => {
  assert.equal(f.isLabelNetworkError(undefined, false), true)
  assert.equal(f.isLabelNetworkError('upstream_error', false), true)
  assert.equal(f.isLabelNetworkError('network_error', true), true)
  for (const code of [undefined, 'upstream_error', 'bad_image', 'scan_failed', 'rate_limited']) {
    assert.equal(f.isLabelNetworkError(code, true), false, String(code))
  }
})

test('WineForm checks limit answers before the network, and keeps gives the rest a card', () => {
  const body = functionBody(formSrc, 'async function runAiScan(file: File, retry = false)')
  const network = body.indexOf('isLabelNetworkError(err.code, online)')
  assert.ok(network > 0)
  for (const code of ["'not_configured'", "'quota_exceeded'", "'pro_required'"]) {
    const at = body.indexOf(code)
    assert.ok(at > 0 && at < network, `${code} is handled before the network check`)
  }
  // Every other failure gets a card (#1011).
  assert.match(body, /const failure = labelRequestFailure\(err\)/)
  assert.match(body, /showFailure\(file, labelRequestFailure\(null\)\)/)
  assert.doesNotMatch(body, /Couldn't read/)
  // Offline before sending: say so now, without sending the photo.
  const handle = functionBody(formSrc, 'async function handleScanFile(file: File, retry = false)')
  assert.match(handle, /if \(aiAvailable && !isOnline\(\)\) \{[^}]*showNetworkFailure\(file, false, true\)/)
})

// Criterion 3: never automatic.
test('the basic fallback only runs from the button, never on its own', () => {
  const menuFallbackCalls = menuSrc.match(/runBasicScan\(file, true\)/g) ?? []
  assert.equal(menuFallbackCalls.length, 1)
  assert.match(functionBody(menuSrc, 'async function runBasicFallback(file: File)'), /runBasicScan\(file, true\)/)
  assert.equal((menuSrc.match(/runBasicFallback\(/g) ?? []).length, 2, 'defined once, called once from the card')
  assert.match(menuSrc, /onBasicScan=\{[\s\S]*?void runBasicFallback\(file\)/)
  // The offline branch of handleFile shows the card; it doesn't start a scan.
  const handle = functionBody(menuSrc, 'async function handleFile(file: File, mode: MenuScanMode, link = false, retry = false)')
  const offline = handle.slice(handle.indexOf('if (aiAvailable && !isOnline())'), handle.indexOf('} else if (aiAvailable)'))
  assert.match(offline, /offlineFailure\(mode, true, false\)/)
  assert.doesNotMatch(offline, /runBasicScan|runBasicFallback/)

  assert.equal((formSrc.match(/runBasicScan\(file, true\)/g) ?? []).length, 1)
  assert.equal((formSrc.match(/runBasicFallback\(/g) ?? []).length, 2, 'defined once, called once from the card')
  const show = functionBody(formSrc, 'function showNetworkFailure(file: File, online: boolean, scanKept = false)')
  assert.doesNotMatch(show, /runBasicScan|runBasicFallback/)
})

// Criterion 4: no scan used, no double count.
test('a basic fallback scan doesn\'t use up a free scan, and the failed AI request isn\'t counted', () => {
  assert.equal(f.BASIC_FALLBACK_USES_FREE_SCAN, false)
  assert.equal(f.freeScansAfterBasicFallback(3, false), null)
  assert.equal(f.freeScansAfterBasicFallback(0, false), null)
  assert.equal(f.freeScansAfterBasicFallback(40, true), null)
  // The failed request that led to the fallback never lowers the count either.
  assert.equal(f.freeScansAfter({ kind: 'failed', code: 'network_error' }, false), null)
  assert.equal(f.freeScansAfter({ kind: 'failed' }, false), null)
  // Both screens go through the one switch, and nothing else touches the count.
  for (const src of [menuSrc, formSrc]) {
    const body = functionBody(src, 'async function runBasicFallback(file: File)')
    assert.match(body, /freeScansAfterBasicFallback\(/)
    assert.equal((body.match(/setFreeScansLeft\(/g) ?? []).length, 1)
  }
})

// Criterion 6.
test('tapping "Use basic scan" sends scan_fallback_basic with the scan kind', () => {
  assert.match(functionBody(menuSrc, 'async function runBasicFallback(file: File)'), /track\(\{ name: 'scan_fallback_basic', props: \{ kind: 'menu' \} \}\)/)
  assert.match(functionBody(formSrc, 'async function runBasicFallback(file: File)'), /track\(\{ name: 'scan_fallback_basic', props: \{ kind: 'label' \} \}\)/)
  const analytics = readFileSync('src/lib/analytics.ts', 'utf8')
  assert.match(analytics, /name: 'scan_fallback_basic'; props: \{ kind: 'menu' \| 'label' \}/)
  assert.match(readFileSync('docs/ANALYTICS.md', 'utf8'), /`scan_fallback_basic`/)
})

// Criterion 7: a free account with AI scans used up works like a guest.
test('with no AI scans left, scans go straight to the basic reader with no new paywall', () => {
  const handle = functionBody(menuSrc, 'async function handleFile(file: File, mode: MenuScanMode, link = false, retry = false)')
  const tail = handle.slice(handle.lastIndexOf('} else {'))
  assert.match(tail, /await runBasicScan\(file\)/)
  assert.doesNotMatch(tail, /onUpgrade|isOnline/)
  const fallback = functionBody(menuSrc, 'async function runBasicFallback(file: File)')
  assert.doesNotMatch(fallback, /onUpgrade/)
  const formFallback = functionBody(formSrc, 'async function runBasicFallback(file: File)')
  assert.doesNotMatch(formFallback, /onUpgrade/)
  // The label form's Pro nudge stays off on the network card and after a fallback the person chose.
  assert.match(formSrc, /scanMode === 'basic' && !scanFallback && !scanFailure &&/)
})

test('results from a fallback say they came from the basic scan', () => {
  assert.match(menuSrc, /state\.basicFallback && \([\s\S]*?Basic scan, read on this phone/)
  assert.match(formSrc, /Basic scan on this phone: updated/)
})

// #391 fix round.
test('a failed basic read after a fallback offers another photo, and the label card does too', async () => {
  const failure = f.basicReadFailure('Scanning failed on this device.')
  assert.equal(failure.anotherPhoto, true)
  assert.equal(failure.retrySame, false)
  const form = (await import('node:fs')).readFileSync('src/components/WineForm.tsx', 'utf8')
  assert.match(form, /scanFallback && scanSummary && scanState === 'failed'/)
  assert.match(form, /anotherPhotoWithBasic/)
})

// #951: a scan used to jump to the rating, past the wine it had read and the note about it.
test('after any label scan the form is at the top, and nothing scrolls it on', () => {
  assert.match(formSrc, /if \(scanState !== 'done' && scanState !== 'failed'\) return\s+dismissKeyboard\(\)\s+formBodyRef\.current\?\.scrollTo\(\{ top: 0 \}\)/)
  assert.doesNotMatch(functionBody(formSrc, 'function applyScan('), /scroll|reveal|showInScrollBox/i)
})
