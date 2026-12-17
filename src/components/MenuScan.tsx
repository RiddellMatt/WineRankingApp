import { useEffect, useRef, useState } from 'react'
import { predictScore } from '../lib/predictScore'
import { PredictedScore } from './PredictedScore'
import { track } from '../lib/analytics'
import { findCellarDuplicate } from '../lib/winePours'
import {
  isWishlistDuplicate,
  menuMatchTaste,
  menuMatchToTriedDraft,
  menuMatchToWishlist,
} from '../lib/wishlist'
import { TasteDisplay } from './TasteProfile'
import { matchMenu, matchParsedMenuWines, mergeMenuMatches, type MenuMatch } from '../menuMatch'
import { ShopForWine } from './ShopForWine'
import { MenuScanError, scanMenuWithAi, type MenuScanMode } from '../lib/menuScanApi'
import { isRetryableScanError, scanErrorMessage } from '../lib/functionError'
import { LoadError } from './LoadError'
import { menuMatchShareInput } from '../lib/menuShare'
import { freeScanLine, setFreeScansLeft, useFreeScansLeft } from '../lib/freeScans'
import { menuScanDetailsLocked } from '../lib/menuPaywall'
import { MENU_SCAN_CONFIG } from '../config'
import type { RankingPreference, Wine } from '../types'
import type { TastePrior } from '../lib/tasteQuiz'
import { findFriendRatings, type FriendWine } from '../lib/friendRatings'
import { FriendRatingsLine } from './FriendRatingsLine'
import type { ShareWineCardInput } from '../lib/shareWineCard'
import { ScanPourOverlay } from './ScanPourOverlay'
import { ShareWineCardSheet } from './ShareWineCardSheet'
import { IconCamera, IconChevron, IconHeart, IconWineBottle, IconWineList } from './icons/UiIcons'

interface Props {
  wines: Wine[]
  wishlist: Wine[]
  rankingPreference: RankingPreference
  pro: boolean
  signedIn: boolean
  cloudConfigured: boolean
  /** Open the paywall; shelf scans say so. */
  onUpgrade: (source?: 'menu_scan' | 'shelf_scan') => void
  /** Scan one bottle's label, for a bottle the shelf photo missed. */
  onScanBottle?: () => void
  onSaveWishlist: (wine: Wine) => void | Promise<void>
  onAddToCellar?: (wine: Wine) => void
  isInCellar?: (wine: Pick<Wine, 'name' | 'winery' | 'vintage'>) => boolean
  tastePrior?: TastePrior | null
  /** Rated bottles from friends' cellars, for "your friends rated this". */
  friendWines?: readonly FriendWine[]
  /** A guest account: scan copy says what saving the account adds. */
  guest?: boolean
  /** A photo taken elsewhere (the cellar's wine-list button), scanned on arrival. */
  pendingFile?: File | null
  onPendingFileTaken?: () => void
  /** Opens the taste quiz, for picks before any wine is rated. */
  onTakeTasteQuiz?: () => void
}

type State =
  | { phase: 'idle' }
  | { phase: 'scanning'; pct: number; mode: 'ai' | 'basic' }
  | { phase: 'results'; matches: MenuMatch[]; remaining?: number; source: MenuScanMode }
  | { phase: 'failed'; message: string; retry?: { file: File; mode: MenuScanMode } }

function scoreClass(score: number): string {
  if (score >= 85) return 'great'
  if (score >= 70) return 'good'
  return ''
}

export function MenuScan({
  wines,
  wishlist,
  rankingPreference,
  pro,
  signedIn,
  cloudConfigured,
  onUpgrade,
  onScanBottle,
  onSaveWishlist,
  onAddToCellar,
  isInCellar,
  tastePrior = null,
  friendWines = [],
  guest = false,
  pendingFile = null,
  onPendingFileTaken,
  onTakeTasteQuiz,
}: Props) {
  const [state, setState] = useState<State>({ phase: 'idle' })
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set())
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const shelfInputRef = useRef<HTMLInputElement>(null)
  // The shelf being added to: more photos of it join the same results.
  const appendShelfRef = useRef(false)
  const [source, setSource] = useState<MenuScanMode>('menu')
  const [aiPreviewUrl, setAiPreviewUrl] = useState<string | null>(null)
  const freeRemaining = useFreeScansLeft('menu')
  const [shareInput, setShareInput] = useState<ShareWineCardInput | null>(null)
  const ratedCount = wines.length
  const aiAvailable = signedIn && cloudConfigured && (pro || freeRemaining > 0)
  // The AI request in flight, so Cancel can stop it, and what to go back to.
  const scanAbortRef = useRef<AbortController | null>(null)
  const beforeScanRef = useRef<State>({ phase: 'idle' })
  const resultsRef = useRef<HTMLDivElement>(null)

  // New results open at their header, not wherever the page was scrolled.
  const resultsKey = state.phase === 'results' ? state.matches.length : -1
  useEffect(() => {
    if (resultsKey < 0) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    resultsRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }, [resultsKey])

  function cancelScan() {
    scanAbortRef.current?.abort()
    scanAbortRef.current = null
    setState(beforeScanRef.current)
  }

  async function runBasicScan(file: File) {
    setState({ phase: 'scanning', pct: 0, mode: 'basic' })
    const { ocrImage } = await import('../scanner')
    const text = await ocrImage(file, (pct) => setState({ phase: 'scanning', pct, mode: 'basic' }))
    const matches = matchMenu(text, wines, rankingPreference, tastePrior)
    if (matches.length === 0) {
      setState({
        phase: 'failed',
        message:
          "Couldn't spot any wines on that photo. Try a closer, straighter shot of the wine list in good light.",
      })
    } else {
      setState({ phase: 'results', matches, source: 'menu' })
    }
  }

  async function runAiScan(file: File, mode: MenuScanMode, append: MenuMatch[] = []) {
    const preview = URL.createObjectURL(file)
    setAiPreviewUrl(preview)
    const controller = new AbortController()
    scanAbortRef.current = controller
    beforeScanRef.current = state.phase === 'results' ? state : { phase: 'idle' }
    setState({ phase: 'scanning', pct: 15, mode: 'ai' })
    try {
      const { wines: parsed, remaining } = await scanMenuWithAi(file, mode, controller.signal)
      if (controller.signal.aborted) return
      setState({ phase: 'scanning', pct: 85, mode: 'ai' })
      const found = matchParsedMenuWines(parsed, wines, rankingPreference, tastePrior)
      const matches = mergeMenuMatches(append, found)
      if (!pro) setFreeScansLeft('menu', remaining)
      if (mode === 'shelf') {
        track({
          name: 'shelf_scan_completed',
          props: {
            pro,
            wines_found: found.length,
            more_photos: append.length > 0,
            free_remaining: pro ? null : (remaining ?? null),
          },
        })
      } else {
        track({
          name: 'menu_scan_completed',
          props: { pro, wines_found: matches.length, free_remaining: pro ? null : (remaining ?? null) },
        })
      }
      if (matches.length === 0) {
        setState({
          phase: 'failed',
          message:
            mode === 'shelf'
              ? "Couldn't read any labels in that photo. Get a little closer so the labels fill more of the frame, in good light."
              : "Couldn't spot any wines on that photo. Try a closer, straighter shot of the wine list in good light.",
        })
      } else {
        setState({ phase: 'results', matches, remaining, source: mode })
      }
    } catch (err) {
      // Cancelled: the state is already back where it was.
      if (controller.signal.aborted) return
      track({
        name: mode === 'shelf' ? 'shelf_scan_failed' : 'menu_scan_failed',
        props: { reason: err instanceof MenuScanError ? (err.code ?? 'error') : 'error' },
      })
      if (err instanceof MenuScanError) {
        if (err.code === 'pro_required') {
          setFreeScansLeft('menu', 0)
          onUpgrade(mode === 'shelf' ? 'shelf_scan' : 'menu_scan')
          setState({
            phase: 'failed',
            message: err.message || 'AI scans are a Pro feature. Upgrade in Account.',
          })
          return
        }
        if (err.code === 'auth_required') {
          setState({
            phase: 'failed',
            message: mode === 'shelf' ? 'Sign in to scan a shelf.' : 'Sign in to use menu scan.',
          })
          return
        }
        if (err.code === 'quota_exceeded') {
          setState({
            phase: 'failed',
            message: 'No AI menu and shelf scans left this month.',
          })
          return
        }
        if (err.code === 'not_configured') {
          if (mode === 'shelf') {
            setState({ phase: 'failed', message: "Shelf scan isn't available right now." })
            return
          }
          await runBasicScan(file)
          return
        }
        setState({
          phase: 'failed',
          message: scanErrorMessage(err.message, err.code),
          retry: isRetryableScanError(err.code) ? { file, mode } : undefined,
        })
        return
      }
      console.warn('Menu scan failed', err)
      setState({
        phase: 'failed',
        message: "Couldn't read that photo. Try again in a moment.",
        retry: { file, mode },
      })
    } finally {
      if (scanAbortRef.current === controller) scanAbortRef.current = null
      URL.revokeObjectURL(preview)
      setAiPreviewUrl(null)
    }
  }

  // A wine-list photo taken from the cellar: scan it as soon as this tab shows.
  const handleFileRef = useRef(handleFile)
  handleFileRef.current = handleFile
  useEffect(() => {
    if (!pendingFile) return
    onPendingFileTaken?.()
    setSource('menu')
    void handleFileRef.current(pendingFile, 'menu')
  }, [pendingFile, onPendingFileTaken])

  async function handleFile(file: File, mode: MenuScanMode) {
    const append =
      mode === 'shelf' && appendShelfRef.current && state.phase === 'results' && state.source === 'shelf'
        ? state.matches
        : []
    appendShelfRef.current = false
    try {
      if (aiAvailable) {
        await runAiScan(file, mode, append)
      } else if (mode === 'shelf') {
        // Reading a whole shelf needs the AI scan; the on-device reader can't.
        setState({
          phase: 'failed',
          message: signedIn
            ? "You've used your free wine-list and shelf scans. Pro includes 30 a month."
            : 'Sign in to scan a shelf.',
        })
        if (signedIn) onUpgrade('shelf_scan')
      } else {
        await runBasicScan(file)
      }
    } catch {
      setState({
        phase: 'failed',
        message: 'Scanning failed on this device. Try again or use a different photo.',
      })
    }
  }

  const aiScanning = state.phase === 'scanning' && state.mode === 'ai'

  const scanningLabel =
    state.phase === 'scanning'
      ? state.mode === 'ai'
        ? 'Scanning…'
        : `Reading menu… ${state.pct}%`
      : null
  const menuDetail = (source === 'menu' && scanningLabel) || 'Rank the list against your cellar'
  const shelfDetail = (source === 'shelf' && scanningLabel) || 'Find the bottle on the shelf that suits you'

  function pickPhoto(mode: MenuScanMode, append = false) {
    setSource(mode)
    appendShelfRef.current = append
    ;(mode === 'shelf' ? shelfInputRef : inputRef).current?.click()
  }

  const showQuota = aiAvailable && state.phase === 'results' && state.remaining != null
  const showFreeNote = aiAvailable && !pro && !showQuota
  const showUpgrade = !aiAvailable && !pro && signedIn && freeRemaining <= 0
  const showSignIn = !signedIn && cloudConfigured
  const showOcrNote = !aiAvailable && pro && signedIn
  const showStatus =
    showFreeNote ||
    showUpgrade ||
    showSignIn ||
    showQuota ||
    ratedCount === 0 ||
    showOcrNote ||
    state.phase === 'failed'

  function matchKey(match: MenuMatch, index: number): string {
    return `${match.line}|${match.price ?? ''}|${index}`
  }

  function isSaved(match: MenuMatch): boolean {
    const stub = menuMatchToWishlist(match)
    return isWishlistDuplicate(wishlist, stub)
  }

  async function handleSaveToWishlist(match: MenuMatch, key: string) {
    if (!pro) {
      onUpgrade()
      return
    }
    if (isSaved(match)) return
    setSavingKey(key)
    try {
      await onSaveWishlist(menuMatchToWishlist(match))
      setSavedKeys((prev) => new Set(prev).add(key))
    } finally {
      setSavingKey(null)
    }
  }

  return (
    <div className="menu-scan">
      <ScanPourOverlay
        open={aiScanning}
        variant="menu"
        previewUrl={aiPreviewUrl}
        progress={state.phase === 'scanning' && state.mode === 'ai' ? state.pct : undefined}
        onCancel={cancelScan}
      />
      <section className="scan-hub-scan" aria-labelledby="scan-hub-choose-title">
        <h2 className="scan-hub-section-title" id="scan-hub-choose-title">
          Choosing a wine
        </h2>
        <div className="scan-hub-modes">
          <button
            type="button"
            className="scan-hub-row"
            disabled={state.phase === 'scanning'}
            onClick={() => pickPhoto('menu')}
          >
            <span className="scan-hub-icon scan-hub-icon-muted" aria-hidden="true">
              <IconWineList />
            </span>
            <span className="scan-hub-row-copy">
              <span className="scan-hub-row-title">Scan a menu</span>
              <span className="scan-hub-row-detail">{menuDetail}</span>
            </span>
            <IconChevron className="scan-hub-row-chevron" size={16} />
          </button>
          <button
            type="button"
            className="scan-hub-row"
            disabled={state.phase === 'scanning'}
            onClick={() => pickPhoto('shelf')}
          >
            <span className="scan-hub-icon scan-hub-icon-muted" aria-hidden="true">
              <IconWineBottle />
            </span>
            <span className="scan-hub-row-copy">
              <span className="scan-hub-row-title">Scan a shop shelf</span>
              <span className="scan-hub-row-detail">{shelfDetail}</span>
            </span>
            <IconChevron className="scan-hub-row-chevron" size={16} />
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) handleFile(file, 'menu')
            e.target.value = ''
          }}
        />
        <input
          ref={shelfInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) handleFile(file, 'shelf')
            else appendShelfRef.current = false
            e.target.value = ''
          }}
        />
        {showStatus && (
          <div className="menu-scan-status">
            {showFreeNote && (
              <p className="menu-scan-note">
                {freeScanLine('menu', freeRemaining, guest)}{' '}
                {signedIn ? (
                  <button type="button" className="link-btn" onClick={() => onUpgrade()}>
                    Pro includes {MENU_SCAN_CONFIG.monthlyLimit} a month.
                  </button>
                ) : (
                  <>Pro includes {MENU_SCAN_CONFIG.monthlyLimit} a month.</>
                )}
              </p>
            )}
            {showUpgrade && (
              <p className="menu-scan-note">
                <button type="button" className="link-btn" onClick={() => onUpgrade()}>
                  Upgrade
                </button>{' '}
                for more AI menu and shelf scans.
              </p>
            )}
            {showSignIn && <p className="menu-scan-note">Sign in to use AI menu scan.</p>}
            {showQuota && state.phase === 'results' && (
              <p className="menu-scan-quota">
                {/* Free scans are a lifetime allowance; Pro's reset each month. */}
                {pro
                  ? `${state.remaining} AI scan${state.remaining === 1 ? '' : 's'} left this month`
                  : freeScanLine('menu', state.remaining ?? 0, guest)}
              </p>
            )}
            {ratedCount === 0 &&
              (tastePrior ? (
                <p className="menu-scan-note">Picks use your taste profile until you rate a few wines.</p>
              ) : (
                <p className="menu-scan-note">
                  Picks get personal once you rate a few wines, or right away with the 60-second taste quiz.
                  {onTakeTasteQuiz && (
                    <>
                      {' '}
                      <button type="button" className="link-btn" onClick={onTakeTasteQuiz}>
                        Take the quiz
                      </button>
                    </>
                  )}
                </p>
              ))}
            {showOcrNote && (
              <p className="menu-scan-note">Reading the menu on this phone. AI menu scan isn’t available right now.</p>
            )}
            {state.phase === 'failed' && (
              <LoadError
                message={state.message}
                onRetry={
                  state.retry
                    ? () => {
                        const { file, mode } = state.retry!
                        void handleFile(file, mode)
                      }
                    : undefined
                }
              />
            )}
          </div>
        )}
      </section>

      {state.phase === 'results' && (
        <div className="menu-results-header" ref={resultsRef}>
          <h2 className="menu-results-title">
            {state.matches.length} {state.matches.length === 1 ? 'wine' : 'wines'}{' '}
            {state.source === 'shelf' ? 'on this shelf' : 'on this menu'}
          </h2>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => pickPhoto(state.source)}
          >
            <IconCamera size={16} /> Scan again
          </button>
        </div>
      )}

      {state.phase === 'results' && menuScanDetailsLocked(pro, state.remaining) && (
        <p className="menu-scan-note">
          Rankings are in.{' '}
          <button
            type="button"
            className="link-btn"
            onClick={() => onUpgrade(state.source === 'shelf' ? 'shelf_scan' : 'menu_scan')}
          >
            Upgrade
          </button>{' '}
          for the reasons and to save a bottle.
        </p>
      )}

      {state.phase === 'results' && (
        <ol className="menu-results">
          {state.matches.map((m, i) => {
            const detailsLocked = menuScanDetailsLocked(pro, state.remaining)
            const key = matchKey(m, i)
            const saved = isSaved(m) || savedKeys.has(key)
            const saving = savingKey === key
            const taste = menuMatchTaste(m)
            const cellarDraft = menuMatchToTriedDraft(m)
            const inCellar =
              isInCellar?.(cellarDraft) ??
              Boolean(findCellarDuplicate(wines, { ...cellarDraft, id: 'draft' }))
            return (
            <li className="menu-result" key={key}>
              <div
                className={`menu-score ${scoreClass(m.score)}`}
                aria-label={`${m.score}% match`}
              >
                <span aria-hidden="true">{m.score}%</span>
                <span className="menu-score-label" aria-hidden="true">match</span>
              </div>
              <div className="menu-result-main">
                <p className="menu-line">
                  {i === 0 && <span className="best-pick">Top pick</span>}
                  {m.line}
                </p>
                {!detailsLocked && (
                  <PredictedScore
                    compact
                    prediction={predictScore(
                      { ...cellarDraft, extraText: `${m.line} ${m.description ?? ''}` },
                      wines,
                      rankingPreference,
                      tastePrior,
                    )}
                    locked={!pro}
                    onUpgrade={() => onUpgrade()}
                  />
                )}
                <FriendRatingsLine
                  compact
                  ratings={findFriendRatings(
                    {
                      name: m.wineName ?? m.line,
                      winery: m.winery,
                      extraText: `${m.line} ${m.description ?? ''}`,
                    },
                    friendWines,
                  )}
                />
                {!detailsLocked && m.description && <p className="menu-desc">{m.description}</p>}
                {!detailsLocked && (
                  <div className="menu-reasons">
                    {m.reasons.map((r) => (
                      <span className="menu-reason" key={r}>
                        {r}
                      </span>
                    ))}
                  </div>
                )}
                {!detailsLocked && (
                  <div className="menu-taste">
                    <p className="menu-taste-caption">Typical {taste.basedOn}</p>
                    <TasteDisplay taste={taste.taste} />
                  </div>
                )}
                <div className="menu-result-actions">
                  {!detailsLocked && onAddToCellar && (
                    <button
                      type="button"
                      className={`btn ghost small menu-save-btn ${inCellar ? 'saved' : ''}`}
                      disabled={inCellar}
                      onClick={() => onAddToCellar(cellarDraft)}
                    >
                      {inCellar ? 'In your cellar' : 'Add to cellar'}
                    </button>
                  )}
                  {!detailsLocked && (
                    <button
                      type="button"
                      className={`btn ghost small menu-save-btn ${saved ? 'saved' : ''}`}
                      disabled={saved || saving}
                      onClick={() => handleSaveToWishlist(m, key)}
                    >
                      <IconHeart size={16} filled={saved} />
                      {saved ? 'Saved to try' : saving ? 'Saving…' : pro ? 'Save to try' : 'Save · Pro'}
                    </button>
                  )}
                  {/* Secondary actions read as links under the two buttons. */}
                  <div className="menu-result-links">
                    {!detailsLocked && i === 0 && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => setShareInput(menuMatchShareInput(m))}
                      >
                        Share this pick
                      </button>
                    )}
                    <ShopForWine
                      target={{
                        name: m.wineName || m.line,
                        winery: m.winery,
                        vintage: m.vintage,
                      }}
                      wineName={m.wineName || m.line}
                      variant="text"
                    />
                  </div>
                </div>
              </div>
              {m.price && (
                <span className="menu-price">
                  <span className="menu-price-value">{m.price}</span>
                  <span className="menu-price-label">price</span>
                </span>
              )}
            </li>
            )
          })}
        </ol>
      )}
      {state.phase === 'results' && !pro && signedIn && !menuScanDetailsLocked(pro, state.remaining) && (
        <section className="menu-results-pro" aria-labelledby="menu-results-pro-title">
          <h3 id="menu-results-pro-title">Every wine list, ranked for you</h3>
          <p>
            Pro includes {MENU_SCAN_CONFIG.monthlyLimit} scans a month, with the reasons for each pick and a list to
            save them to.
          </p>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => onUpgrade(state.source === 'shelf' ? 'shelf_scan' : 'menu_scan')}
          >
            See plans
          </button>
        </section>
      )}
      {state.phase === 'results' && state.source === 'shelf' && (
        <div className="shelf-more">
          <p className="shelf-more-note">Missing a bottle?</p>
          <div className="shelf-more-actions">
            <button
              type="button"
              className="btn ghost small"
              onClick={() => pickPhoto('shelf', true)}
            >
              Add another photo
            </button>
            {onScanBottle && (
              <button type="button" className="btn ghost small" onClick={onScanBottle}>
                Scan just that label
              </button>
            )}
          </div>
        </div>
      )}
      <ShareWineCardSheet
        open={shareInput != null}
        input={shareInput}
        onClose={() => setShareInput(null)}
      />
    </div>
  )
}
