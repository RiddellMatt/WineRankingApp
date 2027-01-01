import { compositeScore } from '../lib/ranking'
import { formatScore, formatScoreOutOf, scoreTextStyle } from '../lib/scoreScale'
import { bottleTitle, ownWords } from '../lib/scoresTogether'
import type { RankingPreference, Wine } from '../types'
import { SaveToTry } from './FeedPost'
import { WineCard } from './WineCard'
import { WineRowText } from './WineRowText'

interface Props {
  wine: Wine
  /** 0 when it has no score. */
  rank: number
  rankingPreference: RankingPreference
  /** Their best bottle, set large. */
  lead?: boolean
  yourScore?: number
  inYourCellar?: boolean
  onSave?: () => void
  saved?: boolean
  saving?: boolean
  shareAttribution?: string
  withFriendsLabel?: string | null
}

/** A bottle in a friend's cellar: what they gave it, and where you stand with it. */
export function FriendWineRow({
  wine,
  rank,
  rankingPreference,
  lead = false,
  yourScore,
  inYourCellar = false,
  onSave,
  saved = false,
  saving = false,
  shareAttribution,
  withFriendsLabel,
}: Props) {
  const score = compositeScore(wine, rankingPreference)
  const toTry = wine.status === 'wishlist'
  const yours = yourScore != null || inYourCellar
  const save = yours ? undefined : onSave
  const title = bottleTitle(wine)
  const note = ownWords(wine)

  const you =
    yourScore != null ? (
      <span className="post-status">
        You <b className="score-text" style={scoreTextStyle(yourScore)}>{formatScore(yourScore)}</b>
      </span>
    ) : yours ? (
      <span className="post-status">In your cellar</span>
    ) : (
      save && <SaveToTry wineTitle={title} saved={saved} saving={saving} onSave={save} short={!lead} className={lead ? 'btn primary' : undefined} />
    )

  return (
    <WineCard
      wine={wine}
      rank={rank}
      rankingPreference={rankingPreference}
      onEdit={() => {}}
      onDelete={() => {}}
      readOnly
      shareAttribution={shareAttribution}
      onSaveToWishlist={save}
      wishlistSaved={saved}
      wishlistSaving={saving}
      withFriendsLabel={withFriendsLabel}
      row={{
        className: `cellar-row${lead ? ' is-lead' : ''}`,
        render: (openDetail) => (
          <>
            {!lead && !toTry && (
              <span className="cellar-row-rank" aria-label={rank > 0 ? `Rank ${rank}` : undefined}>
                {rank > 0 ? rank : ''}
              </span>
            )}
            <div
              className="cellar-row-open"
              role="button"
              tabIndex={0}
              aria-haspopup="dialog"
              onClick={openDetail}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                openDetail()
              }}
            >
              <WineRowText wine={wine} />
              {lead && note && <p className="post-note">“{note}”</p>}
            </div>
            <div className="cellar-row-side">
              {!lead && score > 0 && (
                <span className="cellar-row-score score-text" style={scoreTextStyle(score)} aria-label={`Rated ${formatScoreOutOf(score)}`}>
                  {formatScore(score)}
                </span>
              )}
              {!toTry && score <= 0 && <span className="post-status">Not rated</span>}
              {you}
            </div>
          </>
        ),
      }}
    />
  )
}
