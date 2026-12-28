import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
after(() => vite.close())
const { parseDecantiExport } = (await vite.ssrLoadModule('/src/lib/decantiExport.ts')) as typeof import('../src/lib/decantiExport.ts')

test('a Decanti export gives its wines, the last one for each id (#663)', () => {
  const wines = parseDecantiExport(JSON.stringify([{ id: 'a', name: 'Old' }, null, { id: 'b' }, { id: 'a', name: 'New', status: 'wishlist' }]))
  assert.deepEqual(wines.map(({ id, name, status }) => [id, name, status]), [['a', 'New', 'wishlist']])
  assert.deepEqual(parseDecantiExport('[]'), [])
})

test('a file that is no Decanti export is refused (#663)', () => {
  for (const text of ['', 'name,winery', '{"id":"a","name":"b"}', 'null', '[1]', '[{"id":1,"name":"b"}]']) assert.throws(() => parseDecantiExport(text), text)
})
