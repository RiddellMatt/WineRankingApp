import { useEffect, useMemo, useState } from 'react'
import { fetchEarnedBadgeTiersForUsers } from '../lib/badgeDb'
import { lockedBadgeSnapshot, type BadgeTierSnapshot } from '../lib/badgeUnlocks'
import { blockUser } from '../lib/blocksDb'
import { Avatar } from './Avatar'
import { ReportControl } from './ReportSheet'
import { ProfileLevelBar } from './ProfileLevelBar'
import { TasteCard } from './TasteCard'
import { fetchFriendTastePrior } from '../lib/profileDb'
import type { TastePrior } from '../lib/tasteQuiz'
import { WineCard } from './WineCard'
import { computePlayerLevel } from '../lib/playerLevel'
import { compareByRank, compositeScore, isWineFavorite } from '../lib/ranking'
import { triedWines, wishlistIdentityKey, wishlistWines } from '../lib/wishlist'
import { formatWithFriendsNames } from '../lib/wineWithFriends'
import type { RankingPreference, Wine } from '../types'
import { BackButton } from './BackButton'
import { askConfirm } from '../lib/feedback'

function sortWinesByRating(wines: Wine[], rankingPreference: RankingPreference): Wine[] {
  return [...wines].sort((a, b) => compareByRank(a, b, rankingPreference))
}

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
}

export function FriendCellarView({
  displayName,
  avatarUrl,
  userId,
  wines,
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
}: FriendCellarViewProps) {
  const [loadedPrior, setLoadedPrior] = useState<TastePrior | null>(null)
  const [safetyError, setSafetyError] = useState('')
  const [blockBusy, setBlockBusy] = useState(false)
  const [favoritesOpen, setFavoritesOpen] = useState(false)
  const [earnedBadges, setEarnedBadges] = useState<BadgeTierSnapshot>(() => lockedBadgeSnapshot())
  const rankById = useMemo(() => {
    // No score, no rank, as in your own cellar.
    const tried = triedWines(wines).filter((wine) => compositeScore(wine, rankingPreference) > 0)
    const ordered = sortWinesByRating(tried, rankingPreference)
    return new Map(ordered.map((w, i) => [w.id, i + 1]))
  }, [wines, rankingPreference])

  const tried = triedWines(wines)
  const wishlist = wishlistWines(wines)
  const sorted = sortWinesByRating(tried, rankingPreference)
  const favorites = useMemo(
    () =>
      triedWines(wines)
        .filter(isWineFavorite)
        .sort((a, b) => compareByRank(a, b, rankingPreference)),
    [wines, rankingPreference],
  )
  const favoritePreview = favorites.slice(0, 5)
  const highlightInWishlist = Boolean(
    highlightWineId && wishlist.some((w) => w.id === highlightWineId),
  )

  useEffect(() => {
    setFavoritesOpen(false)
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
  const possessive = displayName.endsWith('s') ? `${displayName}'` : `${displayName}'s`

  function renderWineCard(wine: Wine) {
    return (
      <WineCard
        key={wine.id}
        wine={wine}
        rank={rankById.get(wine.id) ?? 0}
        rankingPreference={rankingPreference}
        onEdit={() => {}}
        onDelete={() => {}}
        readOnly
        shareAttribution={shareAttribution}
        onSaveToWishlist={onSaveToWishlist ? () => onSaveToWishlist(wine) : undefined}
        wishlistSaved={isWishlistSaved?.(wine)}
        wishlistSaving={wishlistSavingKey != null && wishlistSavingKey === wishlistIdentityKey(wine)}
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

  if (favoritesOpen) {
    return (
      <>
        <BackButton label="Cellar" onClick={() => setFavoritesOpen(false)} />
        {toolbar}
        <h2 className="friend-cellar-title friend-favorites-screen-title">{possessive} favorites</h2>
        <ol className="wine-list">
          {favorites.map((wine) => renderWineCard(wine))}
        </ol>
      </>
    )
  }

  return (
    <>
      {backButton && (
        <BackButton label={backButton.label} onClick={backButton.onClick} />
      )}
      {toolbar}
      <div className="friend-cellar-header">
        <Avatar
          displayName={displayName}
          avatarUrl={avatarUrl}
          seed={userId}
          size="lg"
        />
        <div className="friend-cellar-identity">
          <h2 className="friend-cellar-title">{possessive} cellar</h2>
          <ProfileLevelBar level={playerLevel} compact />
          {canModerate && (
            <div className="friend-cellar-safety">
              <ReportControl targetUserId={userId} targetName={displayName} />
              <button
                type="button"
                className="link-btn"
                disabled={blockBusy}
                onClick={async () => {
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
                }}
              >
                {blockBusy ? 'Blocking…' : 'Block'}
              </button>
            </div>
          )}
          {safetyError && <p className="form-error">{safetyError}</p>}
        </div>
      </div>
      <TasteCard prior={tastePrior !== undefined ? tastePrior : loadedPrior} />
      {favorites.length > 0 && (
        <section className="friend-favorites" aria-label="Favorites">
          <div className="friend-favorites-head">
            <h3 className="friend-favorites-title">Favorites</h3>
            <button
              type="button"
              className="link-btn friend-favorites-all"
              onClick={() => setFavoritesOpen(true)}
            >
              View all
            </button>
          </div>
          <div className="friend-favorites-scroller">
            {favoritePreview.map((wine) => (
              <article key={wine.id} className="friend-favorite-chip">
                <p className="friend-favorite-name">
                  {wine.name}
                  {wine.vintage ? <span className="wine-vintage"> {wine.vintage}</span> : null}
                </p>
                {wine.winery ? <p className="friend-favorite-winery">{wine.winery}</p> : null}
              </article>
            ))}
          </div>
        </section>
      )}
      {tried.length === 0 && wishlist.length === 0 ? (
        <section className="empty">
          <p>{emptyMessage}</p>
        </section>
      ) : (
        <>
          {tried.length > 0 && (
            <ol className="wine-list">
              {sorted.map((wine) => renderWineCard(wine))}
            </ol>
          )}
          {wishlist.length > 0 && (highlightInWishlist || tried.length === 0) && (
            <section className="friend-cellar-wishlist" aria-label="Want to try">
              <h3 className="friend-cellar-wishlist-title">Want to try</h3>
              <ol className="wine-list">
                {wishlist.map((wine) => renderWineCard(wine))}
              </ol>
            </section>
          )}
        </>
      )}
    </>
  )
}
