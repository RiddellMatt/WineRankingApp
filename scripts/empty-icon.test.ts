import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// DESIGN.md, Icons: no emoji as icons. An empty state draws its emoji key through MilestoneGlyph.
test('empty states draw a line icon, never a raw emoji', () => {
  const found: string[] = []
  for (const file of readdirSync('src/components').filter((name) => name.endsWith('.tsx'))) {
    const source = readFileSync(`src/components/${file}`, 'utf8')
    for (const [, inside] of source.matchAll(/className="empty-icon"[^>]*>([\s\S]*?)<\/span>/g)) {
      found.push(file)
      assert.match(inside.trim(), /^<[A-Z]/, `${file}: the empty state's icon is not a component`)
    }
  }
  assert.deepEqual(found, ['ActivityFeed.tsx'], 'the empty states with an icon')
})

// An empty Passport shows blank stamps instead of an icon, so its marks are held to the same rule.
test('the Passport draws every emoji key through MilestoneGlyph, flags included', () => {
  let keys = 0
  for (const file of ['WinePassport.tsx', 'PassportEntry.tsx', 'PassportMarks.tsx', 'MonthlyChallengeCard.tsx', 'StampWinesModal.tsx']) {
    const source = readFileSync(`src/components/${file}`, 'utf8')
    keys += [...source.matchAll(/<MilestoneGlyph icon=/g)].length
    assert.doesNotMatch(source.replace(/<MilestoneGlyph icon=[^>]*>/g, ''), /\p{Extended_Pictographic}|\p{Regional_Indicator}|\{\w+(\.\w+)*\.(flag|icon)\}\s*</u, `${file}: an emoji drawn as it is`)
  }
  assert.ok(keys >= 4, 'found the marks')
  assert.match(readFileSync('src/components/WinePassport.tsx', 'utf8'), /passport-blank passport-empty-state/)
})
