import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const { paywallCopy } = await server.ssrLoadModule('/src/lib/paywallCopy.ts')
const { freeTrialLabel, yearlySavingsPercent } = await server.ssrLoadModule('/src/lib/proTrial.ts')

test.after(async () => {
  await server.close()
})

test('the free counter says how many wines are left, not that the cellar is full', () => {
  assert.equal(paywallCopy('cellar_counter', { winesUsed: 17 }).title, '3 free wines left')
  assert.equal(paywallCopy('cellar_counter', { winesUsed: 19 }).title, '1 free wine left')
  assert.equal(paywallCopy('cellar_counter', { winesUsed: 20 }).title, 'Your cellar is full')
  assert.equal(paywallCopy('cellar_counter').title, 'Your cellar is full')
})

test('a full cellar leads with unlimited wines', () => {
  const copy = paywallCopy('cellar_full')
  assert.equal(copy.title, 'Your cellar is full')
  assert.match(copy.benefits[0], /Unlimited wines/)
})

test('a menu scan leads with menu scans', () => {
  assert.match(paywallCopy('menu_scan').benefits[0], /menu and shelf scans/)
})

test('the import sheet says unrated wines come in too (#998)', () => {
  const copy = paywallCopy('history_import')
  assert.equal(copy.title, 'Bring your whole history')
  assert.equal(copy.lead, 'Import your wines from Vivino, CellarTracker or a spreadsheet, rated or not.')
})

test('every source gets a title and no more than four benefits', () => {
  for (const source of [
    'cellar_full', 'cellar_limit_banner', 'wishlist_full', 'wishlist_limit_banner',
    'wishlist_from_menu', 'menu_scan', 'label_scan', 'insights', 'export', 'import',
    'tasting_tags', 'settings', 'other',
  ]) {
    const copy = paywallCopy(source)
    assert.ok(copy.title.length > 0, source)
    assert.ok(copy.benefits.length > 0 && copy.benefits.length <= 4, source)
    assert.equal(new Set(copy.benefits).size, copy.benefits.length, source)
  }
})

test('trial periods read naturally', () => {
  assert.equal(freeTrialLabel({ unit: 'DAY', value: 7 }), '7-day free trial')
  assert.equal(freeTrialLabel({ unit: 'WEEK', value: 1 }), '7-day free trial')
  assert.equal(freeTrialLabel({ unit: 'MONTH', value: 1 }), '1-month free trial')
  assert.equal(freeTrialLabel({ unit: 'DAY', value: 0 }), null)
  assert.equal(freeTrialLabel(null), null)
})

test('yearly savings round down and need real numbers', () => {
  assert.equal(yearlySavingsPercent(59.99, 6.99), 28)
  assert.equal(yearlySavingsPercent(80, 6.99), null)
  assert.equal(yearlySavingsPercent(null, 6.99), null)
})
