import { sharePageRoutingScript, SHARE_APP_STORE_URL, SHARE_PLAY_STORE_URL } from '../../../src/lib/storeRouting.ts'
import { escapeHtml } from './wineShareHtml.ts'

const DEFAULT_SITE = 'https://decantiwine.com/'

export interface TopListItem {
  rank: number
  name: string
  winery?: string
  vintage?: string
  type?: string
  score: string
}

export interface TopListPage {
  title: string
  items: TopListItem[]
  referralCode?: string | null
  siteUrl?: string
}

/** Keep only the fields the page shows, as short strings. Stored JSON is never trusted as-is. */
export function cleanTopListItems(raw: unknown): TopListItem[] {
  if (!Array.isArray(raw)) return []
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  return raw.slice(0, 10).flatMap((row, index) => {
    if (!row || typeof row !== 'object') return []
    const o = row as Record<string, unknown>
    const name = text(o.name, 120)
    const score = text(o.score, 16)
    if (!name || !score) return []
    return [
      {
        rank: index + 1,
        name,
        winery: text(o.winery, 120),
        vintage: text(o.vintage, 8),
        type: text(o.type, 16),
        score,
      },
    ]
  })
}

/** Public page for a shared top-10 list. Every stored string is escaped. */
export function renderTopListHtml(page: TopListPage): string {
  const site = page.siteUrl ?? DEFAULT_SITE
  const title = escapeHtml(page.title.trim() || 'A top 10 on Decanti')
  const first = page.items[0]
  const description = escapeHtml(
    first ? `Number one: ${first.name}${first.winery ? `, ${first.winery}` : ''}. Ranked on Decanti.` : 'Wines ranked on Decanti.',
  )
  const ref = escapeHtml(page.referralCode?.trim() ?? '')
  const rows = page.items
    .map((item) => {
      const meta = [item.vintage, item.winery, item.type].filter(Boolean).map((v) => escapeHtml(v!)).join(' · ')
      return `<li><span class="rank">${item.rank}</span><span class="wine"><strong>${escapeHtml(item.name)}</strong>${
        meta ? `<small>${meta}</small>` : ''
      }</span><span class="score">${escapeHtml(item.score)}</span></li>`
    })
    .join('\n      ')

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <meta name="robots" content="noindex">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:type" content="website">
  <meta name="twitter:card" content="summary">
  <style>
    body { margin: 0; background: #12080c; color: #f7eef1; font-family: Inter, system-ui, -apple-system, sans-serif; }
    main { max-width: 30rem; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
    h1 { font-family: Georgia, "Times New Roman", serif; font-size: 1.75rem; margin: 0 0 1.25rem; }
    ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
    li { display: flex; align-items: center; gap: 0.85rem; padding: 0.8rem 0.9rem; border: 1px solid #4a2834; border-radius: 14px; background: #1c0e14; }
    .rank { flex: 0 0 2rem; height: 2rem; display: grid; place-items: center; border-radius: 999px; border: 1px solid #4a2834; font-weight: 600; }
    li:nth-child(1) .rank { background: #e8b04b; color: #2a1a05; border-color: transparent; }
    li:nth-child(2) .rank { background: #c9ccd3; color: #1f2126; border-color: transparent; }
    li:nth-child(3) .rank { background: #c98a5b; color: #2a1407; border-color: transparent; }
    .wine { flex: 1; min-width: 0; display: grid; gap: 0.15rem; }
    .wine strong { font-weight: 600; overflow-wrap: anywhere; }
    .wine small { color: #c9b3bb; font-size: 0.85rem; }
    .score { color: #e8b04b; font-variant-numeric: tabular-nums; font-weight: 600; }
    p { line-height: 1.45; color: #c9b3bb; }
    a { color: #f4d58d; }
    .actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 1.5rem; }
    .btn { display: inline-block; background: #c41e3a; color: #fff; text-decoration: none; padding: 0.7rem 1rem; border-radius: 999px; }
    .btn.ghost { background: transparent; color: #f7eef1; border: 1px solid #4a2834; }
    .btn[hidden] { display: none; }
    .soon { margin: 0; padding: 0.6rem 1rem; border: 1px dashed #4a2834; border-radius: 999px; font-family: Inter, system-ui, sans-serif; font-size: 0.95rem; color: #c9b3bb; }
    .soon[hidden] { display: none; }
  </style>
</head>
<body data-ref="${ref}" data-site="${escapeHtml(site)}" data-app-store="${escapeHtml(SHARE_APP_STORE_URL)}" data-play-store="${escapeHtml(SHARE_PLAY_STORE_URL)}">
  <main>
    <h1>${title}</h1>
    <ol>
      ${rows}
    </ol>
    <p>Rank the bottles you try, and keep your own top 10.</p>
    <div class="actions">
      <a class="btn" id="open-app-store" hidden href="">Download on the App Store</a>
      <a class="btn" id="open-play-store" hidden href="">Get it on Google Play</a>
      <p class="soon" id="store-soon">Coming soon to iPhone and Android.</p>
      <a class="btn ghost" id="open-app" href="com.northline.decanti://invite">Open in the app</a>
      <a class="btn ghost" id="open-web" href="${escapeHtml(site)}">About Decanti</a>
    </div>
  </main>
  <script>
${sharePageRoutingScript()}
  </script>
</body>
</html>`
}
