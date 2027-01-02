import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer, type ViteDevServer } from 'vite'

// #1011, #1008: every failed scan, for each kind and plan: the card's title, words and buttons, in order.

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const f = await server.ssrLoadModule('/src/lib/scanFailure.ts')
const { ScanFailedCard } = await server.ssrLoadModule('/src/components/ScanFailedCard.tsx')
test.after(() => server.close())

type Kind = 'label' | 'menu' | 'shelf'
/** Free scans left, or the plan. */
type Left = 'some' | 'none' | 'pro'
type Card = [words: string[], buttons: string[]]

const KEPT = "This didn't use up a free scan."
const NONE = 'You have no free AI scans left.'
const AGAIN = 'Try again'
const BASIC = 'Use basic scan'
const PRO = 'Go Pro'
const PHOTO = 'Try another photo'

/** The card as `MenuScan` and `WineForm` show it. */
function shown(kind: Kind, failure: { reason: string }, left: Left): Card {
  const noop = () => {}
  const label = kind === 'label'
  const html = renderToStaticMarkup(createElement(ScanFailedCard, {
    failure: f.failureOnPlan(failure, left === 'pro', left === 'none' ? 0 : 3),
    showScanKept: left !== 'pro',
    anotherPhotoWithBasic: label && (failure.reason === 'offline' || failure.reason === 'network_error'),
    onAnotherPhoto: noop,
    onRetrySame: noop,
    onBasicScan: noop,
    onGoPro: label ? undefined : noop,
  }))
  const texts = (tag: string) => [...html.matchAll(new RegExp(`<${tag}[ >].*?</${tag}>`, 'gs'))]
    .map(([each]) => each.replace(/<[^>]+>/g, '').replaceAll('&#x27;', "'").replaceAll('&gt;', '>').trim())
  return [texts('p'), texts('button')]
}

/** What the screens make of a request that failed while the phone is online. */
const request = (kind: Kind, error: unknown, pro: boolean) =>
  kind === 'label' ? f.labelRequestFailure(error) : f.scanRequestFailure(kind, error, true, pro)
const offline = (kind: Kind) => (kind === 'label' ? f.labelNetworkFailure(false, true) : f.offlineFailure(kind, true, false))
const noConnection = (kind: Kind, error: unknown) =>
  kind === 'label' ? f.labelNetworkFailure(true, f.requestUsedNoScan(error)) : f.scanRequestFailure(kind, error, true)

const kinds: Kind[] = ['label', 'menu', 'shelf']
const plans: Left[] = ['some', 'none', 'pro']
/** The ways on with no free scan left. The label form has no Go Pro; the phone can't read a shelf. */
const OUT: Record<Kind, string[]> = { label: [BASIC], menu: [BASIC, PRO], shelf: [PRO] }

/** `card(kind, left)` is what each of the nine cards must be. */
function everyCard(make: (kind: Kind, left: Left) => { reason: string }, card: (kind: Kind, left: Left) => Card) {
  for (const kind of kinds) for (const left of plans) assert.deepEqual(shown(kind, make(kind, left), left), card(kind, left), `${kind}, ${left}`)
}
const quiet = console.warn
test.beforeEach(() => { console.warn = () => {} })
test.afterEach(() => { console.warn = quiet })

const WENT_WRONG = "The scan didn't go through"
const OURS = 'Something went wrong on our side.'

for (const code of ['upstream_error', 'scan_failed', 'server_error', 'bad_request']) {
  test(`our server answers ${code}: our side, and no scan used`, () => {
    everyCard(
      (kind, left) => request(kind, { message: "Couldn't read that photo. Try again.", code, lost: false }, left === 'pro'),
      (kind, left) => left === 'none'
        ? [[WENT_WRONG, OURS, NONE, KEPT], OUT[kind]]
        // The AI's own failure may be the photo's doing, so another one is offered too.
        : [[WENT_WRONG, `${OURS} Try again in a moment.`, ...(left === 'some' ? [KEPT] : [])], code === 'upstream_error' || code === 'scan_failed' ? [PHOTO, AGAIN] : [AGAIN]],
    )
  })
}

test('a gateway answers instead: our side, and nothing said about the scan until it is given back', () => {
  const gateway = (kind: Kind, left: Left) => request(kind, { message: 'non-2xx status code', lost: true }, left === 'pro')
  const card = (kind: Kind, left: Left, kept: boolean): Card => left === 'none'
    ? [[WENT_WRONG, OURS, NONE, ...(kept ? [KEPT] : [])], OUT[kind]]
    : [[WENT_WRONG, `${OURS} Try again in a moment.`, ...(kept && left === 'some' ? [KEPT] : [])], [AGAIN]]
  everyCard(gateway, (kind, left) => card(kind, left, false))
  // What both screens do once the server has given it back.
  everyCard((kind, left) => ({ ...gateway(kind, left), scanKept: true }), (kind, left) => card(kind, left, true))
})

test("an answer the app can't read: the photo was fine", () => {
  const FINE = 'Your photo was fine. Something went wrong in the app.'
  for (const kept of [true, false]) {
    everyCard(
      (kind) => (kind === 'label' ? f.labelAppFailure(kept) : f.appFailure(kind, kept)),
      (kind, left) => {
        const title = kind === 'label' ? "Couldn't fill in the details" : "Couldn't show your wines"
        const said = kept && left !== 'pro' ? [KEPT] : []
        return left === 'none' ? [[title, FINE, NONE, ...said], OUT[kind]] : [[title, `${FINE} Try again in a moment.`, ...said], [AGAIN]]
      },
    )
  }
})

const NEEDS = {
  label: 'AI label scans need a connection. A basic scan reads the label on this phone instead.',
  menu: 'AI menu scans need a connection. A basic scan reads the menu on this phone instead.',
  shelf: 'Shelf scans need a connection.',
}
test('no signal: its own words, and with no scan left nothing that says "Try again"', () => {
  const detail = { ...NEEDS, menu: "AI menu scans need a connection. Try again once you're connected, or use a basic scan on this phone.", shelf: "Shelf scans need a connection. Try again once you're connected." }
  const buttons = { label: [BASIC, PHOTO, AGAIN], menu: [BASIC, AGAIN], shelf: [PHOTO, AGAIN] }
  everyCard(offline, (kind, left) => left === 'none'
    ? [["You're offline", NEEDS[kind], NONE, KEPT], kind === 'label' ? [BASIC, PHOTO] : OUT[kind]]
    : [["You're offline", detail[kind], ...(left === 'some' ? [KEPT] : [])], buttons[kind]])
})

test("couldn't connect: the same, and it says the scan was kept only when nothing was sent", () => {
  const detail = { ...NEEDS, menu: 'Check your connection, then try again, or use a basic scan on this phone.', shelf: 'Check your connection, then try again.' }
  const buttons = { label: [BASIC, PHOTO, AGAIN], menu: [BASIC, AGAIN], shelf: [PHOTO, AGAIN] }
  for (const lost of [true, false]) {
    everyCard(
      (kind) => noConnection(kind, { message: 'x', code: 'network_error', lost }),
      (kind, left) => {
        const said = lost || left === 'pro' ? [] : [KEPT]
        return left === 'none'
          ? [["Couldn't connect", NEEDS[kind], NONE, ...said], kind === 'label' ? [BASIC, PHOTO] : OUT[kind]]
          : [["Couldn't connect", detail[kind], ...said], buttons[kind]]
      },
    )
  }
})

/** A card about the photo. With no scan left a menu or label photo is read on the phone, and a shelf needs Pro. */
const aboutThePhoto = (kind: Kind, left: Left, title: string, detail: string): Card =>
  [[title, detail, ...(left === 'none' ? [NONE] : []), ...(left === 'pro' ? [] : [KEPT])], left === 'none' && kind === 'shelf' ? [PRO] : [PHOTO]]

test("a photo that can't be read still says so", () => {
  const large = 'That photo is too large. Try a smaller one.'
  everyCard(
    (kind, left) => request(kind, { message: large, code: 'bad_image', lost: false }, left === 'pro'),
    (kind, left) => aboutThePhoto(kind, left, "That photo can't be scanned", large),
  )
  // The phone couldn't open it, so nothing was sent.
  everyCard(
    (kind, left) => request(kind, null, left === 'pro'),
    (kind, left) => aboutThePhoto(kind, left, "Couldn't read that photo", 'Something went wrong on this phone. It may not be the photo, so you can pick the same one again.'),
  )
  // Nothing on it.
  const nothing = {
    label: ["Couldn't read that label", 'Try a straighter, closer photo in good light.'],
    menu: ["Couldn't spot any wines", 'Try a closer, straighter shot of the wine list in good light.'],
    shelf: ["Couldn't read any labels", 'Get a little closer so the labels fill more of the frame, in good light.'],
  }
  everyCard(
    (kind) => (kind === 'label' ? f.labelRequestFailure({ message: 'x', code: 'no_data' }) : f.noWinesFailure(kind, true)),
    (kind, left) => aboutThePhoto(kind, left, nothing[kind][0], nothing[kind][1]),
  )
})

test('scans paused for the day: the words of the server, and no scan used', () => {
  const busy = 'Free AI scans are busy right now. Try again in a few hours.'
  everyCard(
    (kind, left) => request(kind, { message: busy, code: 'rate_limited', lost: false }, left === 'pro'),
    (_, left) => [['Scans are paused for now', busy, ...(left === 'pro' ? [] : [KEPT])], []],
  )
})

test('out of scans keeps its own words', () => {
  const used = "You've used your free AI scans."
  for (const kind of ['menu', 'shelf'] as const) {
    assert.deepEqual(shown(kind, request(kind, { message: used, code: 'pro_required' }, false), 'none'), [['No free AI scans left', used], OUT[kind]])
    // A member the server missed, and then not a member after all.
    const missed = request(kind, { message: used, code: 'pro_required' }, true)
    assert.deepEqual(shown(kind, missed, 'pro')[1], kind === 'menu' ? [BASIC, AGAIN] : [AGAIN])
    assert.deepEqual(shown(kind, missed, 'none'), [['No free AI scans left', 'Decanti Pro includes more AI menu and shelf scans.'], OUT[kind]])
    const month = request(kind, { message: "You've used all 30.", code: 'quota_exceeded' }, true)
    assert.deepEqual(shown(kind, month, 'pro'), [['No AI scans left this month', "You've used all 30."], []])
  }
  assert.deepEqual(shown('label', f.labelNoneLeftFailure(), 'none'), [['No free AI scans left', 'A basic scan reads the label on this phone instead.'], [BASIC]])
})

test('no shelf scan on the server: our side, and a label instead', () => {
  for (const left of plans) {
    assert.deepEqual(shown('shelf', f.shelfUnavailableFailure(), left), [
      ["Shelf scan isn't available", "Something went wrong on our side. Try again later, or scan one bottle's label instead.", ...(left === 'pro' ? [] : [KEPT])], [],
    ])
  }
})

test('while the last scan may still come back, no card says that none are left', () => {
  const failures = (kind: Kind) => [request(kind, { message: 'x', lost: true }, false), noConnection(kind, { message: 'x', code: 'network_error', lost: true }), offline(kind)]
  for (const kind of kinds) for (const failure of failures(kind)) {
    const card = f.failureOnPlan(failure, false, 0, true)
    assert.deepEqual([card.note, card.retrySame], ["We're still checking your free scan.", false], `${kind}, ${failure.title}`)
  }
})

// Walked in scripts/harness/checks/scan-failed-card.mjs.
test('"Try again" on a menu says so when the last free scan has gone, and never turns into a basic scan', () => {
  const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
  assert.match(src, /void handleFile\(file, state\.mode, state\.link, true\)/)
  const at = src.indexOf('} else if (retry && signedIn && cloudConfigured) {')
  assert.ok(at > 0)
  const block = src.slice(at, src.indexOf('} else {', at))
  assert.match(block, /code: 'pro_required'/)
  assert.doesNotMatch(block, /runBasicScan/)
})
