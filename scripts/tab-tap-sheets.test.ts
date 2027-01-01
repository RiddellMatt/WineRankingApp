import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

// On iOS the tab bar stays tappable over every sheet (DESIGN.md, Navigation;
// #657). So every sheet says what a tab tap does to it, through `useTabTap`.
//
// Failing here? You added a sheet or overlay. Call `useTabTap` in it (does it
// hold typed text? can it be busy?), then set its number below. The iOS bar
// can't reach it, or a tap should leave it alone? Add it to EXEMPT and say why.

/** Files that draw sheets wired to `useTabTap`, and how many each draws. */
const WIRED: Record<string, number> = {
  'components/AiScanConsentSheet.tsx': 1,
  'components/AuthScreen.tsx': 1,
  'components/BadgeTiersModal.tsx': 1,
  'components/CellarFilterBar.tsx': 1,
  'components/DuplicateWineDialog.tsx': 1,
  'components/FeedbackHost.tsx': 1,
  'components/ImportHistorySheet.tsx': 1,
  'components/InsightsLeadersModal.tsx': 1,
  'components/NotificationsBell.tsx': 1,
  'components/PickLovedWines.tsx': 1,
  'components/ProPaywallSheet.tsx': 1,
  'components/RankReveal.tsx': 1,
  'components/RankingPreferenceModal.tsx': 1,
  'components/ReportSheet.tsx': 1,
  'components/ShareWineCardSheet.tsx': 1,
  'components/ShopAgeGate.tsx': 1,
  'components/StampWinesModal.tsx': 1,
  'components/StatsWinesModal.tsx': 1,
  // The questions and the result: one component, one hook.
  'components/TasteQuiz.tsx': 2,
  'components/UploadLocalWinesSheet.tsx': 1,
  'components/WineCard.tsx': 1,
  'components/WineForm.tsx': 1,
  'components/WinePhotoStrip.tsx': 1,
  'components/YearInWine.tsx': 1,
}

/** Sheets a tab tap leaves alone, and why. */
const EXEMPT: Record<string, { sheets: number; why: string }> = {
  'components/UserGuide.tsx': { sheets: 1, why: 'the first-run guide moves between tabs itself, so App.tsx ignores taps while it is open' },
  'components/UpdateGate.tsx': { sheets: 1, why: 'the tab bar is hidden while "Time to update" shows' },
  'screenshot/OcrCheckScreen.tsx': { sheets: 1, why: 'screenshot builds only, never in a release' },
  'lib/useSheetDismiss.ts': { sheets: 1, why: 'defines the drag-to-close hook; it draws nothing' },
}

/** Signs that a file draws a sheet. A `[role="dialog"]` or `.modal-backdrop` in a selector only looks for one. */
const SIGNS = [
  /(?<!\[)\brole=(?:["'](?:alert)?dialog["']|\{[^}]*["'](?:alert)?dialog["'][^}]*\})/g,
  /(?<!\[)\baria-modal\b/g,
  /(?<![.\w-])modal-backdrop(?![\w-])/g,
  /\buseSheetDismiss\s*[<(]/g,
  /\buseDialogExit\s*[<(]/g,
]

const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
const sheetsIn = (source: string) => Math.max(...SIGNS.map((sign) => [...source.matchAll(sign)].length))

const src = new URL('../src/', import.meta.url).pathname
const files = new Map(
  (readdirSync(src, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => [file, code(readFileSync(join(src, file), 'utf8'))]),
)

test('every sheet says what a tab tap does to it, or is exempt with a reason (#657)', () => {
  const problems: string[] = []
  for (const [file, source] of files) {
    const sheets = sheetsIn(source)
    const listed = WIRED[file] ?? EXEMPT[file]?.sheets ?? 0
    if (sheets !== listed) problems.push(`${file} draws ${sheets} sheet(s) but ${listed} are listed here`)
    if (sheets > 0 && !EXEMPT[file] && !/\buseTabTap\(/.test(source)) problems.push(`${file} draws a sheet but never calls useTabTap`)
  }
  for (const file of [...Object.keys(WIRED), ...Object.keys(EXEMPT)]) if (!files.has(file)) problems.push(`${file} is listed but gone`)
  assert.deepEqual(problems, [], 'see the note at the top of scripts/tab-tap-sheets.test.ts')
})

test('the check sees each way of drawing a sheet, and not a selector (#657)', () => {
  for (const drawn of [
    '<div role="dialog">',
    '<div role="alertdialog">',
    "<div role={save ? 'dialog' : undefined}>",
    '<div aria-modal="true">',
    '<div className="modal-backdrop">',
    '<div className={`modal-backdrop x${closing}`}>',
    'const sheet = useSheetDismiss<HTMLFormElement>({ onClose })',
  ]) assert.equal(sheetsIn(drawn), 1, drawn)
  assert.equal(sheetsIn('<div role="dialog" /> <div role="dialog" />'), 2)
  for (const other of [`document.querySelector('[aria-modal="true"], .modal-backdrop, [role="dialog"]')`, "import { useSheetDismiss } from '../lib/useSheetDismiss'"]) {
    assert.equal(sheetsIn(other), 0, other)
  }
})

test('the iOS bar and the dock both go through the shared handling, and sheets that load late hold their place (#657)', () => {
  const app = files.get('App.tsx')!
  assert.match(app, /setNativeTabBarSelectHandler\(\(id\) => \{\s*if \(guideOpenRef\.current\) return\s*tapTabRef\.current\(id\)/)
  const dock = app.slice(app.indexOf('<nav className="tabs tabs-dock"'), app.indexOf('</nav>'))
  assert.equal(dock.match(/onClick=\{\(\) => tapTab\('/g)?.length, 5)
  assert.doesNotMatch(dock, /selectTab\(/)
  for (const sheet of ['formOpen', 'lovedWinesOpen']) {
    assert.match(app, new RegExp(`\\{${sheet} && \\(\\s*<Suspense fallback=\\{<SheetLoading onTabTap=`), sheet)
  }
})
