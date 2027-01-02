import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import test from 'node:test'
import { GROUPS, SLOW_FIRST, selectTests } from './test-selection.mjs'

const NAMES = readdirSync(new URL('.', import.meta.url)).filter((name) => /\.test\./.test(name))
const local = (changed: string[] | null, env = {}) => selectTests(NAMES, changed, env).files
const pull = { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' }
const has = (files: string[], name: string) => files.includes(name)

test('every listed slow file exists, and every group matches one', () => {
  for (const name of SLOW_FIRST) assert.ok(NAMES.includes(name), name)
  for (const group of GROUPS) assert.ok(NAMES.some((name) => group.files.test(name)), group.name)
})

test('main, an unknown change and TEST_ALL run every file, slowest first', () => {
  const runs = [local(null), local([]), local(['src/types.ts'], { TEST_ALL: '1' }), local(['src/types.ts'], { CI: 'true', GITHUB_EVENT_NAME: 'push' })]
  for (const files of runs) assert.deepEqual([...files].sort(), [...NAMES].sort())
  assert.deepEqual(runs[0].slice(0, SLOW_FIRST.length), SLOW_FIRST)
})

test('a change they do not read leaves the slow groups out, and nothing else', () => {
  const left = NAMES.filter((name) => !local(['src/types.ts']).includes(name))
  assert.deepEqual(left.sort(), ['launch-screen.test.ts', 'sim-flows-2.test.ts', 'sim-flows-3.test.ts', 'sim-flows.test.ts', 'site-render.test.ts'])
  assert.ok(has(local(['src/types.ts']), 'release-bundle.test.ts'))
  // CI leaves out only the simulator tests.
  const ci = local(['src/types.ts'], pull)
  assert.ok(has(ci, 'launch-screen.test.ts') && has(ci, 'site-render.test.ts') && !has(ci, 'sim-flows.test.ts'))
})

test('a change to something a group reads runs it', () => {
  for (const path of ['scripts/sim-screenshots.sh', 'scripts/harness/backend.mjs', 'mobile/flows/menu-scan.yaml', 'src/App.tsx', 'package.json', 'scripts/test-selection.mjs']) {
    assert.ok(has(local([path], pull), 'sim-flows-3.test.ts'), path)
  }
  assert.ok(has(local(['src/index.css']), 'launch-screen.test.ts'))
  assert.ok(has(local(['site/index.html']), 'site-render.test.ts'))
  assert.ok(has(local(['scripts/og-card.html']), 'site-render.test.ts'))
  assert.ok(has(local(['src/components/WineForm.tsx'], pull), 'sim-flows-2.test.ts'))
  for (const group of GROUPS) {
    for (const name of NAMES.filter((one) => group.files.test(one))) assert.ok(has(local([`scripts/${name}`]), name), name)
  }
})
