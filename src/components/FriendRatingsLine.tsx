import { friendMatchLabel, friendRatingsLine, type FriendRatings } from '../lib/friendRatings'
import { scoreColor } from '../lib/scoreScale'

interface Props {
  ratings: FriendRatings | null
  compact?: boolean
}

/** "Sam rated this 9/10", with a tag saying how close the match is. */
export function FriendRatingsLine({ ratings, compact = false }: Props) {
  if (!ratings) return null
  return (
    <p className={`friend-ratings is-${ratings.level}${compact ? ' is-compact' : ''}`}>
      <span className="friend-ratings-tag">{friendMatchLabel(ratings.level)}</span>
      <span className="friend-ratings-text">{friendRatingsLine(ratings)}</span>
      <span
        className="friend-ratings-dot"
        aria-hidden="true"
        style={{ background: scoreColor(ratings.average) }}
      />
    </p>
  )
}
