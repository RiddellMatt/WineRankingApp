import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT, LABEL_SCAN_CONFIG, MENU_SCAN_CONFIG } from '../config'
import type { PaywallSource } from './analytics'

export interface PaywallCopy {
  title: string
  lead: string
  /** Benefits, most relevant to the moment first. */
  benefits: string[]
}

const BENEFITS = {
  cellar: 'Unlimited wines in your cellar',
  wishlist: 'Unlimited want-to-try list',
  menu: `${MENU_SCAN_CONFIG.monthlyLimit} AI menu and shelf scans a month`,
  label: `${LABEL_SCAN_CONFIG.monthlyLimit} AI label scans a month`,
  insights: 'Stats on your taste and best-value bottles',
  export: 'Full backups you can restore',
  tags: 'Your own tasting tags',
  ads: 'No ads',
} as const

function ordered(first: (keyof typeof BENEFITS)[]): string[] {
  const rest = (Object.keys(BENEFITS) as (keyof typeof BENEFITS)[]).filter(
    (key) => !first.includes(key) && key !== 'tags',
  )
  return [...first, ...rest].slice(0, 4).map((key) => BENEFITS[key])
}

/** Headline and benefits for the moment that opened Pro. */
export function paywallCopy(source: PaywallSource, context: { winesUsed?: number } = {}): PaywallCopy {
  switch (source) {
    case 'cellar_counter': {
      const left = FREE_WINE_LIMIT - (context.winesUsed ?? 0)
      if (context.winesUsed !== undefined && left > 0) {
        return {
          title: `${left} free wine${left === 1 ? '' : 's'} left`,
          lead: `Free accounts keep ${FREE_WINE_LIMIT} wines. Pro keeps every bottle you taste.`,
          benefits: ordered(['cellar', 'insights', 'menu']),
        }
      }
      return paywallCopy('cellar_full')
    }
    case 'cellar_full':
    case 'cellar_limit_banner':
      return {
        title: 'Your cellar is full',
        lead: `Free accounts keep ${FREE_WINE_LIMIT} wines. Keep every bottle you taste with Pro.`,
        benefits: ordered(['cellar', 'insights', 'menu']),
      }
    case 'wishlist_full':
    case 'wishlist_limit_banner':
    case 'wishlist_from_menu':
      return {
        title: 'Save every bottle you want to try',
        lead:
          source === 'wishlist_from_menu'
            ? 'Keep this pick for later, along with anything else from the menu.'
            : `Free accounts keep ${FREE_WISHLIST_LIMIT} bottles on the list.`,
        benefits: ordered(['wishlist', 'menu', 'cellar']),
      }
    case 'menu_scan':
      return {
        title: 'Order the right bottle, every time',
        lead: 'Snap any wine list and see which bottles fit your taste, and why.',
        benefits: ordered(['menu', 'wishlist', 'cellar']),
      }
    case 'shelf_scan':
      return {
        title: 'Pick the right bottle in the shop',
        lead: 'Snap the shelf and see which bottles suit your taste, best first.',
        benefits: ordered(['menu', 'label', 'cellar']),
      }
    case 'label_scan':
      return {
        title: 'Log a bottle in seconds',
        lead: 'Snap the label and Decanti fills in the details.',
        benefits: ordered(['label', 'cellar', 'menu']),
      }
    case 'insights':
      return {
        title: 'See your taste in numbers',
        lead: 'Find your sweet-spot price, your best-value bottles, and the regions you love most.',
        benefits: ordered(['insights', 'cellar', 'menu']),
      }
    case 'export':
    case 'import':
      return {
        title: 'Keep a full copy of your cellar',
        lead: 'Back up every wine with its photos, notes and pours, and restore it on any phone.',
        benefits: ordered(['export', 'cellar', 'insights']),
      }
    case 'history_import':
      return {
        title: 'Bring your whole history',
        lead: 'Import every wine you have rated in Vivino or CellarTracker, and rank them all.',
        benefits: ordered(['cellar', 'insights', 'menu']),
      }
    case 'predicted_score':
      return {
        title: 'Know before you pour',
        lead: 'See how much you would probably like a bottle, based on every wine you have rated.',
        benefits: ['Predicted scores from your own ratings', ...ordered(['menu', 'cellar', 'insights']).slice(0, 3)],
      }
    case 'tasting_tags':
      return {
        title: 'Describe wines your way',
        lead: 'Add your own tasting tags to any bottle.',
        benefits: ['Your own tasting tags', ...ordered(['cellar', 'menu', 'insights']).slice(0, 3)],
      }
    default:
      return {
        title: 'Get more from every bottle',
        lead: 'Decanti Pro remembers everything you taste and helps you choose the next one.',
        benefits: ordered(['cellar', 'menu', 'insights']),
      }
  }
}
