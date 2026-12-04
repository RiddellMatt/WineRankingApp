import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const memory = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value)
    },
    removeItem: (key: string) => {
      memory.delete(key)
    },
    clear: () => {
      memory.clear()
    },
  },
})

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const example = await server.ssrLoadModule('/src/lib/cellarExample.ts')

test.after(async () => {
  await server.close()
})

test('the example shows only on an empty tried list that has not been dismissed', () => {
  assert.equal(example.cellarExampleVisible(0, false), true)
  assert.equal(example.cellarExampleVisible(1, false), false)
  assert.equal(example.cellarExampleVisible(0, true), false)
})

test('the example is one high score on the ten-point scale', () => {
  assert.equal(example.CELLAR_EXAMPLE.rank, 1)
  assert.equal(example.CELLAR_EXAMPLE.score, 9)
  assert.ok(example.CELLAR_EXAMPLE.score <= 10)
  assert.match(example.CELLAR_EXAMPLE_CAPTION, /ranked by how much you liked them/)
})

test('removing the example is remembered for that account and stays out of the cellar', () => {
  memory.clear()
  assert.equal(example.hasDismissedCellarExample('user-a'), false)
  example.dismissCellarExample('user-a')
  assert.equal(example.hasDismissedCellarExample('user-a'), true)
  assert.equal(example.hasDismissedCellarExample('user-b'), false)
  assert.equal(example.hasDismissedCellarExample(null), false)
  const stored = [...memory.values()]
  assert.deepEqual(stored, ['1'])
  assert.equal(JSON.stringify([...memory.entries()]).includes('Pinot'), false)
})
