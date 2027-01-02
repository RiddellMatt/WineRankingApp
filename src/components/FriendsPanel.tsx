import { track } from '../lib/analytics'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { postsAfterRefresh } from '../lib/pullToRefresh'
import { ActivityFeed } from './ActivityFeed'
import { Avatar } from './Avatar'
import { FeedInvite } from './FeedInvite'
import { InviteButtons } from './InviteButtons'
import { MoreMenu } from './MoreMenu'
import { IconChevron } from './icons/UiIcons'
import { PullRefreshIndicator } from './PullToRefresh'
import { usePullToRefresh } from './usePullToRefresh'
import {
  applyReactionToggle,
  attachReactionsToEvents,
  toggleActivityReaction,
  toggleMilestoneReaction,
  type ReactionType,
} from '../lib/activityReactions'
import {
  fetchFriendActivity,
  withoutOwnActivity,
  type ActivityEvent,
  type WineActivityEventType,
} from '../lib/activityFeed'
import { blockUser, listMyBlocks, unblockUser, type BlockedPerson } from '../lib/blocksDb'
import type { FriendsRead } from '../lib/friendCircle'
import type { FriendWine } from '../lib/friendRatings'
import { compareByRank, compositeScore } from '../lib/ranking'
import { formatScore, scoreTextStyle } from '../lib/scoreScale'
import { bothRated, bottleTitle, scoreFinder, sharedScores } from '../lib/scoresTogether'
import {
  acceptedFriendIds,
  messageLine,
  NO_FRIEND_LISTS,
  otherPersonId,
  postsByFriends,
  shownFriendships,
  withBlocked,
  withLists,
  withoutRequest,
  withUnblocked,
  type FriendLists,
} from '../lib/friendLists'
import {
  fetchFriendships,
  findProfileByEmail,
  friendDisplayLabel,
  friendRequestFailureMessage,
  removeFriendship,
  respondToRequest,
  sendFriendRequest,
  type Friendship,
} from '../lib/friendsDb'
import {
  forgetFriendRequestAddress,
  friendRequestAddresses,
  rememberFriendRequestAddress,
} from '../lib/friendRequestAddresses'
import { requestNotificationsRefresh } from '../lib/notificationsRefresh'
import { referralInviteUrl, shareReferralInvite } from '../lib/referrals'
import type { RankingPreference, Wine } from '../types'
import { askConfirm, dismissToast, failureMessage, showError } from '../lib/feedback'
import { LoadError } from './LoadError'
import type { ScorePerson } from './ScoreLine'

interface Props {
  userId: string
  rankingPreference: RankingPreference
  onViewCellar: (friendId: string, friendName: string, avatarUrl?: string) => void
  onSaveToWishlist?: (wine: Wine, friendName: string) => void | Promise<void>
  onAddToCellar?: (wine: Wine) => void
  isInCellar?: (wine: Wine) => boolean
  isWishlistSaved?: (wine: Pick<Wine, 'name' | 'winery' | 'vintage'>) => boolean
  savingWishlistKey?: string | null
  /** Your own cellar, to put your scores beside theirs. */
  viewerWines: Wine[]
  /** You, for the picture beside your score. */
  viewer: ScorePerson
  /** Your friends' tried wines, as the app last read them. */
  friendWines: FriendWine[]
  /** A friend list was read: how many friends, the read it came from, and the list. */
  onFriendshipsChanged: (friendCount: number, read: FriendsRead, rows: Friendship[]) => void
  /** Called before each friend list read, so an older answer can't undo a block (#738). */
  startFriendsRead: (userId: string) => FriendsRead
  /** The server accepted a block or removal. */
  onFriendGone: (userId: string, friendId: string) => void
  /** Blocked or removed on this phone, and when, numbered like reads. */
  goneFriends: ReadonlyMap<string, number>
  /** Hears each friend list the app reads, such as on return from the background. Returns how to stop. */
  onFriendList: (listener: (read: FriendsRead, rows: readonly Friendship[]) => void) => () => void
  requestedTab?: FriendsTab | null
  onRequestedTabHandled?: () => void
  inviteCode?: string
  qualifiedReferralCount?: number
  /** Changes when friendships changed elsewhere (a request answered from the bell). */
  refreshToken?: number
}

type FriendsTab = 'feed' | 'manage'

async function fetchVisibleActivity(ids: string[], viewerId: string): Promise<ActivityEvent[]> {
  const events = await fetchFriendActivity(ids, 30)
  const withReactions = await attachReactionsToEvents(events, viewerId)
  return withoutOwnActivity(withReactions, viewerId)
}

function FriendIdentity({
  friendship,
  userId,
  fallbackLabel,
  address,
  children,
}: {
  friendship: Friendship
  userId: string
  fallbackLabel?: string
  /** Only for requests you sent: what you typed, kept on this phone. */
  address?: string
  children?: ReactNode
}) {
  const name = friendDisplayLabel(friendship.friend, fallbackLabel ?? 'Someone')
  const friend = friendship.friend
  const otherId = otherPersonId(friendship, userId)

  return (
    <div className="friends-row-main">
      <Avatar
        displayName={name}
        avatarUrl={friend?.avatarUrl}
        seed={otherId}
        size="sm"
        decorative
      />
      <div className="friends-identity">
        <span className="friends-name">{name}</span>
        {address && <span className="friends-email">{address}</span>}
        {children}
      </div>
    </div>
  )
}

export function FriendsPanel({
  userId,
  rankingPreference,
  onViewCellar,
  onSaveToWishlist,
  onAddToCellar,
  isInCellar,
  isWishlistSaved,
  savingWishlistKey = null,
  viewerWines,
  viewer,
  friendWines,
  onFriendshipsChanged,
  startFriendsRead,
  onFriendGone,
  goneFriends,
  onFriendList,
  requestedTab = null,
  onRequestedTabHandled,
  inviteCode,
  qualifiedReferralCount = 0,
  refreshToken = 0,
}: Props) {
  const [tab, setTab] = useState<FriendsTab>('feed')
  const [lists, setListsState] = useState(NO_FRIEND_LISTS)
  const listsRef = useRef(lists)
  const setLists = useCallback((next: FriendLists) => {
    listsRef.current = next
    setListsState(next)
  }, [])
  const goneRef = useRef(goneFriends)
  goneRef.current = goneFriends
  const { blocked } = lists
  const friendshipsLoaded = lists.friendsAt > 0
  const friendships = useMemo(() => shownFriendships(lists, userId, goneFriends), [lists, userId, goneFriends])
  const [activity, setActivity] = useState<ActivityEvent[]>([])
  const [activityLoading, setActivityLoading] = useState(true)
  const [togglingReactionKey, setTogglingReactionKey] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const formErrorRef = useRef<HTMLParagraphElement>(null)
  /** The feed couldn't load and there's nothing older to show. */
  const [feedLoadFailed, setFeedLoadFailed] = useState(false)
  const [feedRetry, setFeedRetry] = useState(0)
  /** `requestId` is set while the line is about a request just sent. */
  const [info, setInfo] = useState<{ text: string; requestId?: string } | null>(null)
  /** A slow earlier action's success must not write over a newer one's message; a failure is always said. */
  const [takeLine] = useState(messageLine)
  const cancelFailed = useRef(false)
  const [inviteMessage, setInviteMessage] = useState('')
  // Copy link turns into "Copied" for a moment, then goes back.
  const [linkCopied, setLinkCopied] = useState(false)
  const linkCopiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (linkCopiedTimer.current) clearTimeout(linkCopiedTimer.current)
    },
    [],
  )
  const [busy, setBusy] = useState(false)
  const activityTicket = useRef(0)
  /** Set before a pull applies the same friend ids, so the effect does not fetch twice. */
  const suppressActivityKey = useRef<string | null>(null)
  /** Nobody asked for the friend list shown (a return to the app): the feed read after it shows no spinner or message. */
  const quietFeedRead = useRef(false)

  /** False when a newer friend list is already on screen. */
  const takeLists = useCallback(
    (read: FriendsRead, rows: Friendship[], blocks: BlockedPerson[], quiet = false) => {
      const newer = read.at > listsRef.current.friendsAt
      setLists(withLists(listsRef.current, read, rows, blocks))
      if (!newer) return false
      quietFeedRead.current = quiet
      onFriendshipsChanged(acceptedFriendIds(shownFriendships(listsRef.current, userId, goneRef.current), userId).length, read, rows)
      return true
    },
    [userId, onFriendshipsChanged, setLists],
  )

  useEffect(
    () =>
      onFriendList((read, rows) => {
        // This screen's own reads come back here too, and are already shown.
        if (read.userId !== userId || read.at <= listsRef.current.friendsAt) return
        quietFeedRead.current = true
        setLists(withLists(listsRef.current, read, rows))
      }),
    [onFriendList, userId, setLists],
  )

  const reload = useCallback(async (quiet = false) => {
    const read = startFriendsRead(userId)
    const [rows, blocks] = await Promise.all([fetchFriendships(userId), listMyBlocks()])
    takeLists(read, rows, blocks, quiet)
  }, [userId, startFriendsRead, takeLists])

  /** Blocked or removed for good: they leave now, even if the reload after it fails. */
  async function dropFriend(friendId: string, blockedPerson?: BlockedPerson) {
    quietFeedRead.current = false
    onFriendGone(userId, friendId)
    if (blockedPerson) setLists(withBlocked(listsRef.current, blockedPerson, startFriendsRead(userId).at))
    await reload().catch((e) => console.warn('Could not load friends', e))
  }

  const loadAsked = useRef('')
  useEffect(() => {
    const asked = `${userId}:${refreshToken}:${feedRetry}`
    // Runs again with nothing asked for when the app's callbacks change, as on return from the background.
    const quiet = loadAsked.current === asked
    loadAsked.current = asked
    reload(quiet)
      .then(() => {
        if (!quiet) setFeedLoadFailed(false)
      })
      .catch((e) => {
        console.warn('Could not load friends', e)
        if (quiet) return
        setFeedLoadFailed(true)
        setActivityLoading(false)
      })
  }, [reload, userId, refreshToken, feedRetry])

  useEffect(() => {
    if (!requestedTab) return
    setTab(requestedTab)
    onRequestedTabHandled?.()
  }, [requestedTab, onRequestedTabHandled])

  // A request answered since it was sent no longer needs its typed address.
  useEffect(() => {
    const answered = friendships.filter((f) => f.requesterId === userId && f.status !== 'pending')
    if (answered.length > 0) forgetFriendRequestAddress(userId, answered.map((f) => f.id))
  }, [friendships, userId])

  const friends = useMemo(
    () => friendships.filter((f) => f.status === 'accepted'),
    [friendships],
  )
  const friendIds = useMemo(() => acceptedFriendIds(friendships, userId), [friendships, userId])
  const posts = useMemo(() => postsByFriends(activity, friendIds), [activity, friendIds])
  /** The posts on screen. */
  const postsRef = useRef(posts)
  postsRef.current = posts
  const friendKey = useMemo(() => [...friendIds].sort().join(','), [friendIds])
  const friendIdsRef = useRef(friendIds)
  friendIdsRef.current = friendIds

  useEffect(() => {
    if (!friendshipsLoaded) return
    const effectKey = `${userId}:${friendKey}`
    if (suppressActivityKey.current === effectKey) {
      suppressActivityKey.current = null
      return
    }
    const ids = friendIdsRef.current
    const ticket = ++activityTicket.current
    let cancelled = false
    const quiet = quietFeedRead.current
    if (postsRef.current.length === 0 && ids.length > 0 && !quiet) setActivityLoading(true)
    void (async () => {
      try {
        const events = ids.length === 0 ? [] : await fetchVisibleActivity(ids, userId)
        if (cancelled || ticket !== activityTicket.current) return
        setActivity(postsAfterRefresh(postsRef.current, { ok: true, posts: events }))
        setFeedLoadFailed(false)
      } catch (e) {
        if (cancelled || ticket !== activityTicket.current) return
        console.warn('Could not load activity', e)
        if (postsRef.current.length === 0) setFeedLoadFailed(true)
        else if (!quiet) setError(failureMessage("Couldn't refresh the feed.", e))
        setActivity(postsAfterRefresh(postsRef.current, { ok: false }))
      } finally {
        if (!cancelled && ticket === activityTicket.current) setActivityLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [friendshipsLoaded, friendKey, userId, feedRetry])

  const refreshFeed = useCallback(async () => {
    const ticket = ++activityTicket.current
    setError('')
    const read = startFriendsRead(userId)
    try {
      const [rows, blocks] = await Promise.all([fetchFriendships(userId), listMyBlocks()])
      if (ticket !== activityTicket.current) return
      let ids = friendIdsRef.current
      if (takeLists(read, rows, blocks)) {
        ids = acceptedFriendIds(shownFriendships(listsRef.current, userId, goneRef.current), userId)
        suppressActivityKey.current = `${userId}:${[...ids].sort().join(',')}`
      }
      const events = ids.length === 0 ? [] : await fetchVisibleActivity(ids, userId)
      if (ticket !== activityTicket.current) return
      setActivity(postsAfterRefresh(postsRef.current, { ok: true, posts: events }))
      setActivityLoading(false)
      setFeedLoadFailed(false)
    } catch (e) {
      if (ticket !== activityTicket.current) return
      // Drop the suppress token so a later friend-list change still reloads.
      suppressActivityKey.current = null
      console.warn('Could not refresh the feed', e)
      if (postsRef.current.length === 0) setFeedLoadFailed(true)
      else setError(failureMessage("Couldn't refresh the feed.", e))
      setActivity(postsAfterRefresh(postsRef.current, { ok: false }))
      setActivityLoading(false)
    }
  }, [startFriendsRead, takeLists, userId])

  const pull = usePullToRefresh({
    enabled: tab === 'feed',
    onRefresh: refreshFeed,
  })

  const incoming = friendships.filter(
    (f) => f.status === 'pending' && f.addresseeId === userId,
  )
  const outgoing = friendships.filter(
    (f) => f.status === 'pending' && f.requesterId === userId,
  )

  const typedAddresses = outgoing.length > 0 ? friendRequestAddresses(userId) : {}

  const feedEmptyHint = !friendshipsLoaded
    ? 'Loading activity…'
    : friendIds.length === 0
      ? 'Add a friend to see activity here.'
      : 'No friend activity yet.'

  async function handleShareInvite() {
    if (!inviteCode) return
    setInviteMessage('')
    try {
      const result = await shareReferralInvite(inviteCode)
      setInviteMessage(result === 'copied' ? 'Invite link copied.' : '')
    } catch (e) {
      console.warn('Invite share failed', e)
      setInviteMessage("Couldn't open sharing. Try Copy link instead.")
    }
  }

  async function handleCopyInvite() {
    if (!inviteCode) return
    setInviteMessage('')
    try {
      await navigator.clipboard.writeText(referralInviteUrl(inviteCode))
      setLinkCopied(true)
      if (linkCopiedTimer.current) clearTimeout(linkCopiedTimer.current)
      linkCopiedTimer.current = setTimeout(() => setLinkCopied(false), 1600)
    } catch (e) {
      console.warn('Invite copy failed', e)
      setInviteMessage("Couldn't copy the link.")
    }
  }

  // The line under "Send request" can appear behind the tab bar.
  useEffect(() => {
    if (!error) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    formErrorRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
  }, [error])

  async function handleAddFriend() {
    const may = takeLine()
    setError('')
    setInfo(null)
    setBusy(true)
    try {
      const profile = await findProfileByEmail(email)
      if (!profile) {
        if (may('failure')) setError('No account found with that email.')
        return
      }
      const existing = friendships.find(
        (f) =>
          f.friend?.id === profile.id &&
          (f.status === 'pending' || f.status === 'accepted'),
      )
      if (existing) {
        if (may('failure')) setError('You already have a pending or active friendship with that person.')
        return
      }
      const requestId = await sendFriendRequest(profile.id)
      rememberFriendRequestAddress(userId, requestId, email, outgoing.map((f) => f.id))
      track({ name: 'friend_request_sent' })
      setEmail('')
      if (may('success')) setInfo({ text: `Friend request sent to ${profile.displayName}.`, requestId })
      await reload()
    } catch (e) {
      if (may('failure')) setError(friendRequestFailureMessage(e))
      console.warn('Friends action failed', e)
    } finally {
      setBusy(false)
    }
  }

  async function handleRespond(id: string, status: 'accepted' | 'declined') {
    const may = takeLine()
    setError('')
    try {
      await respondToRequest(id, status)
      if (status === 'accepted') {
        const friends = friendships.filter((f) => f.status === 'accepted').length + 1
        track({ name: 'friend_added', props: { friends } })
      }
      await reload()
    } catch (e) {
      if (may('failure')) setError(failureMessage("Couldn't answer the request.", e))
      console.warn('Friends action failed', e)
    }
  }

  async function handleRemove(id: string, friendId: string) {
    const ok = await askConfirm({
      title: 'Remove this friend?',
      message: 'You stop seeing each other\'s activity. You can add them again later.',
      confirmLabel: 'Remove friend',
      destructive: true,
    })
    if (!ok) return
    const may = takeLine()
    setError('')
    setInfo(null)
    try {
      await removeFriendship(id)
      await dropFriend(friendId)
    } catch (e) {
      if (may('failure')) setError(failureMessage("Couldn't remove this friend.", e))
      console.warn('Friends action failed', e)
    }
  }

  async function handleCancelRequest(id: string, name: string) {
    const ok = await askConfirm({
      title: `Cancel your request to ${name}?`,
      confirmLabel: 'Cancel request',
      cancelLabel: 'Keep request',
      destructive: true,
    })
    if (!ok) return
    const may = takeLine()
    // The last try's failure is about to stop being true.
    if (cancelFailed.current) dismissToast()
    cancelFailed.current = false
    try {
      await removeFriendship(id)
    } catch (e) {
      // A toast: the row tapped can be far below "Add a friend".
      cancelFailed.current = true
      showError(failureMessage("Couldn't cancel the request.", e), e)
      return
    }
    setLists(withoutRequest(listsRef.current, id, startFriendsRead(userId).at, userId, goneRef.current))
    forgetFriendRequestAddress(userId, [id])
    if (may('clear')) setError('')
    setInfo((line) => (line?.requestId === id ? null : line))
    await reload().catch((e) => console.warn('Could not load friends', e))
  }

  async function handleBlock(friendId: string, name: string, avatarUrl?: string) {
    const ok = await askConfirm({
      title: `Block ${name}?`,
      message: 'They disappear from your friends, feed, and notifications until you unblock them.',
      confirmLabel: 'Block',
      destructive: true,
    })
    if (!ok) return
    const may = takeLine()
    setError('')
    setInfo(null)
    try {
      await blockUser(friendId)
      requestNotificationsRefresh()
      await dropFriend(friendId, { id: friendId, displayName: name, avatarUrl, createdAt: new Date().toISOString() })
      if (may('success')) setInfo({ text: `${name} is blocked.` })
    } catch (e) {
      if (may('failure')) setError(failureMessage("Couldn't block this person.", e))
      console.warn('Friends action failed', e)
    }
  }

  async function handleUnblock(person: BlockedPerson) {
    const may = takeLine()
    setError('')
    setInfo(null)
    try {
      await unblockUser(person.id)
    } catch (e) {
      if (may('failure')) setError(failureMessage("Couldn't unblock this person.", e))
      console.warn('Friends action failed', e)
      return
    }
    // Done, even if the reload after it fails. The next friend list brings back their row and rating.
    requestNotificationsRefresh()
    setLists(withUnblocked(listsRef.current, person.id, startFriendsRead(userId).at))
    if (may('success')) setInfo({ text: `${person.displayName} is unblocked.` })
    await reload().catch((e) => console.warn('Could not load friends', e))
  }

  async function handleToggleReaction(event: ActivityEvent, reaction: ReactionType) {
    const isMilestone =
      event.type === 'badge_unlock' || event.type === 'journey_complete'
    if (!event.wine && !isMilestone) return
    setError('')
    const previous = activity
    setTogglingReactionKey(event.id)
    setActivity(applyReactionToggle(activity, event.id, reaction))
    try {
      if (isMilestone) {
        await toggleMilestoneReaction({
          targetUserId: event.actor.id,
          milestoneEventId: event.id,
          reaction,
          currentReaction: event.reactions?.myReaction ?? null,
        })
      } else {
        await toggleActivityReaction({
          targetUserId: event.actor.id,
          wineId: event.wine!.id,
          eventType: event.type as WineActivityEventType,
          reaction,
          currentReaction: event.reactions?.myReaction ?? null,
        })
      }
      requestNotificationsRefresh()
    } catch (e) {
      setActivity(previous)
      setError(failureMessage("Couldn't save your reaction.", e))
      console.warn('Friends action failed', e)
    } finally {
      setTogglingReactionKey(null)
    }
  }

  /** What each friend's row says: their best bottle, and how many you have both rated. */
  const cellarsByFriend = useMemo(() => {
    const yourScoreFor = scoreFinder(viewerWines, rankingPreference)
    const byFriend = new Map<string, Wine[]>()
    for (const { friendId, wine } of friendWines) byFriend.set(friendId, [...(byFriend.get(friendId) ?? []), wine])
    return new Map(
      [...byFriend].map(([id, wines]) => {
        const [best] = wines
          .filter((wine) => compositeScore(wine, rankingPreference) > 0)
          .sort((a, b) => compareByRank(a, b, rankingPreference))
        return [id, { best, shared: sharedScores(wines, yourScoreFor, rankingPreference).length }]
      }),
    )
  }, [friendWines, viewerWines, rankingPreference])

  const inviteButtons = (label: string) => (
    <InviteButtons
      label={label}
      code={inviteCode}
      copied={linkCopied}
      message={inviteMessage}
      onShare={() => void handleShareInvite()}
      onCopy={() => void handleCopyInvite()}
    />
  )

  return (
    <div className="friends-panel">
      <section className="friends-tabs" aria-label="Friends views">
        <button
          type="button"
          className={`friends-tab ${tab === 'feed' ? 'active' : ''}`}
          onClick={() => setTab('feed')}
        >
          Feed
        </button>
        <button
          type="button"
          className={`friends-tab ${tab === 'manage' ? 'active' : ''}`}
          onClick={() => setTab('manage')}
        >
          Friends
          {incoming.length > 0 && (
            <span className="friends-tab-badge">{incoming.length}</span>
          )}
        </button>
      </section>

      {tab === 'feed' ? (
        <section className="friends-section" aria-busy={pull.refreshing}>
          <PullRefreshIndicator
            offset={pull.offset}
            refreshing={pull.refreshing}
            pulling={pull.pulling}
            ready={pull.ready}
          />
          {/* The Feed tab already says what this is; the heading stays for screen readers. */}
          <h2 className="visually-hidden">Recent activity</h2>
          {feedLoadFailed && posts.length === 0 ? (
            <LoadError
              className="feed-load-error"
              message={failureMessage("Couldn't load your feed.", null)}
              onRetry={() => {
                setFeedLoadFailed(false)
                setActivityLoading(true)
                setFeedRetry((n) => n + 1)
              }}
            />
          ) : (
          <ActivityFeed
            events={posts}
            viewerId={userId}
            viewer={viewer}
            rankingPreference={rankingPreference}
            loading={activityLoading || !friendshipsLoaded}
            emptyHint={feedEmptyHint}
            emptyContent={
              friendshipsLoaded && friendIds.length === 0 ? (
                <FeedInvite
                  wines={viewerWines}
                  viewer={viewer}
                  rankingPreference={rankingPreference}
                  actions={inviteButtons('Invite friends')}
                  onAddByEmail={() => setTab('manage')}
                />
              ) : undefined
            }
            reactionsEnabled={friendIds.length > 0}
            onViewCellar={onViewCellar}
            onSaveToWishlist={onSaveToWishlist}
            onAddToCellar={onAddToCellar}
            isInCellar={isInCellar}
            isWishlistSaved={isWishlistSaved}
            savingWishlistKey={savingWishlistKey}
            viewerWines={viewerWines}
            friendWines={friendWines}
            onToggleReaction={handleToggleReaction}
            togglingReactionKey={togglingReactionKey}
          />
          )}
        </section>
      ) : (
        <>
          {incoming.length > 0 && (
            <section className="friends-section">
              <h3>Requests for you</h3>
              <ul className="friends-list">
                {incoming.map((f) => (
                  <li className="friends-row" key={f.id}>
                    <FriendIdentity friendship={f} userId={userId} />
                    <div className="friends-row-actions">
                      <button
                        className="btn small friends-accept"
                        onClick={() => handleRespond(f.id, 'accepted')}
                      >
                        Accept
                      </button>
                      <button
                        className="btn ghost small"
                        onClick={() => handleRespond(f.id, 'declined')}
                      >
                        Decline
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {outgoing.length > 0 && (
            <section className="friends-section">
              <h3>Pending sent</h3>
              <ul className="friends-list">
                {outgoing.map((f) => (
                  <li className="friends-row" key={f.id}>
                    <FriendIdentity friendship={f} userId={userId} fallbackLabel="Pending" address={typedAddresses[f.id]} />
                    <button
                      className="btn ghost small"
                      onClick={() => handleCancelRequest(f.id, friendDisplayLabel(f.friend, 'this person'))}
                    >
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {friends.length > 0 && (
            <section className="friends-section">
              <h3>Your friends</h3>
              <ul className="friends-list">
                {friends.map((f) => {
                  const name = friendDisplayLabel(f.friend, 'Friend')
                  const friendId = otherPersonId(f, userId)
                  const { best, shared = 0 } = cellarsByFriend.get(friendId) ?? {}
                  const score = best ? compositeScore(best, rankingPreference) : 0
                  return (
                    <li className="friends-row is-friend" key={f.id}>
                      <button
                        type="button"
                        className="friends-open"
                        onClick={() => onViewCellar(friendId, name, f.friend?.avatarUrl)}
                      >
                        <FriendIdentity friendship={f} userId={userId} fallbackLabel="Friend">
                          <span className="visually-hidden">. View cellar. </span>
                          {best ? (
                            // The score stands against the wine's name, under words that say whose favourite it is.
                            <span className="friends-best">
                              <span className="friends-best-label">Their number one </span>
                              <span className="friends-best-wine">
                                <b className="score-text" style={scoreTextStyle(score)}>
                                  {formatScore(score)}
                                </b>
                                <span className="visually-hidden"> out of 10, </span>
                                <span>{bottleTitle(best)}</span>
                              </span>
                            </span>
                          ) : (
                            <span className="friends-best" aria-hidden="true">
                              View cellar
                            </span>
                          )}
                          {shared > 0 && <span className="friends-shared">{bothRated(shared)}</span>}
                        </FriendIdentity>
                        <IconChevron size={18} />
                      </button>
                      <MoreMenu
                        label={`Remove or block ${name}`}
                        actions={[
                          { label: 'Remove friend', onSelect: () => void handleRemove(f.id, friendId) },
                          {
                            label: `Block ${name}`,
                            onSelect: () => void handleBlock(friendId, name, f.friend?.avatarUrl),
                            destructive: true,
                          },
                        ]}
                      />
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section className="friends-invite">
            <h3>Invite a friend</h3>
            <p className="friends-hint">
              Share your link. It fills in your code. After they rate a wine, they get extra menu
              scans. You get a month of Pro when they subscribe.
            </p>
            {inviteCode ? (
              <p className="friends-invite-line">
                Your code <span className="friends-invite-code">{inviteCode}</span>
              </p>
            ) : (
              <p className="friends-hint">Your invite code will show here once your profile loads.</p>
            )}
            {inviteCode && qualifiedReferralCount > 0 && (
              <p className="friends-hint">
                {qualifiedReferralCount === 1
                  ? '1 friend has joined with your invite.'
                  : `${qualifiedReferralCount} friends have joined with your invite.`}
              </p>
            )}
            {inviteButtons('Share invite')}
          </section>

          <section className="friends-add">
            <h3>Add a friend</h3>
            <p className="friends-hint">Invite with their Decanti sign-in email.</p>
            <div className="friends-add-row" data-unsaved={email.trim() ? '' : undefined}>
              <input
                type="email"
                aria-label="Their Decanti sign-in email"
                placeholder="friend@example.com"
                value={email}
                enterKeyHint="send"
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddFriend()
                  }
                }}
              />
              <button
                className="btn ghost"
                disabled={busy || !email.trim()}
                onClick={handleAddFriend}
              >
                Send request
              </button>
            </div>
            {info && <p className="auth-info">{info.text}</p>}
            {error && (
              <p className="form-error" ref={formErrorRef}>
                {error}
              </p>
            )}
          </section>

          {blocked.length > 0 && (
            <section className="friends-section">
              <h3>Blocked</h3>
              <ul className="friends-list">
                {blocked.map((person) => (
                  <li className="friends-row" key={person.id}>
                    <div className="friends-row-main">
                      <Avatar
                        displayName={person.displayName}
                        avatarUrl={person.avatarUrl}
                        seed={person.id}
                        size="sm"
                      />
                      <div className="friends-identity">
                        <span className="friends-name">{person.displayName}</span>
                      </div>
                    </div>
                    <button className="btn ghost small" onClick={() => void handleUnblock(person)}>
                      Unblock
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === 'feed' && error && <p className="form-error">{error}</p>}
    </div>
  )
}
