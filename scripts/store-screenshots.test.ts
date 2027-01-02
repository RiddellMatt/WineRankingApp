import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT, MENU_SCAN_CONFIG } from '../src/config.ts'
import { FREE_AI_SCANS } from '../supabase/functions/_shared/scanQuota.ts'
// @ts-expect-error plain JavaScript, no types
import { USER_ID } from './harness/backend.mjs'
// @ts-expect-error plain JavaScript, no types
import { paintedBottom, pngProblems, readCaptures, sha256 } from './store/captures.mjs'
// @ts-expect-error plain JavaScript, no types
import { COMPLETED_REGIONS, DETAIL_WINE, INVENTED, MENU, routes, SCANS_LEFT } from './store/fixture.mjs'
// @ts-expect-error plain JavaScript, no types
import { SETS, SHOTS, THEMES, UNWANTED } from './store/shots.mjs'
// @ts-expect-error plain JavaScript, no types
import { captionFacts, captionProblems, contrast, FILES, holdsCapture, noteProblems, windowOf, windowProblems, wordProblems } from './store/compose.mjs'
// @ts-expect-error plain JavaScript, no types
import { COLOURS, LAYOUT } from './store/direction.mjs'
// @ts-expect-error plain JavaScript, no types
import { replaceFolder, uncommitted } from './store/folders.mjs'

const root = new URL('..', import.meta.url).pathname
type Row = Record<string, unknown> & { user_id: string; winery: string; name: string; region: string; status: string; purchased_at: string; tasting_tags: string[]; notes: string }
type Answers = Record<string, (request: { url: URL }) => { body: Row[] }>

/** Every wine the fixture holds: the person's and the friends'. */
function wines(): Row[] {
  const answers = routes() as Answers
  const friends = answers['GET /rest/v1/friendships']({ url: new URL('https://x.test/') }).body.map((row) => String(row.requester_id))
  return answers['GET /rest/v1/wines']({ url: new URL(`https://x.test/?user_id=in.(${[USER_ID, ...friends].join(',')})`) }).body
}

test('the store fixture names only invented producers, places and people (#514)', () => {
  const producers = new Set([...wines().map((wine) => wine.winery), ...MENU.map((wine: { winery: string }) => wine.winery)])
  assert.deepEqual([...producers].sort(), [...INVENTED.producers].sort(), 'a producer is not on the searched list, or is on it and unused')
  for (const { purchased_at: place } of wines()) assert.ok(!place || INVENTED.places.some((name: string) => place.startsWith(`${name}, `)), place)
  const profiles = (routes() as Answers)['GET /rest/v1/profiles']
  const ids = [...new Set(wines().map((wine) => wine.user_id))]
  assert.deepEqual(profiles({ url: new URL(`https://x.test/?id=in.(${ids.join(',')})`) }).body.map((row) => row.display_name).sort(), [...INVENTED.people].sort())
})

test('the store fixture is a free account inside its limits (#514)', () => {
  const mine = wines().filter((wine) => wine.user_id === USER_ID)
  // The app warns two wines before the limit.
  assert.ok(mine.filter((wine) => wine.status === 'tried').length < FREE_WINE_LIMIT - 2)
  assert.ok(mine.filter((wine) => wine.status === 'wishlist').length < FREE_WISHLIST_LIMIT)
  const used = Number((routes() as Record<string, () => { headers: Record<string, string> }>)['HEAD /rest/v1/menu_scan_usage']().headers['content-range'].split('/')[1])
  assert.ok(used > 0 && used < FREE_AI_SCANS)
  // The wine list scan alone is Pro's, and says what is left of the month.
  assert.equal(SCANS_LEFT, MENU_SCAN_CONFIG.monthlyLimit - used)
  assert.equal(mine.filter((wine) => wine.name === DETAIL_WINE).length, 1)
  // Fewer than three wines from a region and its stamp would be one the app never gives.
  for (const id of COMPLETED_REGIONS) assert.ok(mine.filter((wine) => wine.status === 'tried' && wine.region.toLowerCase().includes(id)).length >= 3, id)
  const freeTags = ['fruity', 'oaky', 'earthy', 'floral', 'spicy', 'mineral', 'nutty', 'citrus']
  for (const tag of mine.flatMap((wine) => wine.tasting_tags)) assert.ok(freeTags.includes(tag), `${tag} is a Pro tag`)
})

test("the store fixture's wine list has only the fields scan-menu returns (#514)", () => {
  for (const wine of MENU) assert.deepEqual(Object.keys(wine).sort(), ['description', 'name', 'price', 'vintage', 'winery'])
  assert.deepEqual(Object.keys((routes() as Record<string, object>)['POST /functions/v1/scan-menu']).sort(), ['remaining', 'wines'])
})

test('the store shots have the sizes and captions of the spec (#514)', () => {
  assert.deepEqual(SETS.map((set: { id: string; width: number; height: number }) => [set.id, set.width, set.height]), [['ios-6.9', 1320, 2868], ['ios-6.3', 1206, 2622], ['play', 1080, 1920]])
  for (const { size, pixelRatio, width, height } of SETS) assert.deepEqual(size.split('x').map((px: string) => Number(px) * pixelRatio), [width, height])
  assert.deepEqual(SHOTS.map((shot: { id: string; caption: string }) => [shot.id, shot.caption]), [
    ['01-menu-scan', 'Scan a wine list. See what matches your taste.'],
    ['02-cellar', 'Rate your wines and see them ranked.'],
    ['03-friends', 'See the bottles your friends share.'],
    ['04-wine', 'Keep the price, place and tasting notes.'],
    ['05-passport', 'Your wine passport, stamped as you taste.'],
  ])
})

test('a store image must be the exact size, 8-bit RGB and without alpha (#514)', async () => {
  const image = (channels: 3 | 4, width = 8) => sharp({ create: { width, height: 4, channels, background: '#123456' } })
  const size = { width: 8, height: 4 }
  assert.deepEqual(pngProblems(await image(3).png().toBuffer(), size), [])
  assert.match(pngProblems(await image(3, 9).png().toBuffer(), size)[0], /is 9x4, not 8x4/)
  assert.match(pngProblems(await image(4).png().toBuffer(), size)[0], /colour type 6/)
  assert.match(pngProblems(await image(3).png({ palette: true }).toBuffer(), size)[0], /isn't 8-bit RGB/)
  assert.throws(() => pngProblems(Buffer.from('GIF89a'), size), /not a PNG/)
})

test('the compose step refuses captures that are stale, short, doubled or changed (#514)', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'decanti-captures-'))
  try {
    const png = async (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#123456' } }).png().toBuffer()
    const files = new Map<string, Buffer>()
    for (const set of SETS) files.set(set.id, await png(set.width, set.height))
    type Capture = { set: string; theme: string; shot: string; file: string; width: number; height: number; pixelRatio: number; sha256: string }
    const captures: Capture[] = SETS.flatMap((set: { id: string; width: number; height: number; pixelRatio: number }) => THEMES.flatMap((theme: string) => SHOTS.map((shot: { id: string }) => {
      const file = `${set.id}/${theme}/${shot.id}.png`
      const bytes = files.get(set.id)!
      mkdirSync(dirname(join(folder, file)), { recursive: true })
      writeFileSync(join(folder, file), bytes)
      return { set: set.id, theme, shot: shot.id, file, width: set.width, height: set.height, pixelRatio: set.pixelRatio, sha256: sha256(bytes) }
    })))
    const save = (list: Capture[], index: object = {}) => writeFileSync(join(folder, 'captures.json'), JSON.stringify({ commit: 'abc', clean: true, captures: list, ...index }))
    const read = () => readCaptures(folder, { commit: 'abc' })
    save(captures)
    assert.equal(read().captures.length, 30)
    // Without a commit given, it is the one checked out.
    assert.throws(() => readCaptures(folder), /was captured at commit abc, not this one/)
    save(captures, { commit: 'old' })
    assert.throws(read, /was captured at commit old/)
    save(captures, { clean: false })
    assert.throws(read, /uncommitted changes/)
    save(captures.slice(1))
    assert.throws(read, /is missing ios-6.9\/red\/01-menu-scan/)
    save([...captures.slice(1), captures[1]!])
    assert.throws(read, /is missing ios-6.9\/red\/01-menu-scan; lists ios-6.9\/red\/02-cellar 2 times/)
    save([{ ...captures[0]!, width: 8, height: 4 }, ...captures.slice(1)])
    assert.throws(read, /wrong file or size for ios-6.9\/red\/01-menu-scan/)
    save(captures)
    writeFileSync(join(folder, captures[0]!.file), await sharp(files.get('ios-6.9')).negate().png().toBuffer())
    assert.throws(read, /was changed after the capture/)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('without Playwright the command says so, fails and leaves the last set alone (#514)', () => {
  const folder = mkdtempSync(join(tmpdir(), 'decanti-captures-'))
  try {
    const out = join(folder, 'captures')
    const finished = join(folder, 'finished')
    mkdirSync(finished)
    writeFileSync(join(finished, 'manifest.json'), 'the last finished set')
    mkdirSync(out)
    writeFileSync(join(out, 'captures.json'), 'the last good set')
    // A fake npm whose global folder is empty: the harness finds Playwright through `npm root -g`.
    writeFileSync(join(folder, 'npm'), `#!/bin/sh\necho ${folder}\n`, { mode: 0o755 })
    const run = (to: string) => spawnSync(process.execPath, [join(root, 'scripts/store-screenshots.mjs'), '--out', to, '--set', finished], { encoding: 'utf8', env: { ...process.env, NODE_PATH: '', PATH: `${folder}:${process.env.PATH}` } })
    const missing = run(out)
    assert.equal(missing.status, 1, missing.stdout)
    assert.match(missing.stderr, /Playwright isn't installed[\s\S]*Nothing was written/)
    assert.equal(readFileSync(join(out, 'captures.json'), 'utf8'), 'the last good set')
    assert.equal(readFileSync(join(finished, 'manifest.json'), 'utf8'), 'the last finished set')
    assert.deepEqual(readdirSync(folder).sort(), ['captures', 'finished', 'npm'])
    // A folder that isn't a set of captures is never replaced.
    assert.match(run(folder).stderr, /has other files in it/)
    assert.ok(existsSync(out))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('the states a store shot may not show still exist in the app under those names (#514)', () => {
  const source = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tsx')).map((name) => readFileSync(join(root, 'src', name), 'utf8')).join('\n')
  for (const selector of UNWANTED.filter((name: string) => name.startsWith('.'))) assert.match(source, new RegExp(`(?<![\\w-])${selector.slice(1)}(?![\\w-])`), `nothing in src is called ${selector}`)
})

test('raw store captures are never committed (#514)', () => {
  assert.equal(execFileSync('git', ['ls-files', 'store-captures'], { cwd: root, encoding: 'utf8' }), '')
  assert.equal(spawnSync('git', ['check-ignore', '-q', 'store-captures/captures.json'], { cwd: root }).status, 0)
})

test('the committed store set is whole, and the stores would take it (#514)', () => {
  const folder = join(root, 'docs/store/screenshots')
  const names = ['01-menu-scan', '02-cellar', '03-friends', '04-wine', '05-passport'].map((name) => `${name}.png`)
  const expected = [...['ios-6.3', 'ios-6.9', 'play'].flatMap((set) => names.map((name) => `${set}/${name}`)), 'play/feature-graphic.png']
  const found = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(folder, name)).isFile()).sort()
  assert.deepEqual(found, ['manifest.json', ...expected].sort())
  type Entry = { file: string; commit: string; theme: string; width: number; height: number; caption: string; note?: string; alt?: string; sha256: string }
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')) as { clean: boolean; files: Entry[] }
  assert.equal(manifest.clean, true)
  assert.deepEqual(manifest.files.map(({ file }) => file).sort(), expected.sort())
  assert.deepEqual([...new Set(manifest.files.map(({ theme }) => theme))].sort(), ['red', 'white'])
  const sizes: Record<string, [number, number]> = { 'ios-6.9': [1320, 2868], 'ios-6.3': [1206, 2622], play: [1080, 1920] }
  for (const entry of manifest.files) {
    const [width, height] = entry.file === 'play/feature-graphic.png' ? [1024, 500] : sizes[entry.file.split('/')[0]!]!
    const png = readFileSync(join(folder, entry.file))
    assert.deepEqual(pngProblems(png, { width, height }), [], entry.file)
    assert.equal(sha256(png), entry.sha256, `${entry.file} was changed by hand: run npm run store:screenshots`)
    assert.deepEqual([entry.width, entry.height], [width, height])
    assert.match(entry.commit, /^[0-9a-f]{40}$/)
    // A caption, note or alt text changed in the code needs a new set.
    const now = FILES.find((one: Entry) => one.file === entry.file)
    assert.deepEqual([entry.theme, entry.caption, entry.note, entry.alt], [now.theme, now.caption, now.note, now.alt], `${entry.file} is older than its caption, note, theme or alt text`)
  }
})

test("a finished store image's words are the approved ones, on two lines, with alt text for Play (#514)", () => {
  assert.equal(FILES.length, 16)
  for (const entry of FILES) assert.deepEqual(wordProblems(entry), [], entry.file)
  const play = FILES.find((entry: { file: string }) => entry.file === 'play/01-menu-scan.png')
  assert.match(wordProblems({ ...play, lines: ['Scan a wine list.', 'See what matches your tastes.'] })[0], /has the caption/)
  assert.match(wordProblems({ ...play, lines: ['Scan a wine list.', 'See what matches', 'your taste.'] })[0], /3 lines/)
  for (const alt of [undefined, 'Photo of a cellar', 'x'.repeat(141)]) assert.match(wordProblems({ ...play, alt })[0], /needs alt text/)
  for (const note of [undefined, 'Likely scores cost extra.']) assert.match(wordProblems({ ...play, note })[0], /says what needs Decanti Pro/)
})

test('the note under a caption must be seen, readable and on its label (#514)', () => {
  const seen = { solid: 40, contrast: 5.36 }
  const box = { size: 3, bottom: 16 }
  const problems = (measured: object, where: object = {}) => noteProblems({ ...seen, ...measured }, { ...box, ...where }, { width: 100, block: 17 }).join('; ')
  assert.equal(problems({}), '')
  // Hidden, in the label's colour or wholly under the app's picture: no pixel of it is left.
  assert.match(problems({ solid: 0 }), /can't be seen/)
  assert.match(problems({ contrast: 4.4 }), /contrast of 4.40/)
  assert.match(problems({}, { size: 2.7 }), /under 2.8% of the width/)
  assert.match(problems({}, { bottom: 18 }), /note that runs off its label/)
})

test('a finished store image may not cut what its caption is about, a line of text, or show the tab bar (#514)', () => {
  const box = { x: 40, width: 200 }
  const capture = { set: 'ios-6.9', width: 1320, height: 2868, pixelRatio: 3, tabBarSpace: 249, floor: 2868, sheet: null, claim: [{ ...box, y: 500, height: 100 }], pro: [{ ...box, y: 700, height: 60 }], parts: [] }
  const view = windowOf(capture)
  assert.deepEqual(view, { from: LAYOUT['ios-6.9'].skip, to: 2868 - LAYOUT['ios-6.9'].band, top: LAYOUT['ios-6.9'].band, radius: 0 })
  const problems = (change: object, at = view) => windowProblems({ ...capture, ...change }, at).join('; ')
  assert.equal(problems({}), '')
  assert.match(problems({ claim: [{ ...box, y: view.to - 50, height: 100 }] }), /doesn't show all of a claim box/)
  assert.match(problems({ pro: [{ ...box, y: view.to - 50, height: 100 }] }), /doesn't show all of a pro box/)
  assert.match(problems({ parts: [{ ...box, y: view.to - 20, height: 40, what: 'the text "Chablis"', card: false }] }), /cuts through the text "Chablis" at the bottom/)
  const card = (y: number) => problems({ parts: [{ ...box, y, height: 300, what: 'a card', card: true }] })
  assert.equal(card(view.to - 100), '', 'a card may run off the bottom')
  assert.equal(card(view.to), '')
  assert.match(card(view.to - 1), /leaves only a line of a card/)
  // QA on #529: a card that ends just past the edge, or just inside it, leaves its bottom border as a line along it.
  for (const past of [-11, -1, 0, 2, 11]) assert.match(card(view.to - 300 + past), /puts the bottom line of a card on the bottom edge/, `ends ${past}px past the edge`)
  for (const past of [-12, 12]) assert.equal(card(view.to - 300 + past), '', `ends ${past}px past the edge`)
  // QA on #531: a bordered button, 64 CSS px tall or less, got a letter's pixel of slack, which sliced its border.
  const small = (past: number, lined: boolean) => problems({ parts: [{ ...box, y: view.to - 96 + past, height: 96, what: 'a button', card: false, lined, paintedBottom: view.to + past }] })
  for (const past of [0, 1]) assert.equal(small(past, true), 'puts the bottom line of a button on the bottom edge', `ends ${past}px past the edge`)
  for (const past of [2, 48, 94]) assert.equal(small(past, true), 'cuts through a button at the bottom', `ends ${past}px past the edge`)
  for (const past of [-11, -1, 96]) assert.equal(small(past, true), '', `ends ${past}px past the edge`)
  // QA on #856: at a fractional position the border is painted lower than the recorded box ends.
  for (const bottom of [view.to - 1, view.to - 0.41, view.to, view.to + 0.4]) {
    const css = bottom / 3
    const part = { ...box, y: Math.round((css - 32) * 3), height: 96, what: 'a button', card: false, lined: true, paintedBottom: paintedBottom(css, 3) }
    assert.equal(problems({ parts: [part] }), 'puts the bottom line of a button on the bottom edge', `bottom at ${bottom}`)
  }
  // Painted rows never end below what `paintedBottom` says, for any fraction of a CSS pixel.
  for (const ratio of [3, 2.5]) for (let css = 100; css < 101; css += 1 / 64) assert.ok(paintedBottom(css, ratio) >= Math.ceil(Math.round(css) * ratio), `at ${css} x${ratio}`)
  for (const past of [0, 1]) assert.equal(small(past, false), '', 'what has no border keeps its pixel of slack')
  assert.match(problems({}, { ...view, to: 2700 }), /reaches the tab bar/)
  assert.match(problems({ floor: 2000 }), /reaches the tab bar/)
  assert.match(problems({ sheet: { top: 700, radius: 60 } }, windowOf({ ...capture, sheet: { top: 700, radius: 60 } })), /gives the label 24.4% of the image/)
})

test('a finished caption must be big, readable, whole and away from the edges (#514)', () => {
  // The White accent and its text, as WCAG measures them.
  assert.deepEqual([COLOURS.band, COLOURS.caption], ['#a35447', '#fff'])
  assert.equal(contrast([163, 84, 71], [255, 255, 255]).toFixed(2), '5.36')
  assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21)

  // A 100x100 picture: a label with one lighter pixel right behind white text.
  const image = { width: 100, height: 100 }
  const without = Buffer.alloc(100 * 100 * 3)
  for (let at = 0; at < 100 * 100; at++) without.set([163, 84, 71], at * 3)
  without.set([240, 230, 230], (10 * 100 + 20) * 3)
  const shown = Buffer.from(without)
  for (let y = 8; y < 14; y++) for (let x = 10; x < 60; x++) shown.set([255, 255, 255], (y * 100 + x) * 3)
  const facts = captionFacts(shown, without, image, [255, 255, 255])
  assert.deepEqual([facts.left, facts.top, facts.right, facts.bottom, facts.solid], [10, 8, 60, 14, 300])
  assert.ok(facts.contrast < 1.3, 'the worst pixel behind the text counts, not the average')

  const good = { left: 10, top: 8, right: 60, bottom: 14, solid: 300, contrast: 5.36, size: 7, lines: 2 }
  const problems = (change: object) => captionProblems({ ...good, ...change }, { ...image, block: 17 }, 2).join('; ')
  assert.equal(problems({}), '')
  assert.match(problems({ contrast: 4.4 }), /contrast of 4.40, under 4.5/)
  assert.match(problems({ size: 6.3 }), /under 6.4% of the width/)
  assert.match(problems({ lines: 3 }), /into 3 lines, not 2/)
  for (const edge of [{ left: 3 }, { right: 97 }, { top: 3 }]) assert.match(problems(edge), /within 4.0% of an edge/)
  assert.match(problems({ bottom: 18 }), /runs off its label/)
  assert.match(problems({ solid: 0 }), /no caption/)
})

test("a finished store image must hold the capture's own pixels (#514)", () => {
  const width = 4
  const capture = Buffer.from(Array.from({ length: width * 6 * 3 }, (_, n) => n))
  const view = { from: 1, to: 5, top: 2, radius: 0 }
  const finished = Buffer.concat([Buffer.alloc(width * 2 * 3, 255), capture.subarray(width * 3, width * 5 * 3)])
  assert.equal(holdsCapture(finished, capture, { width }, view), true)
  finished[finished.length - 1]! ^= 1
  assert.equal(holdsCapture(finished, capture, { width }, view), false)
})

test("the command's own folders never make a clean checkout look changed (#514)", () => {
  const folder = mkdtempSync(join(tmpdir(), 'decanti-clean-'))
  try {
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: folder })
    git('init', '-q')
    writeFileSync(join(folder, 'code.mjs'), 'one')
    git('add', '.')
    git('commit', '-qm', 'one')
    const out = join(folder, 'my captures')
    mkdirSync(`${out}.partial-1`)
    writeFileSync(join(`${out}.partial-1`, 'a.png'), '')
    assert.deepEqual(uncommitted(folder, [out, `${out}.partial-1`, tmpdir()]), [])
    replaceFolder(`${out}.partial-1`, out)
    assert.deepEqual(readdirSync(folder).sort(), ['.git', 'code.mjs', 'my captures'])
    assert.deepEqual(uncommitted(folder, [out]), [])
    writeFileSync(join(folder, 'code.mjs'), 'two')
    writeFileSync(join(folder, 'new.mjs'), '')
    assert.deepEqual(uncommitted(folder, [out]), ['code.mjs', 'new.mjs'])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
