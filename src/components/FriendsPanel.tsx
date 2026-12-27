import { track } from '../lib/analytics'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { postsAfterRefresh } from '../lib/pullToRefresh'
import { ActivityFeed } from './ActivityFeed'
import { Avatar } from './Avatar'
import { IconCheck } from './icons/UiIcons'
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

interface Props {
  userId: string
  rankingPreference: RankingPreference
  onViewCellar: (friendId: string, friendName: string, avatarUrl?: string) => void
  onSaveToWishlist?: (wine: Wine, friendName: string) => void | Promise<void>
  onAddToCellar?: (wine: Wine) => void
  isInCellar?: (wine: Pick<Wine, 'name' | 'winery' | 'vintage'>) => boolean
  isWishlistSaved?: (wine: Pick<Wine, 'name' | 'winery' | 'vintage'>) => boolean
  savingWishlistKey?: string | null
  /** A friend list was read: how many friends, the read it came from, and the list. */
  onFriendshipsChanged: (friendCount: number, read: FriendsRead, rows: Friendship[]) => void
  /** Called before each friend list read, so an older answer can't undo a block (#738). */
  startFriendsRead: (userId: string) => FriendsRead
  /** The server accepted a block or removal. */
  onFriendGone: (userId: string, friendId: string) => void
  requestedTab?: FriendsTab | null
  onRequestedTabHandled?: () => void
  inviteCode?: string
  qualifiedReferralCount?: number
  /** Changes when friendships changed elsewhere (a request answered from the bell). */
  refreshToken?: number
}

type FriendsTab = 'feed' | 'manage'

function acceptedFriendIds(rows: Friendship[], userId: string): string[] {
  return rows
    .filter((f) => f.status === 'accepted')
    .map((f) => f.friend?.id ?? (f.requesterId === userId ? f.addresseeId : f.requesterId))
}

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
}: {
  friendship: Friendship
  userId: string
  fallbackLabel?: string
  /** Only for requests you sent: what you typed, kept on this phone. */
  address?: string
}) {
  const name = friendDisplayLabel(friendship.friend, fallbackLabel ?? 'Someone')
  const friend = friendship.friend
  const otherId =
    friend?.id ??
    (friendship.requesterId === userId ? friendship.addresseeId : friendship.requesterId)

  return (
    <div className="friends-row-main">
      <Avatar
        displayName={name}
        avatarUrl={friend?.avatarUrl}
        seed={otherId}
        size="sm"
      />
      <div className="friends-identity">
        <span className="friends-name">{name}</span>
        {address && <span className="friends-email">{address}</span>}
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
  onFriendshipsChanged,
  startFriendsRead,
  onFriendGone,
  requestedTab = null,
  onRequestedTabHandled,
  inviteCode,
  qualifiedReferralCount = 0,
  refreshToken = 0,
}: Props) {
  const [tab, setTab] = useState<FriendsTab>('feed')
  const [friendships, setFriendships] = useState<Friendship[]>([])
  const [blocked, setBlocked] = useState<BlockedPerson[]>([])
  const [friendshipsLoaded, setFriendshipsLoaded] = useState(false)
  const [activity, setActivity] = useState<ActivityEvent[]>([])
  const [activityLoading, setActivityLoading] = useState(true)
  const [togglingReactionKey, setTogglingReactionKey] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  /** The feed couldn't load and there's nothing older to show. */
  const [feedLoadFailed, setFeedLoadFailed] = useState(false)
  const [feedRetry, setFeedRetry] = useState(0)
  /** `requestId` is set while the line is about a request just sent. */
  const [info, setInfo] = useState<{ text: string; requestId?: string } | null>(null)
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
  const activityRef = useRef(activity)
  const activityTicket = useRef(0)
  /** Set before a pull applies the same friend ids, so the effect does not fetch twice. */
  const suppressActivityKey = useRef<string | null>(null)
  activityRef.current = activity

  /** The start of the newest read shown, or of the last block or removal. */
  const listAt = useRef(0)
  /** False when something newer is already on screen. */
  const takeLists = useCallback(
    (read: FriendsRead, rows: Friendship[], blocks: BlockedPerson[]) => {
      if (read.at < listAt.current) return false
      listAt.current = read.at
      setFriendships(rows)
      setBlocked(blocks)
      onFriendshipsChanged(acceptedFriendIds(rows, userId).length, read, rows)
      setFriendshipsLoaded(true)
      return true
    },
    [userId, onFriendshipsChanged],
  )

  const reload = useCallback(async () => {
    const read = startFriendsRead(userId)
    const [rows, blocks] = await Promise.all([fetchFriendships(userId), listMyBlocks()])
    takeLists(read, rows, blocks)
  }, [userId, startFriendsRead, takeLists])

  /** Blocked or removed for good: they leave now, even if the reload after it fails. */
  async function dropFriend(friendId: string, blockedPerson?: BlockedPerson) {
    onFriendGone(userId, friendId)
    listAt.current = startFriendsRead(userId).at
    setFriendships((rows) => rows.filter((f) => f.requesterId !== friendId && f.addresseeId !== friendId))
    if (blockedPerson) setBlocked((people) => [blockedPerson, ...people.filter((p) => p.id !== friendId)])
    await reload().catch((e) => console.warn('Could not load friends', e))
  }

  useEffect(() => {
    reload()
      .then(() => setFeedLoadFailed(false))
      .catch((e) => {
        console.warn('Could not load friends', e)
        setFeedLoadFailed(true)
        setActivityLoading(false)
      })
  }, [reload, refreshToken, feedRetry])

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
  const friendIds = useMemo(
    () =>
      friends.map(
        (f) => f.friend?.id ?? (f.requesterId === userId ? f.addresseeId : f.requesterId),
      ),
    [friends, userId],
  )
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
    if (activityRef.current.length === 0) setActivityLoading(true)
    void (async () => {
      try {
        const events = ids.length === 0 ? [] : await fetchVisibleActivity(ids, userId)
        if (cancelled || ticket !== activityTicket.current) return
        setActivity(postsAfterRefresh(activityRef.current, { ok: true, posts: events }))
        setFeedLoadFailed(false)
      } catch (e) {
        if (cancelled || ticket !== activityTicket.current) return
        console.warn('Could not load activity', e)
        if (activityRef.current.length === 0) setFeedLoadFailed(true)
        else setError(failureMessage("Couldn't refresh the feed.", e))
        setActivity(postsAfterRefresh(activityRef.current, { ok: false }))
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
        ids = acceptedFriendIds(rows, userId)
        suppressActivityKey.current = `${userId}:${[...ids].sort().join(',')}`
      }
      const events = ids.length === 0 ? [] : await fetchVisibleActivity(ids, userId)
      if (ticket !== activityTicket.current) return
      setActivity(postsAfterRefresh(activityRef.current, { ok: true, posts: events }))
      setActivityLoading(false)
      setFeedLoadFailed(false)
    } catch (e) {
      if (ticket !== activityTicket.current) return
      // Drop the suppress token so a later friend-list change still reloads.
      suppressActivityKey.current = null
      console.warn('Could not refresh the feed', e)
      if (activityRef.current.length === 0) setFeedLoadFailed(true)
      else setError(failureMessage("Couldn't refresh the feed.", e))
      setActivity(postsAfterRefresh(activityRef.current, { ok: false }))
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

  async function handleAddFriend() {
    setError('')
    setInfo(null)
    setBusy(true)
    try {
      const profile = await findProfileByEmail(email)
      if (!profile) {
        setError('No account found with that email.')
        return
      }
      const existing = friendships.find(
        (f) =>
          f.friend?.id === profile.id &&
          (f.status === 'pending' || f.status === 'accepted'),
      )
      if (existing) {
        setError('You already have a pending or active friendship with that person.')
        return
      }
      const requestId = await sendFriendRequest(profile.id)
      rememberFriendRequestAddress(userId, requestId, email, outgoing.map((f) => f.id))
      track({ name: 'friend_request_sent' })
      setEmail('')
      setInfo({ text: `Friend request sent to ${profile.displayName}.`, requestId })
      await reload()
    } catch (e) {
      setError(friendRequestFailureMessage(e))
      console.warn('Friends action failed', e)
    } finally {
      setBusy(false)
    }
  }

  async function handleRespond(id: string, status: 'accepted' | 'declined') {
    setError('')
    try {
      await respondToRequest(id, status)
      if (status === 'accepted') {
        const friends = friendships.filter((f) => f.status === 'accepted').length + 1
        track({ name: 'friend_added', props: { friends } })
      }
      await reload()
    } catch (e) {
      setError(failureMessage("Couldn't answer the request.", e))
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
    try {
      await removeFriendship(id)
      await dropFriend(friendId)
    } catch (e) {
      setError(failureMessage("Couldn't remove this friend.", e))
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
    setFriendships((rows) => rows.filter((f) => f.id !== id))
    forgetFriendRequestAddress(userId, [id])
    setError('')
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
    setError('')
    setInfo(null)
    try {
      await blockUser(friendId)
      requestNotificationsRefresh()
      await dropFriend(friendId, { id: friendId, displayName: name, avatarUrl, createdAt: new Date().toISOString() })
      setInfo({ text: `${name} is blocked.` })
    } catch (e) {
      setError(failureMessage("Couldn't block this person.", e))
      console.warn('Friends action failed', e)
    }
  }

  async function handleUnblock(person: BlockedPerson) {
    setError('')
    setInfo(null)
    try {
      await unblockUser(person.id)
      requestNotificationsRefresh()
      await reload()
      setInfo({ text: `${person.displayName} is unblocked.` })
    } catch (e) {
      setError(failureMessage("Couldn't unblock this person.", e))
      console.warn('Friends action failed', e)
    }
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
          {feedLoadFailed && activity.length === 0 ? (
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
            events={activity}
            viewerId={userId}
            rankingPreference={rankingPreference}
            loading={activityLoading || !friendshipsLoaded}
            emptyHint={feedEmptyHint}
            emptyContent={
              friendshipsLoaded && friendIds.length === 0 ? (
                <section className="feed-invite" aria-labelledby="feed-invite-title">
                  <h2 id="feed-invite-title" className="feed-invite-title">
                    Rank wines with friends
                  </h2>
                  <p className="feed-invite-lead">
                    See what your friends are drinking, how they rate it, and save their best bottles to try.
                  </p>
                  {inviteCode ? (
                    <div className="feed-invite-actions">
                      <button type="button" className="btn primary" onClick={() => void handleShareInvite()}>
                        Invite friends
                      </button>
                      <button
                        type="button"
                        className={`btn ghost invite-copy-btn ${linkCopied ? 'is-copied' : ''}`}
                        onClick={() => void handleCopyInvite()}
                      >
                        {linkCopied ? (
                          <>
                            <IconCheck size={18} />
                            Copied
                          </>
                        ) : (
                          'Copy link'
                        )}
                        <span className="visually-hidden" aria-live="polite">
                          {linkCopied ? 'Invite link copied' : ''}
                        </span>
                      </button>
                    </div>
                  ) : null}
                  {inviteMessage && (
                    <p className={inviteMessage === 'Invite link copied.' ? 'auth-info' : 'form-error'}>
                      {inviteMessage}
                    </p>
                  )}
                  <button type="button" className="link-btn feed-invite-email" onClick={() => setTab('manage')}>
                    Add someone by email
                  </button>
                </section>
              ) : undefined
            }
            reactionsEnabled={friendIds.length > 0}
            onViewCellar={onViewCellar}
            onSaveToWishlist={onSaveToWishlist}
            onAddToCellar={onAddToCellar}
            isInCellar={isInCellar}
            isWishlistSaved={isWishlistSaved}
            savingWishlistKey={savingWishlistKey}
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
                        className="btn primary small"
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

          <section className="friends-invite">
            <h2>Invite a friend</h2>
            <p className="friends-hint">
              Share your link. It fills in your code. After they rate a wine, they get extra menu
              scans. You get a month of Pro when they subscribe.
            </p>
            {inviteCode ? (
              <>
                <p className="friends-invite-code">{inviteCode}</p>
                {qualifiedReferralCount > 0 && (
                  <p className="friends-hint">
                    {qualifiedReferralCount === 1
                      ? '1 friend has joined with your invite.'
                      : `${qualifiedReferralCount} friends have joined with your invite.`}
                  </p>
                )}
                <div className="friends-invite-actions">
                  <button type="button" className="btn primary" onClick={() => void handleShareInvite()}>
                    Share invite
                  </button>
                  <button
                    type="button"
                    className={`btn ghost invite-copy-btn ${linkCopied ? 'is-copied' : ''}`}
                    onClick={() => void handleCopyInvite()}
                  >
                    {linkCopied ? (
                      <>
                        <IconCheck size={18} />
                        Copied
                      </>
                    ) : (
                      'Copy link'
                    )}
                    <span className="visually-hidden" aria-live="polite">
                      {linkCopied ? 'Invite link copied' : ''}
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <p className="friends-hint">Your invite code will show here once your profile loads.</p>
            )}
            {inviteMessage && (
              <p className={inviteMessage === 'Invite link copied.' ? 'auth-info' : 'form-error'}>
                {inviteMessage}
              </p>
            )}
          </section>

          <section className="friends-add">
            <h2>Add a friend</h2>
            <p className="friends-hint">Invite with their Decanti sign-in email.</p>
            <div className="friends-add-row">
              <input
                type="email"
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
                className="btn primary"
                disabled={busy || !email.trim()}
                onClick={handleAddFriend}
              >
                Send request
              </button>
            </div>
            {info && <p className="auth-info">{info.text}</p>}
            {error && <p className="form-error">{error}</p>}
          </section>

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

          <section className="friends-section">
            <h3>Your friends</h3>
            {friends.length === 0 ? (
              <p className="friends-empty">No friends yet. Share your invite, or add someone by email.</p>
            ) : (
              <ul className="friends-list">
                {friends.map((f) => {
                  const name = friendDisplayLabel(f.friend, 'Friend')
                  const friendId =
                    f.friend?.id ?? (f.requesterId === userId ? f.addresseeId : f.requesterId)
                  return (
                    <li className="friends-row" key={f.id}>
                      <FriendIdentity friendship={f} userId={userId} fallbackLabel="Friend" />
                      <div className="friends-row-actions">
                        <button
                          className="btn primary small"
                          onClick={() => onViewCellar(friendId, name, f.friend?.avatarUrl)}
                        >
                          View cellar
                        </button>
                        <button className="btn ghost small" onClick={() => handleBlock(friendId, name, f.friend?.avatarUrl)}>
                          Block
                        </button>
                        <button className="btn ghost small" onClick={() => handleRemove(f.id, friendId)}>
                          Remove
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className="friends-section">
            <h3>Blocked</h3>
            {blocked.length === 0 ? (
              <p className="friends-empty">No one is blocked.</p>
            ) : (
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
            )}
          </section>
        </>
      )}

      {tab === 'feed' && error && <p className="form-error">{error}</p>}
    </div>
  )
}
