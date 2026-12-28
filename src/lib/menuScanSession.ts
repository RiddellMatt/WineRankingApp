import type { MenuScanMode } from './menuScanApi'
import type { MenuResults, ScoreBasis } from './menuResults'
import type { ScanFailure } from './scanFailure'
import type { WineDraft } from '../types'

/**
 * The menu or shelf scan of the person using the app: its results or failure,
 * what they did on the cards, and a scan still running. It is held here, not in
 * `MenuScan`, because that screen goes away with its tab (#695). In memory only:
 * it ends with a new scan, another account or the app closing.
 */

/** `linking`: a purchase the server missed is being linked, before the photo is sent. `link`: try that first when this photo is tried again (#603). `retry`: the photo, for the card's buttons that use it again. `proRequired`: a basic scan used because the server wanted Pro, not for lack of a connection. On results, `remaining` is the AI scans left when it was made, and `pro` the plan they were left on. */
export type MenuScanState =
  | { phase: 'idle' }
  | { phase: 'scanning'; pct: number; mode: 'ai' | 'basic'; linking?: boolean }
  | ({ phase: 'results'; remaining?: number; source: MenuScanMode; basicFallback?: boolean; proRequired?: boolean; pro?: boolean } & MenuResults)
  | { phase: 'failed'; failure: ScanFailure; mode: MenuScanMode; retry?: File; link?: boolean; viaAi: boolean }

/** What the screen draws. A new object on every change. */
export interface MenuScanView {
  state: MenuScanState
  /** Result cards whose taste sliders are open. */
  openTaste: ReadonlySet<string>
  /** The wine each card was saved to try or added as. It counts only while that wine is still there. */
  savedAs: ReadonlyMap<string, string>
  addedAs: ReadonlyMap<string, string>
  /** The kind of scan last started. */
  source: MenuScanMode
  /** The photo behind the scanning screen. */
  previewUrl: string | null
}

type Next<T> = T | ((previous: T) => T)

export function createMenuScanSession(account: string | null) {
  let view: MenuScanView = {
    state: { phase: 'idle' },
    openTaste: new Set(),
    savedAs: new Map(),
    addedAs: new Map(),
    source: 'menu',
    previewUrl: null,
  }
  let ended = false
  let screens = 0
  /** The wine form opened from a card, by the draft it was given. */
  let adding: { draft: WineDraft; key: string } | null = null
  const listeners = new Set<() => void>()

  function change(next: Partial<MenuScanView>) {
    // A scan that outlives its account has nowhere to put its answer.
    if (ended) return
    view = { ...view, ...next }
    for (const listener of listeners) listener()
  }

  const session = {
    account,
    /** The AI request in flight, so Cancel can stop it, and what to go back to. */
    abort: null as AbortController | null,
    beforeScan: { phase: 'idle' } as MenuScanState,
    /** What the page has been scrolled to: once only, so coming back leaves the page where it was. */
    broughtTo: null as unknown,
    /** The cellar and plan as they are now, on whichever tab. A scan is scored and refused by them when it ends. */
    basisRef: { current: { wines: [], rankingPreference: 'balanced', tastePrior: null, cellar: 'none' } as ScoreBasis },
    proRef: { current: false },

    view: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    setState(state: MenuScanState) {
      if (state.phase === 'scanning') session.broughtTo = null
      change({ state })
    },
    setOpenTaste(next: Next<ReadonlySet<string>>) {
      change({ openTaste: typeof next === 'function' ? next(view.openTaste) : next })
    },
    setSource: (source: MenuScanMode) => change({ source }),
    setPreviewUrl: (previewUrl: string | null) => change({ previewUrl }),

    noteSaved: (key: string, wineId: string) => change({ savedAs: new Map(view.savedAs).set(key, wineId) }),
    /** "Add to cellar" was tapped: the form is about to open with this draft. */
    startAdding(key: string, draft: WineDraft) {
      adding = { key, draft }
    },
    /** A form was saved. It marks the card only if it was opened from one, with this same draft. */
    noteAdded(draft: WineDraft | null, wineId: string) {
      if (!adding || adding.draft !== draft) return
      change({ addedAs: new Map(view.addedAs).set(adding.key, wineId) })
      adding = null
    },

    /** The Add tab is showing. Call what it returns when it goes. */
    showScreen() {
      screens++
      return () => void screens--
    },
    onScreen: () => screens > 0,

    /** Stops a running scan and lets go of the results and the photo. Nothing can change it after this. */
    end() {
      change({ state: { phase: 'idle' }, openTaste: new Set(), savedAs: new Map(), addedAs: new Map(), previewUrl: null })
      ended = true
      session.beforeScan = { phase: 'idle' }
      session.broughtTo = null
      adding = null
      session.abort?.abort()
      session.abort = null
    },
  }
  return session
}

export type MenuScanSession = ReturnType<typeof createMenuScanSession>

let current: MenuScanSession | null = null

/** This account's scan (null: nobody signed in). Asking for another account ends the one there was, for good. */
export function menuScanSession(account: string | null): MenuScanSession {
  if (current?.account !== account) {
    current?.end()
    current = createMenuScanSession(account)
  }
  return current!
}

/** From the app shell after every render, on any tab: a sign-out clears the scan, and one still running sees the current cellar and plan. */
export function keepMenuScan(account: string | null, basis: ScoreBasis, pro: boolean): void {
  const session = menuScanSession(account)
  session.basisRef.current = basis
  session.proRef.current = pro
}
