import { useState, type ReactNode } from 'react'
import { ACTIVITY_REACTIONS, type ReactionType } from '../lib/activityReactions'
import {
  activityEventLabel,
  formatActivityTime,
  milestoneHeadline,
  milestoneIcon,
  type ActivityEvent,
} from '../lib/activityFeed'
import type { BadgeTier } from '../lib/badges'
import { formatScore, formatScoreOutOf, scoreTextStyle } from '../lib/scoreScale'
import { bottleTitle, ownWords } from '../lib/scoresTogether'
import { activityWithFriendsClause } from '../lib/wineWithFriends'
import { Avatar } from './Avatar'
import { BadgeMedal } from './BadgeMedal'
import { IconBookmark } from './icons/UiIcons'
import { MoreMenu, type MoreAction } from './MoreMenu'
import { ScoreLine, type ScorePerson } from './ScoreLine'
import { WineFacts } from './WineFacts'

interface Props {
  event: ActivityEvent
  name: string
  viewer: ScorePerson
  viewerId: string
  /** Their score, or 0 when there is none to show. */
  score: number
  /** Where the bottle stands in their cellar. */
  place: string | null
  /** Your score for the same bottle. */
  yourScore?: number
  /** Saving it, or that you already have it. */
  status?: ReactNode
  more: MoreAction[]
  onOpen?: () => void
  onReact?: (reaction: ReactionType) => void
  reactionBusy: boolean
}

/** From here up a wine is one they loved, and it is set larger. */
const LOVED = 9

/** One post: how much they liked it, then the wine, then why. With your score too, the two meet on a line. */
export function FeedPost({
  event,
  name,
  viewer,
  viewerId,
  score,
  place,
  yourScore,
  status,
  more,
  onOpen,
  onReact,
  reactionBusy,
}: Props) {
  const wine = event.wine
  const title = wine ? bottleTitle(wine) || 'a wine' : milestoneHeadline(event)
  const withFriends = activityWithFriendsClause(event.withFriends, viewerId)
  const toTry = event.type === 'saved_to_try'
  const note = wine ? ownWords(wine) : ''
  const both = score > 0 && yourScore != null
  const weight = `${!wine ? ' is-milestone' : score >= LOVED ? ' is-loved' : score > 0 ? '' : ' is-quiet'}${both ? ' is-shared' : ''}`
  // Beside a single score the place has its own column. With two, the line has the numbers.
  const under = [withFriends, both && place].filter(Boolean).join(' · ')

  const text = (
    <>
      {!both && (
        <div className="post-mark">
          {score > 0 ? (
            <>
              <span className="post-score score-text" style={scoreTextStyle(score)} aria-label={`Rated ${formatScoreOutOf(score)}`}>
                {formatScore(score)}
              </span>
              {place && <span className="post-place">{place}</span>}
            </>
          ) : wine ? (
            toTry ? <IconBookmark size={24} /> : <span className="post-place">Not rated</span>
          ) : (
            <PostMedal event={event} />
          )}
        </div>
      )}
      <div className="post-text">
        <p className="post-line">
          <span className="post-time">{formatActivityTime(event.at)} </span>
          <Avatar displayName={name} avatarUrl={event.actor.avatarUrl} seed={event.actor.id} className="post-avatar" decorative />{' '}
          <strong>{name}</strong> {toTry ? 'wants to try' : activityEventLabel(event.type)}{' '}
          {title && <span className="post-title">{title}</span>}
        </p>
        {wine && <WineFacts wine={wine} />}
        {under && <p className="post-with">{under}</p>}
        {note && <p className="post-note">“{note}”</p>}
      </div>
      {both && <ScoreLine friend={{ ...event.actor, name }} theirs={score} viewer={viewer} yours={yourScore} />}
    </>
  )

  return (
    <li className={`activity-item post${weight}`}>
      {onOpen ? (
        <div
          className="post-open"
          role="button"
          tabIndex={0}
          onClick={onOpen}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            onOpen()
          }}
        >
          {text}
          {!wine && <span className="visually-hidden">. View cellar</span>}
        </div>
      ) : (
        <div className="post-open">{text}</div>
      )}
      {(status || onReact || more.length > 0) && (
        <div className="post-actions">
          {/* These wrap among themselves, so "…" keeps its place beside them. */}
          <div className="post-actions-main">
            {status}
            {onReact && <Reactions event={event} busy={reactionBusy} onReact={onReact} />}
          </div>
          {more.length > 0 && <MoreMenu label={`More, ${name}, ${title ?? 'this post'}`} actions={more} />}
        </div>
      )}
    </li>
  )
}

/** The words beside it name the tier, so the medal needs no ribbon. */
function PostMedal({ event }: { event: ActivityEvent }) {
  const icon = milestoneIcon(event)
  if (!icon) return null
  const earned = event.milestone?.tier
  const tier: BadgeTier = event.type === 'journey_complete' ? 'gold' : earned && earned !== 'locked' ? earned : 'bronze'
  return <BadgeMedal icon={icon} tier={tier} size="sm" ribbon={false} />
}

/** The reactions a post has, each one tap to join or take back. "React", then "Change", opens all three. */
function Reactions({ event, busy, onReact }: { event: ActivityEvent; busy: boolean; onReact: (reaction: ReactionType) => void }) {
  const [choosing, setChoosing] = useState(false)
  const mine = event.reactions?.myReaction ?? null
  const shown = ACTIVITY_REACTIONS.filter(({ type }) => choosing || (event.reactions?.counts[type] ?? 0) > 0)
  return (
    <div className="post-reactions" role="group" aria-label="Reactions">
      {shown.map(({ type, emoji, label }) => {
        const count = event.reactions?.counts[type] ?? 0
        return (
          <button
            key={type}
            type="button"
            className={`post-reaction${mine === type ? ' is-mine' : ''}`}
            disabled={busy}
            aria-pressed={mine === type}
            aria-label={`${label}${count > 0 ? `, ${count}` : ''}`}
            onClick={() => {
              setChoosing(false)
              onReact(type)
            }}
          >
            <span aria-hidden="true">{emoji}</span>
            {count > 0 && <span className="post-reaction-count">{count}</span>}
          </button>
        )
      })}
      {!choosing && (
        <button
          type="button"
          className="post-action"
          disabled={busy}
          aria-label={mine ? 'Change your reaction' : undefined}
          onClick={() => setChoosing(true)}
        >
          {mine ? 'Change' : 'React'}
        </button>
      )}
    </div>
  )
}

/** Save to try, Saving… or Saved, the same wherever Social offers a friend's wine. */
export function SaveToTry({
  wineTitle,
  saved,
  saving,
  onSave,
  short = false,
  className = 'post-action',
}: {
  wineTitle: string
  saved: boolean
  saving: boolean
  onSave: () => void
  /** "Save", where a column has no room for more. */
  short?: boolean
  className?: string
}) {
  if (saved) {
    return (
      <span className="post-status">
        <IconBookmark size={16} filled />
        {short ? 'Saved' : 'Saved to try'}
      </span>
    )
  }
  return (
    <button type="button" className={className} disabled={saving} aria-label={`Save to try, ${wineTitle}`} onClick={onSave}>
      <IconBookmark size={16} />
      {saving ? 'Saving…' : short ? 'Save' : 'Save to try'}
    </button>
  )
}
