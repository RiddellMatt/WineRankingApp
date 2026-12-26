/**
 * The wines printed on scripts/fixtures/sample-menu.jpg, as the scan results
 * should name them. All invented. The `menu-scan` flow picks that picture from
 * the simulator's photo library, so it is in no build. After a change here, run
 * `node scripts/generate-sample-menu.mjs`.
 */
export const SCANNED_MENU = [
  '2019 Moth and Lantern Merlot',
  '2021 Nine Button Chardonnay',
  '2020 Paper Otter Syrah',
  '2022 Crooked Teacup Riesling',
  '2018 Velvet Anvil Malbec',
]

/** What is wrong with the wines a scan named, or nothing. Each has to be there, whole, and no other. */
export function scanProblems(named: string[]): string[] {
  return [
    ...SCANNED_MENU.filter((wine) => !named.includes(wine)).map((wine) => `"${wine}" is not in the results`),
    ...named.filter((wine) => !SCANNED_MENU.includes(wine)).map((wine) => `"${wine}" is not on the menu`),
    named.length > new Set(named).size && 'a wine is listed twice',
  ].filter((problem) => problem !== false)
}
