import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer, type ViteDevServer } from 'vite'
import type { ShareWineCardInput } from '../src/lib/shareWineCard.ts'

// The share sheet says who can see a shared link, and whose tasting note is on it (#550).
const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { ShareWineCardSheet } = await server.ssrLoadModule('/src/components/ShareWineCardSheet.tsx')
const { menuMatchShareInput } = await server.ssrLoadModule('/src/lib/menuShare.ts')

test.after(async () => {
  await server.close()
})

const CARD = 'Anyone with the link can see this card.'
const YOURS = 'Anyone with the link can see this card, including your tasting note.'
const THEIRS = 'Anyone with the link can see this card, including their tasting note.'

/** The first render, before any preview: the sheet's only paragraphs, and that they come before the buttons. */
function visibilityLine(input: ShareWineCardInput): string | undefined {
  const html = renderToStaticMarkup(createElement(ShareWineCardSheet, { open: true, input, onClose() {} }))
  const [aboveButtons] = html.split('share-destination-row')
  const lines = [...aboveButtons!.matchAll(/<p [^>]*>([^<]*)<\/p>/g)].map((m) => m[1])
  assert.equal(lines.length, 2)
  assert.match(html, /share-sheet-preview is-loading/)
  return lines[1]
}

const shared = (notes: string, attribution?: string): ShareWineCardInput => ({
  wine: { name: 'Barolo', winery: 'Vietti', vintage: 2019, type: 'Red', varietal: 'Nebbiolo', region: '', notes, taste: {} } as unknown as ShareWineCardInput['wine'],
  score: 9,
  attribution,
})

test('your own wine with a note says the link shows your note', () => {
  assert.equal(visibilityLine(shared('Rose and tar.')), YOURS)
})

test("a friend's wine with a note says the link shows their note", () => {
  assert.equal(visibilityLine(shared('Rose and tar.', "From Alex's cellar")), THEIRS)
  assert.equal(visibilityLine(shared('Rose and tar.', "Alex's pick")), THEIRS)
})

test('no note, or only spaces, mentions no note', () => {
  for (const notes of ['', ' \n ']) {
    assert.equal(visibilityLine(shared(notes)), CARD)
    assert.equal(visibilityLine(shared(notes, "Alex's pick")), CARD)
  }
})

test("a menu pick's reasons are not called a tasting note", () => {
  const input = menuMatchShareInput({ line: '2019 Barolo', winery: '', wineName: 'Barolo', vintage: '2019', price: null, score: 85, reasons: ['Close to wines you rate highly'] })
  assert.notEqual(input.wine.notes, '')
  assert.equal(visibilityLine(input), CARD)
})
