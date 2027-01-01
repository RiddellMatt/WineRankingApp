import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { loadPlaywright } from '../index.mjs'

export const name = 'The wine form opens at the note, ready to type, or at the photos, for the buttons on a wine’s details (#1015, #1016)'

// The buttons themselves are in wine-details-opening. Here the form is on a page of its own, so each kind of wine can be tried.
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const ENTRY = '/form-at-a-field.tsx'
const PAGE = `
import '/src/index.css'
import { createRoot } from 'react-dom/client'
import { WineForm } from '/src/components/WineForm.tsx'
const asked = new URLSearchParams(location.search)
document.documentElement.dataset.theme = 'classic'
const wine = {
  id: '1', name: 'Barolo Riserva', winery: 'Marchesi di Barolo', vintage: 2016, type: 'Red', varietal: 'Nebbiolo', region: 'Piedmont, Italy', glassPrice: null, bottlePrice: 85,
  rating: Number(asked.get('score')), ratingEnjoyment: Number(asked.get('score')), ratingValue: null, notes: asked.get('notes') ?? '', purchasedAt: '', triedOn: '2026-06-15',
  pours: [], photos: [], taste: {}, tasteSource: 'typical', tastingTags: [], withFriendIds: [], comparedWithIds: [], status: 'tried', addedAt: 1,
}
createRoot(document.getElementById('root')).render(
  <WineForm initial={wine} cellarWines={[wine]} rankingPreference="taste_first" openAt={asked.get('at') ?? undefined} onSave={() => {}} onClose={() => {}} />,
)
`

export const check = async () => {
  const server = await createServer({
    root: ROOT, configFile: false, envDir: false, logLevel: 'error', cacheDir: 'node_modules/.vite-form-check',
    define: { __HARNESS__: 'false' },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      react(),
      {
        name: 'form-page',
        resolveId: (id) => (id === ENTRY ? ENTRY : undefined),
        load: (id) => (id === ENTRY ? PAGE : undefined),
        configureServer({ middlewares, transformIndexHtml }) {
          middlewares.use(async (request, response, next) => {
            if (!request.url.startsWith('/form?')) return next()
            response.setHeader('content-type', 'text/html')
            response.end(await transformIndexHtml(request.url, `<meta name="viewport" content="width=device-width"><div id="root"></div><script type="module" src="${ENTRY}"></script>`))
          })
        },
      },
    ],
  })
  await server.listen()
  const browser = await loadPlaywright().chromium.launch({ args: ['--no-proxy-server'] })
  try {
    for (const size of [{ width: 375, height: 667 }, { width: 430, height: 932 }]) {
      const page = await browser.newPage({ viewport: size })
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      // `score` 0: a wine never scored opens on its score, unless a field was asked for.
      for (const [at, query, part] of [
        [undefined, 'score=9', null],
        ['note', 'score=9', '.note-field'],
        ['note', 'score=0&notes=Rose+and+tar', '.note-field'],
        ['photos', 'score=9', '.wine-photo-field'],
        ['photos', 'score=0', '.wine-photo-field'],
      ]) {
        const where = `${size.width}, ${at ?? 'no field'}, ${query}`
        await page.goto(`${server.resolvedUrls.local[0]}form?${query}${at ? `&at=${at}` : ''}`)
        await page.locator('.wine-form-modal').waitFor()
        // Past the sheet's own opening, during which the form keeps the field in view.
        await page.waitForTimeout(1200)
        if (!part) {
          assert.equal(await page.locator('.note-field, .wine-photo-field').count(), 0, `${where}: both wait behind their buttons`)
          assert.equal(await page.locator('.wine-form-body').evaluate((box) => box.scrollTop), 0, where)
          continue
        }
        const seen = await page.locator(part).evaluate((el) => {
          const [box, shown] = [el.getBoundingClientRect(), document.querySelector('.wine-form-body').getBoundingClientRect()]
          return { above: shown.top - box.top, below: box.bottom - shown.bottom }
        })
        assert.ok(seen.above <= 1 && seen.below <= 1, `${where}: all of it is in view (${JSON.stringify(seen)})`)
        assert.equal(await page.evaluate(() => document.activeElement?.tagName), at === 'note' ? 'TEXTAREA' : 'BODY', `${where}: where typing goes`)
        if (at === 'note') {
          await page.keyboard.type('Z')
          assert.match(await page.locator('.note-field textarea').inputValue(), /Z/, where)
        } else {
          for (const button of ['Take photo', 'Choose photos']) assert.ok(await page.locator('.wine-photo-actions').getByText(button).first().isVisible(), `${where}: ${button}`)
        }
      }
      assert.deepEqual(errors, [])
      await page.close()
    }
  } finally {
    await browser.close()
    await server.close()
  }
}
