import { createElement, type Dispatch, type SetStateAction } from 'react'
import { createRoot } from 'react-dom/client'
import { STORAGE_PREFIX } from '../brand'
import { BadgeTiersModal } from '../components/BadgeTiersModal'
import type { PaywallSource } from '../lib/analytics'
import { compositeScore, rankingPromptSnoozeKey } from '../lib/ranking'
import { rankPlacement, type RankPlacement } from '../lib/rankReveal'
import { SCREENSHOT_MENU_EVENT, type ScreenshotScreen } from '../lib/screenshotMode'
import type { ShareWineCardInput } from '../lib/shareWineCard'
import { menuMatchToWishlist } from '../lib/wishlist'
import { matchParsedMenuWines, type ParsedMenuWine } from '../menuMatch'
import { loadWines } from '../storage'
import type { Wine, WineDraft } from '../types'

import { launchNumber } from './startCellar'

export { watchEvidence } from './evidenceWatch'

/**
 * Screenshot builds only (loaded behind VITE_SCREENSHOT_MODE in App.tsx, so
 * normal builds leave it out). Opens the app's own screens with sample data,
 * for the simulator run: mobile/CODEMAGIC_SETUP.md, section 7.
 */

/** Nothing on this one says what it is, so the save form has to ask (#537). */
const NO_TYPE: ParsedMenuWine = { vintage: '2021', name: 'Quarry Lane Number Seven', price: null }

/** Glass and bottle prices, and wide ones (#405). The grapes give each card its "Typical ..." line (#327). */
const SAMPLE_MENU: ParsedMenuWine[] = [
  { vintage: '2018', name: 'Harrow Gate Cabernet Sauvignon', price: '$185', type: 'Red', description: 'Blackcurrant, cedar and firm tannins' },
  { vintage: '2020', name: 'Orchard Bend Syrah', price: '$18 / $72', type: 'Red' },
  { vintage: '2019', name: 'Cellar Hill Merlot', price: '$64', type: 'Red' },
  { vintage: '2022', name: 'Juniper Flat Sauvignon Blanc', price: '$48', type: 'White' },
  NO_TYPE,
]

const SCREENS = {
  menu: '.menu-results-title',
  'menu-save': '.wine-form-modal .modal-header-titles',
  pro: '#pro-paywall-title',
  share: '#share-sheet-title',
  'after-save': '#rank-reveal-title',
  rank: '#rank-reveal-title',
  wine: '.wine-detail-name',
  ranking: '#ranking-onboarding-title',
  shop: '#shop-age-title',
  'badge-tiers': '#badge-tiers-title',
  quiz: '.taste-quiz-grape-name',
  'first-run': '#cellar-example-title',
  welcome: '.auth-welcome .auth-guest',
  'welcome-offline': '.auth-welcome .auth-guest',
} as const
type SampleScreen = keyof typeof SCREENS

export function isSampleScreen(screen: ScreenshotScreen): screen is SampleScreen {
  return screen in SCREENS
}

/** The parts of App.tsx these screens open through. */
interface AppControls {
  setView: (view: 'cellar' | 'scan') => void
  setPlan: (plan: { accountId: string | null; pro: boolean }) => void
  setPaywallSource: (source: PaywallSource | null) => void
  setTopShare: (input: ShareWineCardInput | null) => void
  setRankReveal: Dispatch<SetStateAction<{ wine: Wine; placement: RankPlacement } | null>>
  setRankingSetupOpen: (open: boolean) => void
  setTasteQuiz: (quiz: { retake: boolean }) => void
  openMenuWishlistDraft: (wine: WineDraft) => void
}

/** In the window and on top of everything else, the launch overlay included. */
function isShowing(selector: string): boolean {
  const el = document.querySelector(selector)
  if (!el) return false
  const { left, top, width, height } = el.getBoundingClientRect()
  if (width === 0 || height === 0) return false
  const hit = document.elementFromPoint(left + width / 2, top + height / 2)
  return hit !== null && el.contains(hit)
}

async function until(done: () => boolean, seconds: number): Promise<boolean> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
    if (done()) return true
    await new Promise((resolve) => window.setTimeout(resolve, 100))
  }
  return false
}

/** Opens the screen; true once it is really showing, false if it never was. */
export async function openSampleScreen(screen: SampleScreen, app: AppControls): Promise<boolean> {
  // The app as it opened by itself. Its empty cellar has no wine to sample below.
  // Opened again by a flow, it goes straight to the account's cellar.
  if (screen === 'first-run' || screen === 'welcome' || screen === 'welcome-offline') return until(() => isShowing(SCREENS[screen]) || (launchNumber() > 1 && isShowing('.cellar-segment-btn')), 30)
  const cellar = loadWines()
  const top = cellar.reduce((best, wine) => (compositeScore(wine, 'balanced') > compositeScore(best, 'balanced') ? wine : best))
  const reveal = (wine: Wine) =>
    app.setRankReveal({ wine, placement: rankPlacement(cellar.filter((item) => item.id !== wine.id), wine, 'balanced') })

  switch (screen) {
    case 'menu':
      // Saving from a menu is a Pro feature, and this build has no account to be Pro with.
      app.setPlan({ accountId: null, pro: true })
      app.setView('scan')
      // Sent until the results show: the scan screen is on the page a moment before it listens.
      await until(() => {
        if (document.querySelector(SCREENS.menu)) return true
        window.dispatchEvent(new CustomEvent(SCREENSHOT_MENU_EVENT, { detail: SAMPLE_MENU }))
        return false
      }, 10)
      break
    case 'menu-save':
      // Nobody gets here while the app is still starting: the native tab bar is up first.
      await new Promise((done) => setTimeout(done, 3000))
      app.setView('scan')
      app.openMenuWishlistDraft(menuMatchToWishlist(matchParsedMenuWines([NO_TYPE], cellar)[0]))
      break
    case 'pro':
      app.setPaywallSource('menu_scan')
      break
    case 'share':
      app.setTopShare({ wine: top, score: compositeScore(top, 'balanced') })
      break
    case 'after-save':
      reveal({ ...top, ratingEnjoyment: 0, ratingValue: null, rating: 0 })
      break
    case 'rank':
      reveal(top)
      break
    case 'wine':
    case 'shop':
      await until(() => document.querySelector(`#wine-card-${top.id} .wine-main`) !== null, 10)
      document.querySelector<HTMLElement>(`#wine-card-${top.id} .wine-main`)?.click()
      if (screen === 'wine') break
      await until(() => document.querySelector('.wine-detail-tools') !== null, 10)
      document.querySelector<HTMLElement>('.wine-detail-tools [aria-label^="Find "]')?.click()
      break
    case 'badge-tiers': {
      // The profile it opens from needs an account, so it gets the same place on the page by itself.
      const host = document.createElement('div')
      document.querySelector('.content')?.append(host)
      const root = createRoot(host)
      root.render(createElement(BadgeTiersModal, { onClose: () => root.unmount() }))
      break
    }
    case 'quiz':
      // Answers its way to the grape question, the longest one.
      app.setTasteQuiz({ retake: true })
      await until(() => {
        if (document.querySelector(SCREENS.quiz)) return true
        const next = document.querySelector<HTMLButtonElement>('.taste-quiz-footer .btn.primary')
        if (next && !next.disabled) next.click()
        else if (!document.querySelector('.taste-quiz-option.active')) document.querySelector<HTMLElement>('.taste-quiz-option')?.click()
        return false
      }, 20)
      break
    case 'ranking':
      // main.tsx answered the question at launch; here it has to be open.
      for (const key of [`${STORAGE_PREFIX}.ranking-preference`, `${STORAGE_PREFIX}.ranking-preference-setup-done`, rankingPromptSnoozeKey(null)]) {
        localStorage.removeItem(key)
      }
      app.setRankingSetupOpen(true)
      break
  }
  // The launch overlay covers the first seconds.
  return until(() => isShowing(SCREENS[screen]), 30)
}
