import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'compare-'))
writeFileSync(join(dir, 'a.png'), 'x')
const version = (says: string) => ({ image: 'a.png', says })
const spec = {
  screen: 'Passport', purpose: 'p', recommendation: 'r', limits: 'l',
  parts: [{ name: 'First <look>', pick: 'ours', why: 'w', today: version('t'), hallmark: version('h'), ours: version('o') }],
  full: [{ theme: 'Red', today: 'a.png', hallmark: 'a.png', ours: 'a.png' }],
}
const run = (body: unknown, out: string) => {
  writeFileSync(join(dir, 'spec.json'), JSON.stringify(body))
  return spawnSync('node', ['scripts/render-compare.mjs', join(dir, 'spec.json'), join(dir, out)], { encoding: 'utf8' })
}

test('the sign-off page names all three versions, suggests one and carries its pictures', () => {
  assert.equal(run(spec, 'ok').status, 0)
  const page = readFileSync(join(dir, 'ok', 'index.html'), 'utf8')
  for (const name of ['<b>A</b> Today', '<b>B</b> Hallmark', '<b>C</b> Ours', 'First &lt;look&gt;']) assert.ok(page.includes(name), name)
  assert.match(page, /value="1C" checked/)
  for (const [, file] of page.matchAll(/src="([^"]+)"/g)) assert.ok(existsSync(join(dir, 'ok', file!)), file)
})

test('a page with a version or a reason missing is refused, by name', () => {
  const [part] = spec.parts
  const result = run({ ...spec, parts: [{ ...part, why: '', hallmark: undefined }] }, 'bad')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /parts\[0\]\.why.*parts\[0\]\.hallmark\.image/)
  assert.ok(!existsSync(join(dir, 'bad')))
})
