import { useEffect, useMemo, useState } from 'react'
import { fetchEarnedBadgeTiersForUsers } from '../lib/badgeDb'
import { lockedBadgeSnapshot, type BadgeTierSnapshot } from '../lib/badgeUnlocks'
import { blockUser } from '../lib/blocksDb'
import { Avatar } from './Avatar'
import { ReportSheet } from './ReportSheet'
import { ProfileLevelBar } from './ProfileLevelBar'
import { TasteDisplay } from './TasteProfile'
import { fetchFriendTastePrior } from '../lib/profileDb'
import { tasteSummary, type TastePrior } from '../lib/tasteQuiz'
import { asShown, bothRated, bottleTitle, groupByScore, placesInCellar, possessive, scoreFinder, sharedFinding, sharedScores } from '../lib/scoresTogether'
import { FriendWineRow } from './FriendWineRow'
import { MoreMenu } from './MoreMenu'
import { ScoreLine, type ScorePerson } from './ScoreLine'
import { IconChevron } from './icons/UiIcons'
import { computePlayerLevel } from '../lib/playerLevel'
import { compareByRank, compositeScore, isWineFavorite } from '../lib/ranking'
import { formatScore, formatScoreOutOf, scoreTextStyle } from '../lib/scoreScale'
import { triedWines, wishlistIdentityKey, wishlistWines } from '../lib/wishlist'
import { formatWithFriendsNames } from '../lib/wineWithFriends'
import type { RankingPreference, Wine } from '../types'
import { BackButton } from './BackButton'
import { askConfirm } from '../lib/feedback'

/** Shared bottles listed under the one on the line, before "Show all". */
const SHARED_SHOWN = 3

export interface FriendCellarViewProps {
  displayName: string
  avatarUrl?: string
  userId: string
  wines: Wine[]
  /** Scroll to and emphasize this bottle when opening from activity feed. */
  highlightWineId?: string
  rankingPreference: RankingPreference
  shareAttribution?: string
  backButton?: { label: string; onClick: () => void }
  toolbar?: React.ReactNode
  onSaveToWishlist?: (wine: Wine) => void | Promise<void>
  isWishlistSaved?: (wine: Pick<Wine, 'name' | 'winery' | 'vintage'>) => boolean
  wishlistSavingKey?: string | null
  emptyMessage?: string
  completedJourneys?: ReadonlySet<string>
  friendCount?: number
  friendNameById?: Map<string, string>
  /** Report and block. Omitted on the owner's own preview. */
  canModerate?: boolean
  onBlocked?: () => void
  /** Their taste quiz result. Left out, it is loaded from their profile. */
  tastePrior?: TastePrior | null
  /** Your own wines, to set your scores beside theirs. Left out on the owner's own preview. */
  viewerWines?: Wine[]
  viewer?: ScorePerson
  isInCellar?: (wine: Wine) => boolean
}

const NONE: Wine[] = []

const SharedWine = ({ wine }: { wine: Wine }) => (
  <h3 className="cellar-shared-wine">
    {wine.name}
    {wine.vintage && <span className="wine-vintage"> {wine.vintage}</span>}
  </h3>
)

const Score = ({ value }: { value: number }) => (
  <b className="score-text" style={scoreTextStyle(value)}>
    {formatScore(value)}
  </b>
)

export function FriendCellarView({
  displayName,
  avatarUrl,
  userId,
  wines: given,
  highlightWineId,
  rankingPreference,
  shareAttribution,
  backButton,
  toolbar,
  onSaveToWishlist,
  isWishlistSaved,
  wishlistSavingKey = null,
  emptyMessage = "They haven't logged any wines yet.",
  completedJourneys = new Set(),
  friendCount = 0,
  friendNameById,
  canModerate = false,
  onBlocked,
  tastePrior,
  viewerWines = NONE,
  viewer = { name: 'You' },
  isInCellar,
}: FriendCellarViewProps) {
  const [loadedPrior, setLoadedPrior] = useState<TastePrior | null>(null)
  const [safetyError, setSafetyError] = useState('')
  const [blockBusy, setBlockBusy] = useState(false)
  const [favoritesOpen, setFavoritesOpen] = useState(false)
  const [earnedBadges, setEarnedBadges] = useState<BadgeTierSnapshot>(() => lockedBadgeSnapshot())
  const [reporting, setReporting] = useState(false)
  const [tasteOpen, setTasteOpen] = useState(false)
  const [allShared, setAllShared] = useState(false)
  const wines = useMemo(() => given.map(asShown), [given])
  // No score, no rank, as in your own cellar.
  const places = useMemo(() => placesInCellar(wines, rankingPreference), [wines, rankingPreference])
  const yourScoreFor = useMemo(() => scoreFinder(viewerWines, rankingPreference), [viewerWines, rankingPreference])
  const shared = useMemo(
    () => sharedScores(wines, yourScoreFor, rankingPreference),
    [wines, yourScoreFor, rankingPreference],
  )

  const tried = triedWines(wines)
  const wishlist = wishlistWines(wines)
  const best = tried.find((wine) => places.get(wine.id)?.rank === 1)
  const bestScore = best ? compositeScore(best, rankingPreference) : 0
  const [widest, ...otherShared] = shared
  // The one wine you both rated is their number one, just above: its name and your score aren't said twice.
  const onlyBest = shared.length === 1 && widest!.wine === best
  const finding = sharedFinding(shared, onlyBest ? 'their number one' : undefined)
  const groups = groupByScore(tried.filter((wine) => wine !== best), rankingPreference)
  const favorites = useMemo(
    () =>
      triedWines(wines)
        .filter(isWineFavorite)
        .sort((a, b) => compareByRank(a, b, rankingPreference)),
    [wines, rankingPreference],
  )
  const favoritePreview = favorites.slice(0, 5)
  useEffect(() => {
    setFavoritesOpen(false)
    setTasteOpen(false)
    setAllShared(false)
  }, [userId])

  useEffect(() => {
    // Level XP reads a badge ledger. The default ledger is this phone's cache,
    // which made a reset friend show the viewer's old level.
    let cancelled = false
    setEarnedBadges(lockedBadgeSnapshot())
    void fetchEarnedBadgeTiersForUsers([userId])
      .then((map) => {
        if (!cancelled) setEarnedBadges(map.get(userId) ?? lockedBadgeSnapshot())
      })
      .catch(() => {
        if (!cancelled) setEarnedBadges(lockedBadgeSnapshot())
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => {
    if (tastePrior !== undefined) return
    let cancelled = false
    setLoadedPrior(null)
    void fetchFriendTastePrior(userId)
      .then((prior) => {
        if (!cancelled) setLoadedPrior(prior)
      })
      .catch(() => {
        // No taste card is fine; the cellar still shows.
      })
    return () => {
      cancelled = true
    }
  }, [userId, tastePrior])

  useEffect(() => {
    document.querySelector('.content')?.scrollTo({ top: 0 })
    window.scrollTo({ top: 0 })
  }, [favoritesOpen])

  useEffect(() => {
    if (!highlightWineId) return
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`wine-card-${highlightWineId}`)
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      el?.classList.add('wine-card-highlight')
    }, 150)
    return () => {
      window.clearTimeout(timer)
      document.getElementById(`wine-card-${highlightWineId}`)?.classList.remove('wine-card-highlight')
    }
  }, [highlightWineId, wines])

  function renderWine(wine: Wine, lead = false) {
    const key = wishlistIdentityKey(wine)
    return (
      <FriendWineRow
        key={wine.id}
        wine={wine}
        rank={places.get(wine.id)?.rank ?? 0}
        rankingPreference={rankingPreference}
        lead={lead}
        yourScore={yourScoreFor(wine)}
        scoresBelow={lead && onlyBest}
        inYourCellar={isInCellar?.(wine)}
        onSave={onSaveToWishlist ? () => void onSaveToWishlist(wine) : undefined}
        saved={isWishlistSaved?.(wine)}
        saving={wishlistSavingKey === key}
        shareAttribution={shareAttribution}
        withFriendsLabel={friendNameById ? formatWithFriendsNames(wine, friendNameById) : null}
      />
    )
  }

  const playerLevel = useMemo(
    () =>
      computePlayerLevel(
        { wines, friendCount, completedJourneys },
        earnedBadges,
      ),
    [wines, friendCount, completedJourneys, earnedBadges],
  )

  async function askToBlock() {
    const ok = await askConfirm({
      title: `Block ${displayName}?`,
      message: 'They disappear from your friends, feed, and notifications until you unblock them.',
      confirmLabel: 'Block',
      destructive: true,
    })
    if (!ok) return
    setBlockBusy(true)
    setSafetyError('')
    void blockUser(userId)
      .then(() => onBlocked?.())
      .catch((err: unknown) => {
        setSafetyError(err instanceof Error ? err.message : 'Could not block this person.')
        setBlockBusy(false)
      })
  }

  if (favoritesOpen) {
    return (
      <>
        <BackButton label="Cellar" onClick={() => setFavoritesOpen(false)} />
        {toolbar}
        <h2 className="friend-cellar-title">{possessive(displayName)} favorites</h2>
        <ol className="wine-list cellar-rows">{favorites.map((wine) => renderWine(wine))}</ol>
      </>
    )
  }

  const prior = tastePrior !== undefined ? tastePrior : loadedPrior
  const empty = tried.length === 0 && wishlist.length === 0

  return (
    <>
      {backButton && (
        <BackButton label={backButton.label} onClick={backButton.onClick} />
      )}
      {toolbar}
      {/* The page title already says whose cellar this is. */}
      <div className="friend-cellar-header">
        <Avatar displayName={displayName} avatarUrl={avatarUrl} seed={userId} size="lg" />
        <ProfileLevelBar level={playerLevel} compact />
        {canModerate && (
          <div className="friend-cellar-safety">
            <MoreMenu
              label={`Report or block ${displayName}`}
              disabled={blockBusy}
              actions={[
                { label: `Report ${displayName}`, onSelect: () => setReporting(true) },
                { label: `Block ${displayName}`, onSelect: () => void askToBlock(), destructive: true },
              ]}
            />
          </div>
        )}
      </div>
      {blockBusy && <p className="auth-info" role="status">Blocking…</p>}
      {safetyError && <p className="form-error">{safetyError}</p>}
      {reporting && <ReportSheet targetUserId={userId} targetName={displayName} onClose={() => setReporting(false)} />}

      {best && (
        <section className="cellar-best">
          <div className="cellar-best-head">
            <h2 className="friend-cellar-title">{possessive(displayName)} number one</h2>
            <span className="cellar-best-score score-text" style={scoreTextStyle(bestScore)} aria-label={`Rated ${formatScoreOutOf(bestScore)}`}>
              {formatScore(bestScore)}
            </span>
          </div>
          <ol className="wine-list cellar-rows">{renderWine(best, true)}</ol>
        </section>
      )}

      {widest && (
        <section className="cellar-shared" aria-labelledby="cellar-shared-title">
          <h2 id="cellar-shared-title" className="cellar-shared-title">{finding}</h2>
          <p className="cellar-shared-basis">{bothRated(shared.length)}</p>
          {/* Only the widest gap gets the line. Its wine is named here when the heading doesn't. */}
          {!onlyBest && !finding.endsWith(bottleTitle(widest.wine)) && <SharedWine wine={widest.wine} />}
          <ScoreLine
            friend={{ id: userId, name: displayName, avatarUrl }}
            theirs={widest.theirs}
            viewer={viewer}
            yours={widest.yours}
          />
          {otherShared.length > 0 && (
            <ul className="cellar-shared-list">
              {(allShared ? otherShared : otherShared.slice(0, SHARED_SHOWN)).map(({ wine, theirs, yours }) => (
                <li key={wine.id}>
                  <SharedWine wine={wine} />
                  <p className="cellar-shared-scores">
                    <span>
                      {displayName} <Score value={theirs} />
                    </span>{' '}
                    <span>
                      You <Score value={yours} />
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          )}
          {!allShared && otherShared.length > SHARED_SHOWN && (
            <button type="button" className="post-action" onClick={() => setAllShared(true)}>
              Show all {shared.length}
            </button>
          )}
        </section>
      )}

      {prior && (
        <section className="cellar-taste" aria-label="Taste">
          <button type="button" aria-expanded={tasteOpen} onClick={() => setTasteOpen((open) => !open)}>
            <span>
              <span className="cellar-taste-label">Taste</span>
              {tasteSummary(prior)}
            </span>
            <IconChevron size={18} />
          </button>
          {tasteOpen && <TasteDisplay taste={prior.target} />}
        </section>
      )}

      {favorites.length > 0 && (
        <section className="friend-favorites" aria-label="Favorites">
          <div className="friend-favorites-head">
            <h2 className="cellar-group-title">Favorites</h2>
            <button type="button" className="post-action" onClick={() => setFavoritesOpen(true)}>
              View all
            </button>
          </div>
          <p className="friend-favorites-names">
            {favoritePreview.map((wine) => [wine.name, wine.vintage].filter(Boolean).join(' ')).join(', ')}
            {favorites.length > favoritePreview.length && ` and ${favorites.length - favoritePreview.length} more`}
          </p>
        </section>
      )}

      {empty && (
        <section className="cellar-empty-note">
          <h2 className="friend-cellar-title">No wines yet</h2>
          <p>{emptyMessage}</p>
        </section>
      )}

      {groups.map((group) => (
        <section className="cellar-group" key={group.label}>
          <h2 className={`cellar-group-title${best ? '' : ' friend-cellar-title'}`}>{group.label}</h2>
          <ol className="wine-list cellar-rows">{group.wines.map((wine) => renderWine(wine))}</ol>
        </section>
      ))}

      {wishlist.length > 0 && (
        <section className="cellar-group" aria-labelledby="cellar-to-try">
          <h2 id="cellar-to-try" className={tried.length > 0 ? 'cellar-group-title' : 'friend-cellar-title'}>
            Want to try
          </h2>
          <ol className="wine-list cellar-rows">{wishlist.map((wine) => renderWine(wine))}</ol>
        </section>
      )}
    </>
  )
}
