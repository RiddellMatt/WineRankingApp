import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { startGrowTransition } from '../lib/navMotion'
import type { RankingPreference, Wine } from '../types'
import { compositeScore, isWineFavorite } from '../lib/ranking'
import { getPairings } from '../pairings'
import { hasTaste, lookupTaste } from '../tasteData'
import { ScoreReadout } from './ScoreSlider'
import { TasteDisplay } from './TasteProfile'
import { ShareWineButton } from './ShareWineButton'
import { tastingTagLabel } from '../lib/tastingTags'
import { WineTypePill } from './WineTypePill'
import { hapticTap } from '../lib/haptics'
import { wineTypePillClass } from '../lib/wineTypePill'
import { IconHeart, IconMapPin, IconPencil, IconTrash } from './icons/UiIcons'
import { ShopForWine } from './ShopForWine'
import { WinePhotoStrip } from './WinePhotoStrip'
import { formatTriedOn } from '../lib/wineMoments'
import { tastingMoments, timesTried } from '../lib/winePours'
import { formatDollars, winePriceParts } from '../lib/winePrice'
import { MilestoneGlyph } from './icons/MilestoneGlyph'
import { CloseButton } from './CloseButton'
import { lockAppScroll } from '../lib/lockAppScroll'
import { useTabTap } from '../lib/tabTap'
import { useSheetDismiss } from '../lib/useSheetDismiss'

function WinePriceLines({ wine }: { wine: Wine }) {
  const parts = winePriceParts(wine)
  if (parts.length === 0) return null
  return (
    <span className="wine-price">
      {parts.map((part) => (
        <span key={part.serving}>
          {formatDollars(part.amount)} {part.serving}
        </span>
      ))}
    </span>
  )
}

function WineScore({
  score,
  taste,
  value,
  unrated = null,
}: {
  score: number
  taste: number
  value?: number | null
  /** What stands in for the score of a wine they've had and not scored yet. */
  unrated?: ReactNode
}) {
  if (unrated) return <div style={{ display: 'grid', gap: '0.5rem', justifyItems: 'start' }}>{unrated}</div>
  const showParts = taste > 0 && (value ?? 0) > 0

  return (
    <div className="wine-rating">
      <div className="wine-rating-overall">
        <ScoreReadout value={score} />
      </div>
      {showParts && (
        <div className="rating-breakdown">
          <span className="rating-part">
            <span className="rating-part-label">Taste</span>
            <ScoreReadout value={taste} compact />
          </span>
          <span className="rating-part">
            <span className="rating-part-label">Value</span>
            <ScoreReadout value={value ?? 0} compact />
          </span>
        </div>
      )}
    </div>
  )
}

interface Props {
  wine: Wine
  rank: number
  rankingPreference: RankingPreference
  onEdit: () => void
  onDelete: () => void
  onToggleFavorite?: () => void
  readOnly?: boolean
  onSaveToWishlist?: () => void
  wishlistSaved?: boolean
  wishlistSaving?: boolean
  shareAttribution?: string
  activeTagFilter?: string | null
  onTagFilter?: (tagId: string) => void
  /** Resolved names for {@link Wine.withFriendIds}. */
  withFriendsLabel?: string | null
  /** Log another time this bottle was opened, dated today. */
  onPourAgain?: () => void
}

export function WineCard({
  wine,
  rank,
  rankingPreference,
  onEdit,
  onDelete,
  onToggleFavorite,
  readOnly = false,
  onSaveToWishlist,
  wishlistSaved = false,
  wishlistSaving = false,
  shareAttribution,
  activeTagFilter = null,
  onTagFilter,
  withFriendsLabel = null,
  onPourAgain,
}: Props) {
  // Details open in a sheet over the list (DESIGN.md, Navigation), so the
  // list keeps its place and every card stays the same height.
  const [detailOpen, setDetailOpen] = useState(false)
  const cardRef = useRef<HTMLLIElement>(null)

  // The card grows into its detail sheet where View Transitions exist (iOS 18+);
  // elsewhere the sheet slides up as before.
  function openDetail() {
    if (!startGrowTransition(cardRef.current, 'wine-open', () => flushSync(() => setDetailOpen(true)))) {
      setDetailOpen(true)
    }
  }
  // Pops the heart once when a wine becomes a favourite.
  const [heartPop, setHeartPop] = useState(false)
  const medal = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : ''
  const meta = [wine.varietal, wine.region].filter(Boolean).join(' · ')
  const score = compositeScore(wine, rankingPreference)
  const favorited = isWineFavorite(wine)
  // A friend's cellar shows their wishlist on these cards too: nothing to rate there.
  const unrated = wine.status !== 'wishlist' && score <= 0

  const reference = lookupTaste(wine.varietal, wine.name, wine.type)
  const ownTaste = hasTaste(wine.taste)
  const taste = ownTaste ? wine.taste : reference.taste
  const isTypical = !ownTaste || wine.tasteSource === 'typical'

  const details = (
    <div className="wine-details">
        {wine.status !== 'wishlist' && (
          <div className="wine-tastings">
            <div className="wine-times-row">
              <p className="wine-times">
                {timesTried(wine) === 1 ? 'Tried once' : `Tried ${timesTried(wine)} times`}
              </p>
              {onPourAgain && !readOnly && (
                <button type="button" className="btn ghost small wine-pour-again" onClick={onPourAgain}>
                  Had it again
                </button>
              )}
            </div>
            {(tastingMoments(wine).length > 1 || tastingMoments(wine).some((moment) => moment.triedOn)) && (
              <ul className="wine-tasting-dates">
                {[...tastingMoments(wine)].reverse().map((moment, index) => (
                  <li key={`${moment.triedOn ?? 'undated'}-${index}`}>
                    {moment.triedOn ? formatTriedOn(moment.triedOn) : 'Date not recorded'}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {wine.purchasedAt && (
          <p className="wine-purchased">
            <IconMapPin className="wine-purchased-icon" />
            {wine.purchasedAt}
          </p>
        )}
        <WinePhotoStrip photos={wine.photos ?? []} />
        {withFriendsLabel && (
          <p className="wine-with-friends">
            <span className="wine-with-friends-icon" aria-hidden="true">
              <MilestoneGlyph icon="👥" />
            </span>
            {withFriendsLabel}
          </p>
        )}
        {wine.notes && <p className="wine-notes">“{wine.notes}”</p>}
        {(wine.tastingTags?.length ?? 0) > 0 && (
          <div
            className="tasting-tags-display"
            onClick={onTagFilter ? (e) => e.stopPropagation() : undefined}
          >
            {wine.tastingTags!.map((id) =>
              onTagFilter ? (
                <button
                  type="button"
                  key={id}
                  className={`tasting-tag-pill tasting-tag-pill-btn ${activeTagFilter === id ? 'active' : ''}`}
                  onClick={() => {
                    setDetailOpen(false)
                    onTagFilter(id)
                  }}
                >
                  {tastingTagLabel(id)}
                </button>
              ) : (
                <span className="tasting-tag-pill" key={id}>
                  {tastingTagLabel(id)}
                </span>
              ),
            )}
          </div>
        )}
        <TasteDisplay taste={taste} />
        {isTypical && (
          <p className="taste-source-caption">Typical {reference.basedOn} profile</p>
        )}
        <div className="pairings">
          <span className="pairings-label">Pairs with</span>
          {getPairings(wine).map((dish) => (
            <span className="pairing-chip" key={dish}>
              {dish}
            </span>
          ))}
        </div>
        {favorited && !readOnly && (
          <div className="wine-find-again">
            <ShopForWine target={wine} wineName={wine.name} variant="text" />
          </div>
        )}
          </div>
  )

  return (
    <li id={`wine-card-${wine.id}`} ref={cardRef} className="wine-card is-compact">
      <div
        className={`rank-badge ${medal} ${rank > 0 ? '' : 'unranked'}`}
        aria-label={rank > 0 ? `Rank ${rank}` : 'Not rated yet'}
      >
        {rank > 0 ? rank : '–'}
      </div>

      {!readOnly && onToggleFavorite && (
        <button
          type="button"
          className={`wine-favorite-btn ${favorited ? 'active' : ''} ${heartPop ? 'is-popping' : ''}`}
          aria-label={favorited ? `Unfavorite ${wine.name}` : `Favorite ${wine.name}`}
          aria-pressed={favorited}
          title={favorited ? 'Remove from favorites' : 'Add to favorites'}
          onClick={(e) => {
            e.stopPropagation()
            if (!favorited) {
              setHeartPop(true)
              hapticTap()
            }
            onToggleFavorite()
          }}
          onAnimationEnd={() => setHeartPop(false)}
        >
          <IconHeart className="wine-favorite-icon" size={20} filled={favorited} />
        </button>
      )}

      {readOnly && onSaveToWishlist && (
        <button
          type="button"
          className={`wine-favorite-btn wine-wishlist-save-btn ${wishlistSaved ? 'active' : ''}`}
          aria-label={wishlistSaved ? 'Saved to try' : `Save ${wine.name} to try`}
          title={wishlistSaved ? 'Saved to try' : 'Save to try'}
          disabled={wishlistSaved || wishlistSaving}
          onClick={(e) => {
            e.stopPropagation()
            onSaveToWishlist()
          }}
        >
          <IconHeart className="wine-favorite-icon" size={20} filled={wishlistSaved} />
        </button>
      )}

      <div
        className="wine-main"
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label={`${wine.name}, show details`}
        onClick={openDetail}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          openDetail()
        }}
      >
        <div className="wine-title-row">
          <h3 className="wine-name">
            {wine.name}
            {wine.vintage && <span className="wine-vintage"> {wine.vintage}</span>}
          </h3>
          <WineTypePill type={wine.type} />
        </div>
        {wine.winery && <p className="wine-winery">{wine.winery}</p>}
        <p className="wine-meta">
          {/* Cards show the type as a coloured dot; the sheet shows the pill. */}
          <span
            className={`wine-type-dot ${wineTypePillClass(wine.type).replace('type-', 'dot-')}`}
            role="img"
            aria-label={wine.type}
          />
          {meta || wine.type}
        </p>
      </div>

      <div className="wine-side">
        <WineScore
          score={score}
          taste={wine.ratingEnjoyment}
          value={wine.ratingValue}
          unrated={
            unrated && (
              // Large text stacks the two words, so the name keeps the room it has beside a score.
              // One line up to about 115%.
              <p
                className="wine-detail-meta"
                style={{ minWidth: 'min-content', maxWidth: 'calc(6rem - var(--text-growth) * 16)', textAlign: 'right' }}
              >
                Not rated
              </p>
            )
          }
        />
        <WinePriceLines wine={wine} />
      </div>
      {detailOpen &&
        createPortal(
          <WineDetailSheet
            wine={wine}
            score={score}
            unrated={unrated}
            meta={meta}
            readOnly={readOnly}
            shareAttribution={shareAttribution}
            onSaveToWishlist={onSaveToWishlist}
            wishlistSaved={wishlistSaved}
            wishlistSaving={wishlistSaving}
            onClose={() => setDetailOpen(false)}
            onEdit={() => {
              setDetailOpen(false)
              onEdit()
            }}
            onDelete={() => {
              setDetailOpen(false)
              onDelete()
            }}
          >
            {details}
          </WineDetailSheet>,
          document.body,
        )}
    </li>
  )
}

interface DetailSheetProps {
  wine: Wine
  score: number
  unrated: boolean
  meta: string
  readOnly: boolean
  shareAttribution?: string
  onSaveToWishlist?: () => void
  wishlistSaved: boolean
  wishlistSaving: boolean
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  children: ReactNode
}

/** One wine's details, as a bottom sheet over the list. */
function WineDetailSheet({
  wine,
  score,
  unrated,
  meta,
  readOnly,
  shareAttribution,
  onSaveToWishlist,
  wishlistSaved,
  wishlistSaving,
  onClose,
  onEdit,
  onDelete,
  children,
}: DetailSheetProps) {
  const sheet = useSheetDismiss({ onClose })
  useTabTap({ close: onClose, slideClose: () => void sheet.close(true) })
  const closeSheet = sheet.close
  const titleId = `wine-detail-title-${wine.id}`

  useEffect(() => lockAppScroll(), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void closeSheet()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeSheet])

  return (
    <div
      className={`modal-backdrop wine-detail-backdrop${sheet.closingClass}`}
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && void sheet.close()}
    >
      <div
        ref={sheet.sheetRef}
        className="modal wine-detail-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <span className="sheet-grabber" aria-hidden="true" {...sheet.dragHandleProps} />
        <header className="wine-detail-header" {...sheet.dragHandleProps}>
          <div className="wine-detail-titles">
            <h2 id={titleId} className="wine-detail-name">
              {wine.name}
              {wine.vintage && <span className="wine-vintage"> {wine.vintage}</span>}
            </h2>
            {wine.winery && <p className="wine-detail-winery">{wine.winery}</p>}
          </div>
          <CloseButton onClick={() => void sheet.close()} />
        </header>

        <div className="wine-detail-body">
          <div className="wine-detail-summary">
            <WineScore
              score={score}
              taste={wine.ratingEnjoyment}
              value={wine.ratingValue}
              unrated={
                unrated && (
                  <>
                    <p className="wine-detail-meta">Not rated yet</p>
                    {!readOnly && (
                      <button type="button" className="btn primary small" onClick={onEdit}>
                        Rate it
                      </button>
                    )}
                  </>
                )
              }
            />
            <div className="wine-detail-facts">
              <WineTypePill type={wine.type} />
              {meta && <p className="wine-detail-meta">{meta}</p>}
              <WinePriceLines wine={wine} />
            </div>
          </div>
          {children}
        </div>

        <footer className="wine-detail-footer">
          {readOnly ? (
            <>
              {onSaveToWishlist && (
                <button
                  type="button"
                  className="btn primary"
                  disabled={wishlistSaved || wishlistSaving}
                  onClick={onSaveToWishlist}
                >
                  <IconHeart size={18} filled={wishlistSaved} />
                  {wishlistSaved ? 'Saved to try' : 'Save to try'}
                </button>
              )}
              <div className="wine-detail-tools">
                <ShareWineButton wine={wine} score={score} attribution={shareAttribution} />
              </div>
            </>
          ) : (
            <>
              <button type="button" className="btn ghost wine-detail-edit" onClick={onEdit}>
                <IconPencil />
                Edit
              </button>
              <div className="wine-detail-tools">
                <ShareWineButton wine={wine} score={score} />
                <ShopForWine target={wine} wineName={wine.name} variant="icon" />
                {/* Kept apart from the other tools; deleting asks first. */}
                <button
                  type="button"
                  className="icon-btn danger wine-detail-delete"
                  onClick={onDelete}
                  aria-label={`Delete ${wine.name}`}
                  title="Delete"
                >
                  <IconTrash />
                </button>
              </div>
            </>
          )}
        </footer>
      </div>
    </div>
  )
}
