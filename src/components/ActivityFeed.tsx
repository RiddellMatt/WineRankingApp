import type { MouseEvent, ReactNode } from 'react'
import { Avatar } from './Avatar'
import { ShareWineButton } from './ShareWineButton'
import {
  ACTIVITY_REACTIONS,
  type ReactionType,
} from '../lib/activityReactions'
import {
  activityEventLabel,
  actorLabel,
  formatActivityTime,
  milestoneHeadline,
  milestoneIcon,
  type ActivityEvent,
  wineActivitySubtitle,
  wineActivityTitle,
} from '../lib/activityFeed'
import { activityWithFriendsClause, viewerIsTagged } from '../lib/wineWithFriends'
import { compositeScore } from '../lib/ranking'
import { formatScore, formatScoreOutOf, scoreTextStyle } from '../lib/scoreScale'
import { isWishlist, wishlistIdentityKey } from '../lib/wishlist'
import { wineTypePillClass } from '../lib/wineTypePill'
import type { RankingPreference, Wine } from '../types'
import type { BadgeTier } from '../lib/badges'
import { BadgeMedal } from './BadgeMedal'
import { ReportControl } from './ReportSheet'
import { MilestoneGlyph } from './icons/MilestoneGlyph'
import { IconHeart } from './icons/UiIcons'

interface Props {
  events: ActivityEvent[]
  viewerId: string
  rankingPreference: RankingPreference
  loading?: boolean
  emptyHint: string
  /** Replaces the plain hint when the feed is empty, e.g. an invite card. */
  emptyContent?: ReactNode
  reactionsEnabled?: boolean
  onViewCellar: (
    friendId: string,
    friendName: string,
    avatarUrl?: string,
    focusWineId?: string,
  ) => void
  onSaveToWishlist?: (wine: Wine, friendName: string) => void | Promise<void>
  isWishlistSaved?: (wine: Pick<Wine, 'name' | 'winery' | 'vintage'>) => boolean
  /** Log a wine a friend tagged you on as one you tried. */
  onAddToCellar?: (wine: Wine) => void
  isInCellar?: (wine: Pick<Wine, 'name' | 'winery' | 'vintage'>) => boolean
  savingWishlistKey?: string | null
  onToggleReaction?: (event: ActivityEvent, reaction: ReactionType) => void | Promise<void>
  togglingReactionKey?: string | null
}

export function ActivityFeed({
  events,
  viewerId,
  rankingPreference,
  loading = false,
  emptyHint,
  emptyContent,
  reactionsEnabled = false,
  onViewCellar,
  onSaveToWishlist,
  isWishlistSaved,
  onAddToCellar,
  isInCellar,
  savingWishlistKey = null,
  onToggleReaction,
  togglingReactionKey = null,
}: Props) {
  if (loading && events.length === 0) {
    return (
      <>
        <p className="visually-hidden" role="status">
          Loading activity…
        </p>
        <ol className="activity-feed activity-skeleton" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <li className="activity-item activity-skeleton-item" key={row}>
              <span className="skeleton skeleton-avatar" />
              <span className="activity-skeleton-lines">
                <span className="skeleton skeleton-line" style={{ width: row === 1 ? '62%' : '80%' }} />
                <span className="skeleton skeleton-line skeleton-line-short" />
              </span>
            </li>
          ))}
        </ol>
      </>
    )
  }

  if (events.length === 0 && emptyContent) {
    return <>{emptyContent}</>
  }

  if (events.length === 0) {
    return (
      <section className="activity-empty">
        <span className="empty-icon" aria-hidden="true">
          <MilestoneGlyph icon="🥂" />
        </span>
        <p>{emptyHint}</p>
      </section>
    )
  }

  function renderReactions(
    event: ActivityEvent,
    reactions: ActivityEvent['reactions'],
    busy: boolean,
    groupLabel: string,
  ) {
    return (
      <div className="activity-reactions" role="group" aria-label={groupLabel}>
        {ACTIVITY_REACTIONS.map(({ type, emoji, label }) => {
          const count = reactions?.counts[type] ?? 0
          const active = reactions?.myReaction === type
          return (
            <button
              key={type}
              type="button"
              className={`activity-reaction-btn ${active ? 'active' : ''}`}
              disabled={busy}
              aria-pressed={active}
              aria-label={`${label}${count > 0 ? `, ${count}` : ''}`}
              title={label}
              onClick={() => onToggleReaction!(event, type)}
            >
              <span className="activity-reaction-emoji" aria-hidden="true">
                {emoji}
              </span>
              {count > 0 && <span className="activity-reaction-count">{count}</span>}
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <ol className="activity-feed">
      {events.map((event) => {
        const name = actorLabel(event.actor, viewerId)
        const isOwn = event.actor.id === viewerId
        const isMilestone = event.type === 'badge_unlock' || event.type === 'journey_complete'

        if (isMilestone) {
          const headline = milestoneHeadline(event)
          const milestoneDetail =
            event.type === 'badge_unlock'
              ? event.milestone?.badgeTitle ?? headline
              : headline
          const icon = milestoneIcon(event)
          const medalTier: BadgeTier =
            event.type === 'badge_unlock'
              ? ((event.milestone?.tier && event.milestone.tier !== 'locked'
                  ? event.milestone.tier
                  : 'bronze') as BadgeTier)
              : 'gold'
          const canReact =
            reactionsEnabled && !isOwn && Boolean(onToggleReaction)
          const reactions = event.reactions
          const reactionBusy = togglingReactionKey === event.id
          return (
            <li className="activity-item activity-milestone" key={event.id}>
              {icon && (
                <div className="activity-milestone-medal" aria-hidden="true">
                  <BadgeMedal
                    icon={icon}
                    tier={medalTier}
                    size="sm"
                    tierCaption={event.type === 'journey_complete' ? 'Done' : undefined}
                  />
                </div>
              )}
              <Avatar
                displayName={name}
                email={event.actor.email}
                avatarUrl={event.actor.avatarUrl}
                seed={event.actor.id}
                size="sm"
              />
              <div className="activity-body activity-body--milestone">
                <p className="activity-line">
                  <strong>{name}</strong> {activityEventLabel(event.type)}
                </p>
                {milestoneDetail && (
                  <p className="activity-sub activity-milestone-headline">{milestoneDetail}</p>
                )}
                <p className="activity-sub activity-sub-meta">{formatActivityTime(event.at)}</p>
              </div>
              {/* The footer spans the card, under the avatar too, so it stays one row on a small phone. */}
              <div className="activity-footer">
                {canReact &&
                  renderReactions(event, reactions, reactionBusy, 'React to this milestone')}
                {!isOwn && (
                  <div className="activity-actions">
                    <button
                      type="button"
                      className="activity-save-pill"
                      onClick={() =>
                        onViewCellar(
                          event.actor.id,
                          actorLabel(event.actor, viewerId),
                          event.actor.avatarUrl,
                        )
                      }
                    >
                      View cellar
                    </button>
                    <ReportControl targetUserId={event.actor.id} targetName={name} variant="icon" />
                  </div>
                )}
              </div>
            </li>
          )
        }

        const wine = event.wine!
        const title = wineActivityTitle(wine)
        const subtitle = wineActivitySubtitle(wine)
        const withFriends = activityWithFriendsClause(event.withFriends, viewerId)
        const score = compositeScore(wine, rankingPreference)
        const canSave =
          !isOwn &&
          event.type === 'logged' &&
          !isWishlist(wine) &&
          Boolean(onSaveToWishlist)
        const showScore = event.type === 'logged' && !isWishlist(wine) && score > 0
        const canShare = showScore
        const shareAttribution = isOwn ? undefined : `${name}'s pick`
        const saved = canSave && (isWishlistSaved?.(wine) ?? false)
        const saving = canSave && savingWishlistKey === wishlistIdentityKey(wine)
        const canAddToCellar =
          !isOwn && event.type === 'logged' && viewerIsTagged(event.withFriends, viewerId) && Boolean(onAddToCellar)
        const alreadyInCellar = canAddToCellar && (isInCellar?.(wine) ?? false)
        const canReact =
          reactionsEnabled && !isOwn && Boolean(onToggleReaction)
        const reactions = event.reactions
        const reactionBusy = togglingReactionKey === event.id

        function openFriendWine(focusWineId: string) {
          onViewCellar(
            event.actor.id,
            actorLabel(event.actor, viewerId),
            event.actor.avatarUrl,
            focusWineId,
          )
        }

        function onWineActivityClick(e: MouseEvent) {
          if (isOwn) return
          // The card itself has role="button", so only a control inside it counts.
          const control = (e.target as HTMLElement).closest('button, a, [role="button"]')
          if (control && control !== e.currentTarget) return
          openFriendWine(wine.id)
        }

        return (
          <li
            className={`activity-item${!isOwn ? ' activity-item-interactive' : ''}`}
            key={event.id}
            onClick={onWineActivityClick}
            onKeyDown={
              !isOwn
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openFriendWine(wine.id)
                    }
                  }
                : undefined
            }
            role={!isOwn ? 'button' : undefined}
            tabIndex={!isOwn ? 0 : undefined}
          >
            <Avatar
              displayName={name}
              email={event.actor.email}
              avatarUrl={event.actor.avatarUrl}
              seed={event.actor.id}
              size="sm"
            />
            <div className="activity-body">
              <div className="activity-head">
                <p className="activity-line">
                  <strong>{name}</strong> {activityEventLabel(event.type)}{' '}
                  <span className="activity-wine">{title.trim() || 'a wine'}</span>
                  {withFriends && <span className="activity-with-friends"> {withFriends}</span>}
                </p>
                {showScore && (
                  <span
                    className="activity-score score-text"
                    style={scoreTextStyle(score)}
                    aria-label={`Rated ${formatScoreOutOf(score)}`}
                  >
                    {formatScore(score)}
                    <small>/10</small>
                  </span>
                )}
              </div>
              <p className="activity-sub activity-sub-meta">
                {/* The wine's colour, as on Cellar cards, so the feed scans at a glance. */}
                {wine.type?.trim() && (
                  <span className="activity-sub-type">
                    <span
                      className={`wine-type-dot ${wineTypePillClass(wine.type).replace('type-', 'dot-')}`}
                      aria-hidden="true"
                    />
                    {wine.type}
                  </span>
                )}
                {subtitle && <span className="activity-sub-text">{subtitle}</span>}
                <span className="activity-sub-time">{formatActivityTime(event.at)}</span>
              </p>
            </div>
            {/* Reactions on the left; save, share and report on the right. The row
                spans the card, under the avatar too, so it stays one row on a small
                phone. The whole card opens the wine, so there is no separate link. */}
            <div className="activity-footer">
              {canReact && renderReactions(event, reactions, reactionBusy, 'React to this activity')}
              <div className="activity-actions">
                {canSave && (
                  <button
                    type="button"
                    className={`activity-save-pill ${saved ? 'saved' : ''}`}
                    disabled={saved || saving}
                    aria-label={saved ? 'Saved to try' : `Save to try, ${title.trim() || 'this wine'}`}
                    onClick={() => onSaveToWishlist!(wine, name)}
                  >
                    <IconHeart className="ui-icon activity-save-icon" size={14} filled={saved} />
                    {saved ? 'Saved' : saving ? 'Saving…' : 'Save'}
                  </button>
                )}
                {canAddToCellar && (
                  <button
                    type="button"
                    className={`activity-save-pill ${alreadyInCellar ? 'saved' : ''}`}
                    disabled={alreadyInCellar}
                    onClick={() => onAddToCellar!(wine)}
                  >
                    {alreadyInCellar ? 'In your cellar' : 'Add to cellar'}
                  </button>
                )}
                {canShare && (
                  <ShareWineButton wine={wine} score={score} attribution={shareAttribution} />
                )}
                {!isOwn && (
                  <ReportControl
                    targetUserId={event.actor.id}
                    targetName={name}
                    wineId={wine.id}
                    variant="icon"
                  />
                )}
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
