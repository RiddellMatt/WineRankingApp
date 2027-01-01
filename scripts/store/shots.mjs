/**
 * What the store set is made of (#514): the sizes, the five screens in order,
 * their captions, how to reach each one in the app, and what must show on it.
 * No Playwright here, so `npm test` can read it. Guide: docs/store/SCREENSHOTS.md.
 */
import { DETAIL_WINE } from './fixture.mjs'

/**
 * `size` is the app's viewport in CSS px; `size` times `pixelRatio` is the file's.
 * iPhones: no tab bar is drawn, and `width` x 83 CSS px at the bottom is where it would be.
 * Play: 432 px wide (a large Android phone) and not 360, where two scan results
 * or four wines don't fit above the dock.
 */
export const SETS = [
  { id: 'ios-6.9', size: '440x956', pixelRatio: 3, width: 1320, height: 2868, tabBar: 'ios-empty' },
  { id: 'ios-6.3', size: '402x874', pixelRatio: 3, width: 1206, height: 2622, tabBar: 'ios-empty' },
  { id: 'play', size: '432x768', pixelRatio: 2.5, width: 1080, height: 1920, tabBar: null },
]
export const THEMES = ['red', 'white']

/** Presses a control without a pointer, so no hover or focus colour ends up in the picture. */
const press = (locator) => locator.evaluate((element) => element.click())
/** The app's own tabs. On iPhone they are in the page but hidden, as in the real app. */
const goTo = (page, tab) => press(page.locator('.tabs-dock button').filter({ hasText: tab }))
const PHOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

/**
 * In store order. `open` starts on any tab. `claim` lists what carries the
 * caption: each selector's first `count` matches must be wholly in the picture,
 * with no text cut short. `scroll` is how far (CSS px) to scroll, per set, after
 * opening, so that no line or chip is cut at an edge; change the fixture or the
 * app's layout and these need finding again. `alt` is Play's description of the
 * finished image (140 characters or less). `pro` lists the app's own Pro markers that must stay
 * visible (App Review guideline 2.3.2): a direction may not crop them away.
 * A shot with `account: 'pro'` has no such markers, so its `note` says under the
 * caption what needs Pro.
 * The caption text is fixed; changing it needs Matt.
 */
export const SHOTS = [
  {
    id: '01-menu-scan',
    account: 'pro',
    note: 'Likely scores and “Save to try” need Decanti Pro.',
    // Back to the top: the list is too short there to bring its heading under the header.
    scroll: { 'ios-6.3': -200 },
    caption: 'Scan a wine list. See what matches your taste.',
    alt: 'Wine list scan: bottles with match percentages, reasons and your likely score. Likely scores and “Save to try” need Decanti Pro.',
    async open(page) {
      await goTo(page, 'Add')
      await page.locator('.finder-modes').getByText('Menu', { exact: true }).click()
      await page.locator('.menu-scan input[type=file]').first().setInputFiles({ name: 'list.png', mimeType: 'image/png', buffer: PHOTO })
      await page.locator('.menu-result').first().waitFor()
    },
    // The top pick says what you'd think of it; the other wines keep that for a tap (#1017).
    // The match is two parts, the number and its word; a third says both to a screen reader, and no picture shows it.
    claim: [...['.best-pick', '.menu-line', '.predicted-score', '.menu-reason'].map((part) => [1, part, 1]), ...['.menu-line', '.menu-reason'].map((part) => [2, part, 1]), ...[1, 2].map((n) => [n, '.menu-score > :not(.visually-hidden)', 2])]
      .map(([n, part, count]) => ({ selector: `.menu-result:nth-child(${n}) ${part}`, count })),
    pro: [],
  },
  {
    id: '02-cellar',
    // The app's own row of filters, which slides sideways under a thumb.
    sideways: '.cellar-chip-row',
    scroll: { 'ios-6.9': 192, 'ios-6.3': 206, play: 206 },
    caption: 'Rate your wines and see them ranked.',
    alt: 'The cellar: your wines numbered in order of their rating out of 10, the first three numbers in gold, silver and bronze.',
    open: (page) => goTo(page, 'Cellar'),
    claim: ['.wine-card .rank-badge', '.wine-card .wine-name', '.wine-card .wine-rating-overall .score-readout-num'].map((selector) => ({ selector, count: 4 })),
    pro: [],
  },
  {
    id: '03-friends',
    caption: 'See the bottles your friends share.',
    alt: "A feed of wines three friends tried, each with the producer, the friend's score out of 10 and buttons to react or save it.",
    async open(page) {
      await goTo(page, 'Social')
      await page.locator('.activity-item:not(.post-skeleton)').first().waitFor()
    },
    // The committed picture, and its `alt`, still show the feed as it was before #1018.
    claim: ['.activity-item', '.post-title', '.post-score'].map((selector) => ({ selector, count: 2 })),
    pro: [],
  },
  {
    id: '04-wine',
    caption: 'Keep the price, place and tasting notes.',
    alt: 'The details of a Barolo: its score, the price of the bottle, the restaurant, a tasting note, and its taste from light to bold.',
    async open(page) {
      await goTo(page, 'Cellar')
      await press(page.getByRole('button', { name: `${DETAIL_WINE}, show details`, exact: true }))
      await page.locator('.wine-detail-sheet').waitFor()
    },
    claim: ['.wine-detail-name', '.wine-price', '.wine-purchased', '.wine-notes'].map((part) => ({ selector: `.wine-detail-sheet ${part}`, count: 1 })),
    async leave(page) {
      await press(page.locator('.wine-detail-sheet').getByRole('button', { name: 'Close' }))
      await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
    },
    pro: [],
  },
  {
    id: '05-passport',
    scroll: { 'ios-6.3': 14 },
    caption: 'Your wine passport, stamped as you taste.',
    alt: 'Your stamps: Burgundy, Piedmont and Tuscany marked complete, above nine countries, each with its number of wines.',
    async open(page) {
      await press(page.locator('.header-profile'))
      await press(page.getByRole('button', { name: 'Passport', exact: true }))
      await page.locator('#monthly-challenge-title').waitFor()
      await page.locator('.passport-stamps-card').evaluate((card) => card.scrollIntoView({ block: 'start' }))
    },
    // The committed picture, and its `alt`, still show the Passport as it was before #1013.
    claim: [{ selector: '#passport-stamps-title', count: 1 }, { selector: '.passport-stamp-label', count: 6 }, { selector: '.passport-stamp-count', count: 6 }],
    pro: [],
  },
]

/** Anything unfinished, failed or in the way. None may be visible in a shot. */
export const UNWANTED = [
  '.skeleton', '.view-loading', '.toast', '.xp-toast-stack', '.badge-toast-stack', '.offline-banner', '.load-error', '.scan-failed-card',
  '.form-error', '.empty', '.activity-empty', '.passport-empty', '.passport-empty-state', '.feed-invite', '.limit-banner', '.taste-quiz-prompt',
  '.guest-save-cellar', '.year-recap', '.pro-paywall', '.ad-banner-probe', '.scan-pour-overlay', '.app-launch-overlay',
  '.referral-notice', '#harness-tab-bar', '[aria-busy="true"]',
]
/** Other apps, the sign-in providers and a ranking claim (the passport's "You have the most wines"). The app's own prices are added from src/config.ts. */
export const FORBIDDEN = ['you have the most', 'you have had wine in the most', 'you share the lead', 'vivino', 'cellartracker', 'delectable', 'wine-searcher', 'untappd', 'apple', 'google', 'facebook', 'instagram']
