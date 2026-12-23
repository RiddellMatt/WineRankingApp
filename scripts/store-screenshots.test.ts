import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../src/config.ts'
import { FREE_AI_SCANS } from '../supabase/functions/_shared/scanQuota.ts'
// @ts-expect-error plain JavaScript, no types
import { USER_ID } from './harness/backend.mjs'
// @ts-expect-error plain JavaScript, no types
import { pngProblems, readCaptures, sha256 } from './store/captures.mjs'
// @ts-expect-error plain JavaScript, no types
import { COMPLETED_REGIONS, DETAIL_WINE, INVENTED, MENU, routes, SCANS_LEFT } from './store/fixture.mjs'
// @ts-expect-error plain JavaScript, no types
import { SETS, SHOTS, THEMES, UNWANTED } from './store/shots.mjs'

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
  assert.ok(SCANS_LEFT > 0 && SCANS_LEFT < FREE_AI_SCANS)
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
    ['05-passport', 'Your wine passport, region by region.'],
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
    const out = join(folder, 'set')
    mkdirSync(out)
    writeFileSync(join(out, 'captures.json'), 'the last good set')
    // A fake npm whose global folder is empty: the harness finds Playwright through `npm root -g`.
    writeFileSync(join(folder, 'npm'), `#!/bin/sh\necho ${folder}\n`, { mode: 0o755 })
    const run = (to: string) => spawnSync(process.execPath, [join(root, 'scripts/store-screenshots.mjs'), '--out', to], { encoding: 'utf8', env: { ...process.env, NODE_PATH: '', PATH: `${folder}:${process.env.PATH}` } })
    const missing = run(out)
    assert.equal(missing.status, 1, missing.stdout)
    assert.match(missing.stderr, /Playwright isn't installed[\s\S]*Nothing was written/)
    assert.equal(readFileSync(join(out, 'captures.json'), 'utf8'), 'the last good set')
    assert.deepEqual(readdirSync(folder).sort(), ['npm', 'set'])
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
