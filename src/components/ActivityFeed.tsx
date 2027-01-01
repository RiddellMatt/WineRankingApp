import { useMemo, useState, type ReactNode } from 'react'
import type { ReactionType } from '../lib/activityReactions'
import { actorLabel, type ActivityEvent } from '../lib/activityFeed'
import type { FriendWine } from '../lib/friendRatings'
import { compositeScore } from '../lib/ranking'
import { snapScore } from '../lib/scoreScale'
import { openedRuns } from '../lib/openedRuns'
import { asShown, bottleTitle, DISAGREES, foldRuns, placeLabel, placesInCellar, possessive, scoreFinder, type Place } from '../lib/scoresTogether'
import type { ShareWineCardInput } from '../lib/shareWineCard'
import { isWishlist, wishlistIdentityKey } from '../lib/wishlist'
import { viewerIsTagged } from '../lib/wineWithFriends'
import type { RankingPreference, Wine } from '../types'
import { FeedPost, SaveToTry } from './FeedPost'
import { MilestoneGlyph } from './icons/MilestoneGlyph'
import type { MoreAction } from './MoreMenu'
import { ReportSheet } from './ReportSheet'
import type { ScorePerson } from './ScoreLine'
import { ShareWineCardSheet } from './ShareWineCardSheet'

interface Props {
  events: ActivityEvent[]
  viewerId: string
  /** You, for the picture beside your score. */
  viewer: ScorePerson
  rankingPreference: RankingPreference
  loading?: boolean
  emptyHint: string
  /** Replaces the plain hint when the feed is empty, e.g. an invite. */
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
  isInCellar?: (wine: Wine) => boolean
  savingWishlistKey?: string | null
  onToggleReaction?: (event: ActivityEvent, reaction: ReactionType) => void | Promise<void>
  togglingReactionKey?: string | null
  /** Your own cellar, to put your score beside theirs. */
  viewerWines?: Wine[]
  /** Your friends' tried wines, for a bottle's place in the cellar it came from. */
  friendWines?: FriendWine[]
}

const NONE: never[] = []

export function ActivityFeed({
  events: given,
  viewerId,
  viewer,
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
  viewerWines = NONE,
  friendWines = NONE,
}: Props) {
  // Kept while the app is open, so Back from a friend's cellar finds them as they were.
  const [openRuns, setOpenRuns] = useState<ReadonlySet<string>>(() => openedRuns(viewerId))
  const [sharing, setSharing] = useState<ShareWineCardInput | null>(null)
  const [reporting, setReporting] = useState<{ id: string; name: string; wineId?: string } | null>(null)

  const events = useMemo(
    () => given.map((event) => (event.wine && event.actor.id !== viewerId ? { ...event, wine: asShown(event.wine) } : event)),
    [given, viewerId],
  )
  const yourScoreFor = useMemo(() => scoreFinder(viewerWines, rankingPreference), [viewerWines, rankingPreference])
  const places = useMemo(() => cellarPlaces(friendWines, events, rankingPreference), [friendWines, events, rankingPreference])
  const scoresOn = (event: ActivityEvent) => {
    const { wine } = event
    const logged = wine && event.type === 'logged' && !isWishlist(wine)
    return {
      score: logged ? snapScore(compositeScore(wine, rankingPreference)) : 0,
      yourScore: logged && event.actor.id !== viewerId ? yourScoreFor(wine) : undefined,
    }
  }
  // These never wait behind "Show more": what a notification can be about (a wine you are tagged in, a
  // badge, a journey), since a push opens the feed without saying which post; and a wine the two of you disagree on.
  const runs = foldRuns(events, (event) => {
    if (!event.wine || viewerIsTagged(event.withFriends, viewerId)) return true
    const { score, yourScore } = scoresOn(event)
    return score > 0 && yourScore != null && Math.abs(score - yourScore) >= DISAGREES
  })

  if (loading && events.length === 0) {
    return (
      <>
        <p className="visually-hidden" role="status">
          Loading activity…
        </p>
        <ol className="activity-feed" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <li className="activity-item post post-skeleton" key={row}>
              <span className="skeleton post-skeleton-score" />
              <span className="activity-skeleton-lines">
                <span className="skeleton skeleton-line skeleton-line-short" />
                <span className="skeleton skeleton-line" style={{ width: row === 1 ? '62%' : '80%' }} />
                <span className="skeleton skeleton-line" style={{ width: '50%' }} />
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

  function renderPost(event: ActivityEvent) {
    const name = actorLabel(event.actor, viewerId)
    const isOwn = event.actor.id === viewerId
    const { wine } = event
    const report: MoreAction = {
      label: `Report ${name}`,
      onSelect: () => setReporting({ id: event.actor.id, name, wineId: wine?.id }),
    }
    const shared = {
      event,
      name,
      viewer,
      viewerId,
      onReact:
        reactionsEnabled && !isOwn && onToggleReaction
          ? (reaction: ReactionType) => void onToggleReaction(event, reaction)
          : undefined,
      reactionBusy: togglingReactionKey === event.id,
    }
    const open = (wineId?: string) => onViewCellar(event.actor.id, name, event.actor.avatarUrl, wineId)

    if (!wine) {
      return (
        <FeedPost
          key={event.id}
          {...shared}
          score={0}
          place={null}
          more={isOwn ? [] : [{ label: 'View cellar', onSelect: () => open() }, report]}
          onOpen={isOwn ? undefined : () => open()}
        />
      )
    }

    const { score, yourScore } = scoresOn(event)
    const logged = event.type === 'logged' && !isWishlist(wine)
    const yours = !isOwn && (yourScore != null || (isInCellar?.(wine) ?? false))
    const share: MoreAction = {
      label: 'Share wine card',
      onSelect: () => setSharing({ wine, score, attribution: isOwn ? undefined : `${possessive(name)} pick` }),
    }
    const title = bottleTitle(wine) || 'this wine'
    const canAdd = !isOwn && !yours && logged && onAddToCellar && viewerIsTagged(event.withFriends, viewerId)
    // With both scores on the post, "In your cellar" is already said.
    const owned = yours && yourScore == null
    const status = !isOwn && (
      <>
        {owned && <span className="post-status">In your cellar</span>}
        {onSaveToWishlist && (
          <SaveToTry
            wineTitle={title}
            saved={isWishlistSaved?.(wine) ?? false}
            saving={savingWishlistKey === wishlistIdentityKey(wine)}
            onSave={() => void onSaveToWishlist(wine, name)}
            short={Boolean(canAdd || owned)}
          />
        )}
        {canAdd && (
          <button type="button" className="post-action" onClick={() => onAddToCellar(wine)}>
            Add to cellar
          </button>
        )}
      </>
    )

    return (
      <FeedPost
        key={event.id}
        {...shared}
        score={score}
        place={placeLabel(places.get(wine.id))}
        yourScore={yourScore}
        status={status}
        more={[...(score > 0 ? [share] : []), ...(isOwn ? [] : [report])]}
        onOpen={isOwn ? undefined : () => open(wine.id)}
      />
    )
  }

  return (
    <>
      <ol className="activity-feed">
        {runs.flatMap((run) => {
          const isOpen = openRuns.has(run.id)
          return [
            ...run.events.filter((event) => isOpen || !run.folded.has(event)).map(renderPost),
            !isOpen && run.folded.size > 0 && (
              <li className="post-fold" key={`${run.id}-more`}>
                <button type="button" onClick={() => setOpenRuns(openedRuns(viewerId, run.id))}>
                  Show {run.folded.size} more from {actorLabel(run.events[0]!.actor, viewerId)}
                </button>
              </li>
            ),
          ]
        })}
      </ol>
      {sharing && <ShareWineCardSheet open input={sharing} onClose={() => setSharing(null)} />}
      {reporting && (
        <ReportSheet
          targetUserId={reporting.id}
          targetName={reporting.name}
          wineId={reporting.wineId}
          onClose={() => setReporting(null)}
        />
      )}
    </>
  )
}

/** Places need a friend's whole cellar. A post newer than the last read of it joins in. */
function cellarPlaces(friendWines: FriendWine[], events: ActivityEvent[], preference: RankingPreference): Map<string, Place> {
  const cellars = new Map<string, Map<string, Wine>>()
  for (const { friendId, wine } of friendWines) {
    const cellar = cellars.get(friendId)
    if (cellar) cellar.set(wine.id, wine)
    else cellars.set(friendId, new Map([[wine.id, wine]]))
  }
  for (const { actor, wine } of events) {
    if (wine) cellars.get(actor.id)?.set(wine.id, wine)
  }
  return new Map([...cellars.values()].flatMap((cellar) => [...placesInCellar([...cellar.values()], preference)]))
}
