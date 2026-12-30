import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// DESIGN.md, Icons: no emoji as icons. An empty state draws its emoji key through MilestoneGlyph.
test('empty states draw a line icon, never a raw emoji', () => {
  let found = 0
  for (const file of readdirSync('src/components').filter((name) => name.endsWith('.tsx'))) {
    const source = readFileSync(`src/components/${file}`, 'utf8')
    for (const [, inside] of source.matchAll(/className="empty-icon"[^>]*>([\s\S]*?)<\/span>/g)) {
      found += 1
      assert.match(inside.trim(), /^<[A-Z]/, `${file}: the empty state's icon is not a component`)
    }
  }
  assert.ok(found >= 2, 'found the empty states')
})
