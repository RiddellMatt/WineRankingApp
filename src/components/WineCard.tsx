import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { agreedCount } from '../lib/feedback'
import { startGrowTransition } from '../lib/navMotion'
import type { RankingPreference, Wine, WineFormPart } from '../types'
import { compositeScore, isWineFavorite } from '../lib/ranking'
import { getPairings } from '../pairings'
import { hasTaste, lookupTaste } from '../tasteData'
import { ScoreReadout } from './ScoreSlider'
import { TasteLines } from './TasteProfile'
import { ShareWineButton } from './ShareWineButton'
import { formatScore, scoreTextStyle } from '../lib/scoreScale'
import { tastingTagLabel } from '../lib/tastingTags'
import { WineRowText } from './WineRowText'
import { hapticTap } from '../lib/haptics'
import { wineTypePillClass } from '../lib/wineTypePill'
import { IconBookmark, IconCamera, IconHeart, IconPencil, IconTrash } from './icons/UiIcons'
import { ShopForWine } from './ShopForWine'
import { WinePhotoStrip } from './WinePhotoStrip'
import { formatTriedOn } from '../lib/wineMoments'
import { tastingMoments, timesTried } from '../lib/winePours'
import { formatDollars, formatWinePriceSummary, winePriceParts } from '../lib/winePrice'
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
  /** Opens the form, at its note or photos when one is named. False when it can't yet: the sheet stays. */
  onEdit: (at?: WineFormPart) => void | boolean
  /** Asks first (`askConfirm`). The returned promise settles after the answer. */
  onDelete: () => void | Promise<void>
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
  /** The details sheet has gone, however it was closed. */
  onDetailsGone?: () => void
  /** Another look for the row, as in a friend's cellar. Its details open in the same sheet. */
  row?: { className: string; render: (openDetail: () => void) => ReactNode }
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
  onDetailsGone,
  row,
}: Props) {
  // Details open in a sheet over the list (DESIGN.md, Navigation), so the
  // list keeps its place.
  const [detailOpen, setDetailOpen] = useState<false | 'grown' | 'plain'>(false)
  const cardRef = useRef<HTMLLIElement>(null)

  // The card grows into its detail sheet where View Transitions exist (iOS 18+);
  // elsewhere the sheet slides up as before.
  function openDetail() {
    if (!startGrowTransition(cardRef.current, 'wine-open', () => flushSync(() => setDetailOpen('grown')))) {
      setDetailOpen('plain')
    }
  }
  // Pops the heart once when a wine becomes a favourite.
  const [heartPop, setHeartPop] = useState(false)
  const medal = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : ''
  const score = compositeScore(wine, rankingPreference)
  const favorited = isWineFavorite(wine)
  // Two vintages of one wine must not sound the same.
  const spokenName = [wine.name, wine.vintage].filter(Boolean).join(' ')
  // A friend's cellar shows their wishlist on these cards too: nothing to rate there.
  const unrated = wine.status !== 'wishlist' && score <= 0

  const detailSheet =
    detailOpen &&
    createPortal(
      <WineDetailSheet
        wine={wine}
        grown={detailOpen === 'grown'}
        rank={rank}
        score={score}
        unrated={unrated}
        readOnly={readOnly}
        shareAttribution={shareAttribution}
        onSaveToWishlist={onSaveToWishlist}
        wishlistSaved={wishlistSaved}
        wishlistSaving={wishlistSaving}
        withFriendsLabel={withFriendsLabel}
        activeTagFilter={activeTagFilter}
        onTagFilter={
          onTagFilter &&
          ((id) => {
            setDetailOpen(false)
            onTagFilter(id)
          })
        }
        onPourAgain={onPourAgain}
        onGone={onDetailsGone}
        onClose={() => setDetailOpen(false)}
        onEdit={(at) => {
          if (onEdit(at) !== false) setDetailOpen(false)
        }}
        onDelete={onDelete}
      />,
      document.body,
    )

  if (row) {
    return (
      <li id={`wine-card-${wine.id}`} ref={cardRef} className={row.className}>
        {row.render(openDetail)}
        {detailSheet}
      </li>
    )
  }

  return (
    <li id={`wine-card-${wine.id}`} ref={cardRef} className="wine-card">
      <div
        className={`rank-badge ${medal} ${rank > 0 ? '' : 'unranked'}`}
        aria-label={rank > 0 ? `Rank ${rank}` : 'Not rated yet'}
      >
        {rank > 0 ? rank : '–'}
      </div>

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
        <WineRowText wine={wine} />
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

      {!readOnly && onToggleFavorite && (
        <button
          type="button"
          className={`wine-favorite-btn ${favorited ? 'active' : ''} ${heartPop ? 'is-popping' : ''}`}
          aria-label={favorited ? `Unfavorite ${spokenName}` : `Favorite ${spokenName}`}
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

      {detailSheet}
    </li>
  )
}

interface DetailSheetProps {
  wine: Wine
  /** The card grew into it, so it doesn't slide up as well. */
  grown: boolean
  rank: number
  score: number
  unrated: boolean
  readOnly: boolean
  shareAttribution?: string
  onSaveToWishlist?: () => void
  wishlistSaved: boolean
  wishlistSaving: boolean
  withFriendsLabel: string | null
  activeTagFilter: string | null
  onTagFilter?: (tagId: string) => void
  onPourAgain?: () => void
  onGone?: () => void
  onClose: () => void
  onEdit: (at?: WineFormPart) => void
  onDelete: () => void | Promise<void>
}

/** "Red Nebbiolo from Piedmont, Italy": the type, grape and place as one line. */
function wineKind({ type, varietal, region }: Wine): string {
  const grape = varietal.trim()
  const saysType = grape.toLowerCase().startsWith(type.toLowerCase())
  const kind = grape ? (saysType ? grape : `${type} ${grape}`) : `${type} wine`
  return region.trim() ? `${kind} from ${region.trim()}` : kind
}

/** What they made of it: the score, its place in the cellar, and the bottle's photo beside them. */
function WineVerdict({
  wine,
  rank,
  score,
  unrated,
  readOnly,
  onEdit,
}: Pick<DetailSheetProps, 'wine' | 'rank' | 'score' | 'unrated' | 'readOnly' | 'onEdit'>) {
  const photos = wine.photos ?? []
  const value = wine.ratingValue ?? 0
  const favorite = isWineFavorite(wine) && (
    <p className="wine-verdict-favorite">
      <IconHeart size={16} filled />
      Favorite
    </p>
  )
  return (
    // With no photo the facts stand beside the score, so its place is never left empty.
    <div className={`wine-detail-summary${photos.length > 0 ? ' has-photo' : ''}`}>
      {score > 0 ? (
        <div className="wine-verdict">
          <p className="wine-verdict-score score-text" style={scoreTextStyle(score)}>
            <span aria-hidden="true">
              {formatScore(score)}
              <span className="wine-verdict-denom">/10</span>
            </span>
            <span className="visually-hidden">{formatScore(score)} out of 10</span>
          </p>
          <div className="wine-verdict-facts">
            {rank > 0 && (
              <p className={`wine-verdict-rank${rank <= 3 ? ' is-top' : ''}`}>
                <strong>#{rank}</strong> in {readOnly ? 'their' : 'your'} cellar
              </p>
            )}
            {wine.ratingEnjoyment > 0 && value > 0 && (
              <p className="wine-verdict-parts">
                <span>
                  Taste <b>{formatScore(wine.ratingEnjoyment)}</b>
                </span>{' '}
                <span>
                  Value <b>{formatScore(value)}</b>
                </span>
              </p>
            )}
            {favorite}
          </div>
        </div>
      ) : (
        <div className="wine-verdict">
          <p className="wine-verdict-words">{unrated ? 'Not rated yet' : 'On their list to try'}</p>
          {unrated && !readOnly && (
            <button type="button" className="btn primary" onClick={() => onEdit()}>
              Rate it
            </button>
          )}
          {favorite}
        </div>
      )}
      <WinePhotoStrip photos={photos} part="lead" />
    </div>
  )
}

/** More dates than this wait behind a tap. */
const DATES_SHOWN = 6

/** How many times, and when, newest first. */
function TimesTried({ wine }: { wine: Wine }) {
  const [all, setAll] = useState(false)
  const moments = tastingMoments(wine)
  const dates = moments.flatMap((moment) => moment.triedOn ?? []).sort().reverse()
  const undated = moments.length - dates.length
  if (moments.length === 1) return <>{dates[0] ? `Once, on ${formatTriedOn(dates[0])}` : 'Once'}</>
  const shown = all ? dates : dates.slice(0, DATES_SHOWN)
  return (
    <>
      {timesTried(wine)} times
      {dates.length > 0 && (
        <span className="wine-record-dates">
          {shown.map((date, index) => (
            <span key={`${date}-${index}`}>{formatTriedOn(date)}</span>
          ))}
          {undated > 0 && shown.length === dates.length && <span>{undated} with no date</span>}
        </span>
      )}
      {shown.length < dates.length && (
        <button type="button" className="link-btn wine-record-more" onClick={() => setAll(true)}>
          Show all {dates.length} dates
        </button>
      )}
    </>
  )
}

/** One line of the record: a quiet label and its fact. Nothing here can be tapped, so nothing has a box. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="wine-record-row">
      {/* The space keeps the two apart where the row is read as one text: "Tried 3 times". */}
      <dt>{label}</dt> <dd>{children}</dd>
    </div>
  )
}

/** "What Malbec usually tastes like", "What red wines usually taste like". */
function typicalHeading(basedOn: string) {
  return basedOn.endsWith(' wines')
    ? `What ${basedOn.charAt(0).toLowerCase()}${basedOn.slice(1)} usually taste like`
    : `What ${basedOn} usually tastes like`
}

/**
 * One wine's details, as a bottom sheet over the list. In the order people ask:
 * did I like it, what did I say about it, when and where, what is it like.
 */
function WineDetailSheet({
  wine,
  grown,
  rank,
  score,
  unrated,
  readOnly,
  shareAttribution,
  onSaveToWishlist,
  wishlistSaved,
  wishlistSaving,
  withFriendsLabel,
  activeTagFilter,
  onTagFilter,
  onPourAgain,
  onGone,
  onClose,
  onEdit,
  onDelete,
}: DetailSheetProps) {
  const sheet = useSheetDismiss({ onClose })
  useTabTap({ close: onClose, slideClose: () => void sheet.close(true) })
  const closeSheet = sheet.close
  const titleId = `wine-detail-title-${wine.id}`

  useEffect(() => lockAppScroll(), [])

  // What was said over this sheet goes with it (#1015).
  const gone = useRef(onGone)
  gone.current = onGone
  useEffect(() => () => gone.current?.(), [])

  // The sheet waits under the question, so Cancel comes back to it as it was
  // (#1083). Removing the wine takes its card, and this sheet, away; after a yes
  // that couldn't be carried out, the sheet closes and the message is on the cellar.
  const deleteButton = useRef<HTMLButtonElement>(null)
  const asking = useRef(false)
  async function askDelete() {
    if (asking.current) return
    asking.current = true
    const before = agreedCount()
    try {
      await onDelete()
    } finally {
      const kept = agreedCount() === before
      // After the key or tap that answered: that Escape is not for this sheet too.
      window.setTimeout(() => {
        asking.current = false
        if (kept) deleteButton.current?.focus({ preventScroll: true })
        else if (deleteButton.current) void closeSheet(true)
      })
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !asking.current) void closeSheet()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeSheet])

  const photos = wine.photos ?? []
  const tags = wine.tastingTags ?? []
  const prices = formatWinePriceSummary(wine)
  const pairings = getPairings(wine)

  const reference = lookupTaste(wine.varietal, wine.name, wine.type)
  const ownTaste = hasTaste(wine.taste)
  const isTypical = !ownTaste || wine.tasteSource === 'typical'

  return (
    <div
      className={`modal-backdrop wine-detail-backdrop${sheet.closingClass}`}
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && void sheet.close()}
    >
      <div
        ref={sheet.sheetRef}
        className="modal wine-detail-sheet"
        // Here, not in a class on <html>: taken off while the sheet is open, the
        // slide-up would start again (#1113). The stylesheet's slide-up also
        // outranks the exit, and a sheet on its way out must not share its
        // transition name with the next card tapped.
        style={{
          animation:
            sheet.closing === 'slide'
              ? 'sheet-slide-down var(--dur-base) var(--ease-out) forwards'
              : grown
                ? 'none'
                : undefined,
          viewTransitionName: sheet.closing ? 'none' : undefined,
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <span className="sheet-grabber" aria-hidden="true" {...sheet.dragHandleProps} />
        <header className="wine-detail-header" {...sheet.dragHandleProps}>
          <h2 id={titleId} className="wine-detail-name">
            {wine.name}
            {wine.vintage && <span className="wine-vintage"> {wine.vintage}</span>}
          </h2>
          <CloseButton onClick={() => void sheet.close()} />
        </header>

        <div className="wine-detail-body">
          {/* Under the pinned name, but scrolling with the rest: at large text a long name alone fills the header. */}
          {wine.winery && <p className="wine-detail-winery">{wine.winery}</p>}
          <p className="wine-detail-meta wine-detail-kind">
            <span className={`wine-type-dot ${wineTypePillClass(wine.type).replace('type-', 'dot-')}`} aria-hidden="true" />
            <span>{wineKind(wine)}</span>
          </p>

          <WineVerdict wine={wine} rank={rank} score={score} unrated={unrated} readOnly={readOnly} onEdit={onEdit} />

          {wine.notes && <p className="wine-notes">{wine.notes}</p>}
          {/* Not on an unrated wine: "Rate it" is the one thing to do there, and opens the same form. */}
          {!readOnly && !unrated && !wine.notes && (
            <div className="wine-detail-invite">
              <button type="button" onClick={() => onEdit('note')}>
                <IconPencil />
                Write a note
              </button>
              {photos.length === 0 && (
                <button type="button" onClick={() => onEdit('photos')}>
                  <IconCamera />
                  Add a photo
                </button>
              )}
            </div>
          )}
          <WinePhotoStrip photos={photos} part="rest" />

          {tags.length > 0 && onTagFilter && (
            <div className="wine-detail-tags">
              <p id={`${titleId}-tags`}>See your wines tagged</p>
              <div className="tasting-tags-display" role="group" aria-labelledby={`${titleId}-tags`}>
                {tags.map((id) => (
                  <button
                    type="button"
                    key={id}
                    className={`tasting-tag-pill${activeTagFilter === id ? ' active' : ''}`}
                    aria-pressed={activeTagFilter === id}
                    onClick={() => onTagFilter(id)}
                  >
                    {tastingTagLabel(id)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <dl className="wine-record">
            {wine.status !== 'wishlist' && (
              <Fact label="Tried">
                <TimesTried wine={wine} />
              </Fact>
            )}
            {wine.purchasedAt && (
              <Fact label="Where">
                <span className="wine-purchased">{wine.purchasedAt}</span>
              </Fact>
            )}
            {withFriendsLabel && <Fact label="With">{withFriendsLabel.replace(/^With /, '')}</Fact>}
            {prices && (
              <Fact label="Price">
                <span className="wine-price">{prices}</span>
              </Fact>
            )}
            {tags.length > 0 && !onTagFilter && <Fact label="Tags">{tags.map(tastingTagLabel).join(' · ')}</Fact>}
          </dl>

          <section className="wine-detail-taste">
            <h3>{isTypical ? typicalHeading(reference.basedOn) : `How it tasted to ${readOnly ? 'them' : 'you'}`}</h3>
            <TasteLines taste={ownTaste ? wine.taste : reference.taste} typical={isTypical} />
            {pairings.length > 0 && (
              <dl className="wine-record">
                <Fact label="Goes with">{pairings.join(' · ')}</Fact>
              </dl>
            )}
          </section>

          {!readOnly && (
            <div className="wine-detail-tools">
              <ShopForWine target={wine} wineName={wine.name} variant="row" />
              {/* Last, and away from everything else; deleting asks first. */}
              <button
                ref={deleteButton}
                type="button"
                className="wine-detail-row wine-detail-delete"
                onClick={() => void askDelete()}
                aria-label={`Delete ${wine.name}`}
              >
                <IconTrash />
                Delete
              </button>
            </div>
          )}
        </div>

        <footer className="wine-detail-footer">
          {readOnly
            ? onSaveToWishlist && (
                <button
                  type="button"
                  className="btn primary"
                  disabled={wishlistSaved || wishlistSaving}
                  onClick={onSaveToWishlist}
                >
                  <IconBookmark size={18} filled={wishlistSaved} />
                  {wishlistSaved ? 'Saved to try' : 'Save to try'}
                </button>
              )
            : onPourAgain && (
                // One red button a screen: on an unrated wine that is "Rate it".
                <button type="button" className={`btn ${unrated ? 'ghost' : 'primary'}`} onClick={onPourAgain}>
                  Had it again
                </button>
              )}
          {!readOnly && (
            <button type="button" className="icon-btn wine-detail-action wine-detail-edit" onClick={() => onEdit()}>
              <IconPencil size={20} />
              Edit
            </button>
          )}
          <ShareWineButton
            wine={wine}
            score={score}
            attribution={readOnly ? shareAttribution : undefined}
            className="wine-detail-action"
            labelled
          />
        </footer>
      </div>
    </div>
  )
}
