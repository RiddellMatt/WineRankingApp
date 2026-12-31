import { useMemo, useState } from 'react'
import { Avatar } from './Avatar'
import type { FriendCellarSnapshot } from '../lib/explorerStats'
import type { FriendComparison } from '../lib/passportAtlas'
import {
  buildMonthlyChallengeFriends,
  CHALLENGE_COMPLETE_XP,
  challengeForMonth,
  computeMonthlyChallengeProgress,
  monthlyChallengeDetailLine,
  type MonthlyChallengeFriendRow,
} from '../lib/monthlyChallenges'
import type { Wine } from '../types'
import { ChallengeDots } from './PassportMarks'
import { IconChevron, IconShare } from './icons/UiIcons'

export type FriendsState = 'loading' | 'failed' | 'ready'

interface Props {
  wines: Wine[]
  friends: FriendCellarSnapshot[]
  friendsState: FriendsState
  onRetryFriends: () => void
  comparison: FriendComparison | null
  onShare?: () => void
  onViewCellar?: (friendId: string, friendName: string, avatarUrl?: string) => void
  viewerId: string
  /** Only for the avatar's letter. */
  viewerName: string
  viewerEmail?: string
  viewerAvatarUrl?: string
}

/** Friends listed before the rest are asked for. */
const FRIENDS_SHOWN = 4

function Standing({ row }: { row: MonthlyChallengeFriendRow }) {
  return (
    <span className="passport-standing-copy">
      <span className="passport-standing-name">{row.isYou ? 'You' : row.name}</span>
      <span className="passport-marks">
        <ChallengeDots count={row.current} of={row.target} />
        <span className="passport-standing-count">{row.complete ? 'Done' : `${row.current} of ${row.target}`}</span>
      </span>
    </span>
  )
}

export function MonthlyChallengeCard({
  wines,
  friends,
  friendsState,
  onRetryFriends,
  comparison,
  onShare,
  onViewCellar,
  viewerId,
  viewerName,
  viewerEmail,
  viewerAvatarUrl,
}: Props) {
  const now = useMemo(() => new Date(), [])
  const [allFriends, setAllFriends] = useState(false)
  const challenge = useMemo(() => challengeForMonth(now), [now])
  const progress = useMemo(() => computeMonthlyChallengeProgress(challenge, wines, now), [challenge, wines, now])
  const others = useMemo(
    () => buildMonthlyChallengeFriends(challenge, wines, friends, now).filter((row) => !row.isYou),
    [challenge, wines, friends, now],
  )

  const month = now.toLocaleDateString(undefined, { month: 'long' })
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
  })
  const shown = allFriends ? others : others.slice(0, FRIENDS_SHOWN)

  return (
    <section className="passport-section" aria-labelledby="monthly-challenge-title">
      <div className="passport-head">
        <h2 id="monthly-challenge-title">
          {month}’s challenge: {challenge.title}
        </h2>
        <p className="passport-note passport-rule">
          {progress.complete
            ? `${monthlyChallengeDetailLine(challenge)}. Done, and ${CHALLENGE_COMPLETE_XP} points earned.`
            : `${monthlyChallengeDetailLine(challenge)}. Worth ${CHALLENGE_COMPLETE_XP} points, until ${lastDay}.`}
        </p>
      </div>

      <div className="passport-standings">
        <div className="passport-standing is-you">
          <Avatar displayName={viewerName} email={viewerEmail} avatarUrl={viewerAvatarUrl} seed={viewerId} size="sm" />
          <Standing row={{ ...progress, id: 'you', name: 'You', isYou: true }} />
        </div>

        {friendsState === 'loading' && (
          <p className="passport-note" role="status">
            Loading friends…
          </p>
        )}
        {friendsState === 'failed' && (
          <div className="passport-friends-failed">
            <p className="passport-note">Couldn’t load your friends.</p>
            <button type="button" className="btn ghost" onClick={onRetryFriends}>
              Try again
            </button>
          </div>
        )}

        {shown.length > 0 && (
          <ul className="passport-friends">
            {shown.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="passport-standing"
                  aria-label={`${row.name}, ${row.complete ? 'done' : `${row.current} of ${row.target}`}. Open their cellar`}
                  onClick={() => onViewCellar?.(row.id, row.name, row.avatarUrl)}
                >
                  <Avatar displayName={row.name} avatarUrl={row.avatarUrl} seed={row.id} size="sm" />
                  <Standing row={row} />
                  <IconChevron size={18} />
                </button>
              </li>
            ))}
            {others.length > shown.length && (
              <li>
                <button type="button" className="passport-standing is-more" onClick={() => setAllFriends(true)}>
                  Show all {others.length} friends
                </button>
              </li>
            )}
          </ul>
        )}
      </div>

      {comparison && (
        <div className="passport-compare">
          <p>{comparison.line}</p>
          {onShare && (
            <button type="button" className="btn ghost" onClick={onShare}>
              <IconShare size={18} />
              Share
            </button>
          )}
        </div>
      )}
    </section>
  )
}
