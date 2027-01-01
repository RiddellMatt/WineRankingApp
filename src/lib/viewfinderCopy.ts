import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../config'
import type { MenuScanMode } from './menuScanApi'

/** What the Add tab's frame is set to. */
export type FinderMode = 'label' | MenuScanMode

/** What the frame's words depend on. They must agree with what its button does. */
export interface FinderFacts {
  mode: FinderMode
  /** "Want to try" is chosen, so the wine goes there and not in the cellar. */
  wish: boolean
  /** Wines tried. */
  tried: number
  /** The cellar has loaded, so none means none. */
  cellarKnown: boolean
  /** At least one wine has a score to rank by. */
  rated: boolean
  /** The taste quiz was taken. */
  quiz: boolean
  cellarFull: boolean
  wishlistFull: boolean
  /** Reading a shelf needs an AI scan: signed in, and one left. */
  shelfReady: boolean
  /** The free plan is known to have no AI scan left, so a shelf goes to Pro (#1070). */
  shelfNeedsPro: boolean
  /** With no signal the words are kept short: the offline message needs the room. */
  online: boolean
}

/** Why Shelf is locked. In the frame, or under its buttons while the frame has no words. */
export const SHELF_NEEDS_PRO_LINE = 'No free AI scans left. Pro includes shelf scans.'

/** The free plan has no room for this wine, or no AI scan for this shelf: the button goes to Pro and not to the camera. */
export function finderLocked({ mode, wish, cellarFull, wishlistFull, shelfNeedsPro }: Pick<FinderFacts, 'mode' | 'wish' | 'cellarFull' | 'wishlistFull' | 'shelfNeedsPro'>): boolean {
  if (mode === 'shelf') return shelfNeedsPro
  return mode === 'label' && (wish ? wishlistFull : cellarFull)
}

/** What still works with a full list, as a sentence. */
function stillWorks(things: string[]): string {
  const last = things[things.length - 1]
  const list = things.length > 1 ? `${things.slice(0, -1).join(', ')} and ${last}` : last
  return `${list[0].toUpperCase()}${list.slice(1)} still work.`
}

export function finderCopy(facts: FinderFacts): { title: string; detail: string } {
  const { mode, wish, tried, cellarKnown, rated, quiz, cellarFull, wishlistFull, shelfReady, shelfNeedsPro, online } = facts
  const scans = shelfReady ? ['menus', 'shelves'] : ['menus']
  if (mode === 'label') {
    if (wish && wishlistFull) {
      return {
        title: 'Want to try is full',
        detail: [`You've used all ${FREE_WISHLIST_LIMIT} free spots. Tap the button to go Pro.`, online && stillWorks(scans)].filter(Boolean).join(' '),
      }
    }
    if (wish) return { title: 'Scan it to try later', detail: 'It goes on your want-to-try list, not in your cellar.' }
    if (cellarFull) {
      const used = tried === FREE_WINE_LIMIT ? `${tried} of ${FREE_WINE_LIMIT} wines.` : `The free plan holds ${FREE_WINE_LIMIT} wines.`
      return {
        title: 'Your free cellar is full',
        detail: [`${used} Tap the button to go Pro.`, online && stillWorks(wishlistFull ? scans : [...scans, 'want to try'])].filter(Boolean).join(' '),
      }
    }
    if (tried === 0 && cellarKnown) return { title: 'Your first bottle starts here', detail: 'Point at its label. Decanti fills in the rest.' }
    return { title: 'Point at a label', detail: 'Decanti fills it in. You give it a score.' }
  }
  const title = mode === 'menu' ? 'Which one should you order?' : 'Which one should you buy?'
  if (mode === 'shelf' && shelfNeedsPro) return { title, detail: SHELF_NEEDS_PRO_LINE }
  if (mode === 'shelf' && !shelfReady) return { title, detail: 'Reading a shelf takes an AI scan.' }
  if (!rated && !quiz && cellarKnown) return { title, detail: 'Rate a few wines first for picks tailored to you.' }
  const by = rated || !quiz ? 'your scores' : 'your quiz answers'
  return { title, detail: mode === 'menu' ? `Decanti ranks the list by ${by}.` : `Decanti ranks the bottles by ${by}.` }
}
