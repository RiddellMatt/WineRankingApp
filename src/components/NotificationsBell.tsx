import { useCallback, useEffect, useRef, useState } from 'react'
import { IconBell } from './icons/UiIcons'
import { Avatar } from './Avatar'
import { fetchFriendshipStatuses, friendDisplayLabel, respondToRequest } from '../lib/friendsDb'
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  formatNotificationTime,
  markAllNotificationsRead,
  markNotificationRead,
  notificationFriendsTab,
  notificationMessage,
  type AppNotification,
} from '../lib/notificationsDb'
import { NOTIFICATIONS_REFRESH_EVENT, requestNotificationsRefresh } from '../lib/notificationsRefresh'
import { useTabTap } from '../lib/tabTap'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'

interface Props {
  enabled: boolean
  /** The account can't be reached: say so instead of showing an empty list (#452). */
  cantConnect?: boolean
  userId: string
  onNavigateFriends: (tab: 'feed' | 'manage') => void
  /** After a request is answered here, so the Friends list can reload. */
  onFriendshipsChanged?: () => void
}

type RequestState = 'pending' | 'accepted' | 'declined' | 'busy' | 'other'

function friendshipIdOf(item: AppNotification): string | null {
  if (item.type !== 'friend_request') return null
  const id = (item.payload as { friendship_id?: string } | null)?.friendship_id
  return typeof id === 'string' && id ? id : null
}

export function NotificationsBell({ enabled, cantConnect = false, userId, onNavigateFriends, onFriendshipsChanged }: Props) {
  const live = enabled && !cantConnect
  const [open, setOpen] = useState(false)
  useTabTap(open ? { close: () => setOpen(false) } : null)
  const [items, setItems] = useState<AppNotification[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(false)
  const [requests, setRequests] = useState<Record<string, RequestState>>({})
  const [requestError, setRequestError] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const refresh = useCallback(async () => {
    if (!live) return
    try {
      const [list, count] = await Promise.all([
        fetchNotifications(),
        fetchUnreadNotificationCount(),
      ])
      setItems(list)
      setUnread(count)
    } catch {
      // ignore — table may not exist yet
    }
  }, [live])

  useEffect(() => {
    if (!live) return
    refresh()
    const interval = window.setInterval(refresh, 30_000)
    const onFocus = () => refresh()
    const onRefresh = () => refresh()
    window.addEventListener('focus', onFocus)
    window.addEventListener(NOTIFICATIONS_REFRESH_EVENT, onRefresh)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener(NOTIFICATIONS_REFRESH_EVENT, onRefresh)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [live, refresh])

  useEffect(() => {
    if (!live || !userId || !isSupabaseConfigured) return
    const supabase = getSupabase()
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_id=eq.${userId}`,
        },
        () => refresh(),
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [live, userId, refresh])

  useEffect(() => {
    if (!open || !live) return
    setLoading(true)
    refresh().finally(() => setLoading(false))
  }, [open, live, refresh])

  // Requests answered elsewhere (or withdrawn) don't get buttons here.
  const requestIdsKey = items.map(friendshipIdOf).filter(Boolean).join(',')
  useEffect(() => {
    if (!open || !live || !requestIdsKey) return
    let cancelled = false
    void fetchFriendshipStatuses(requestIdsKey.split(','))
      .then((statuses) => {
        if (cancelled) return
        setRequests((prev) => {
          const next = { ...prev }
          for (const id of requestIdsKey.split(',')) {
            if (next[id] === 'accepted' || next[id] === 'declined' || next[id] === 'busy') continue
            next[id] = statuses.get(id) === 'pending' ? 'pending' : 'other'
          }
          return next
        })
      })
      .catch(() => {
        // No buttons: tapping the notification still opens Friends.
      })
    return () => {
      cancelled = true
    }
  }, [open, live, requestIdsKey])

  async function handleRespond(item: AppNotification, friendshipId: string, status: 'accepted' | 'declined') {
    setRequestError('')
    setRequests((prev) => ({ ...prev, [friendshipId]: 'busy' }))
    try {
      await respondToRequest(friendshipId, status)
      setRequests((prev) => ({ ...prev, [friendshipId]: status }))
      if (!item.readAt) {
        await markNotificationRead(item.id).catch(() => {})
        setItems((prev) =>
          prev.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n)),
        )
        setUnread((prev) => Math.max(0, prev - 1))
      }
      onFriendshipsChanged?.()
      requestNotificationsRefresh()
    } catch {
      setRequests((prev) => ({ ...prev, [friendshipId]: 'pending' }))
      setRequestError("Couldn't answer that request. Check your connection and try again.")
    }
  }

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!enabled) return null

  async function handleOpen() {
    setOpen((prev) => !prev)
  }

  async function handleSelect(item: AppNotification) {
    if (!item.readAt) {
      try {
        await markNotificationRead(item.id)
        setItems((prev) =>
          prev.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n)),
        )
        setUnread((prev) => Math.max(0, prev - 1))
      } catch {
        // continue navigation
      }
    }
    setOpen(false)
    onNavigateFriends(notificationFriendsTab(item))
  }

  async function handleMarkAllRead() {
    try {
      await markAllNotificationsRead()
      setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })))
      setUnread(0)
    } catch {
      // ignore
    }
  }

  return (
    <div className="notifications-bell">
      <button
        ref={buttonRef}
        type="button"
        className="notifications-trigger"
        aria-label={unread > 0 ? `${unread} unread notifications` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={handleOpen}
      >
        <IconBell className="notifications-trigger-icon" size={20} />
        {unread > 0 && (
          <span className="notifications-badge">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>

      {open && (
        <div ref={panelRef} className="notifications-panel" role="dialog" aria-label="Notifications">
          <div className="notifications-panel-header">
            <h2>Notifications</h2>
            {unread > 0 && !cantConnect && (
              <button type="button" className="link-btn" onClick={handleMarkAllRead}>
                Mark all read
              </button>
            )}
          </div>

          {cantConnect ? (
            <p className="notifications-empty">Connect to the internet to see your notifications.</p>
          ) : loading && items.length === 0 ? (
            <p className="notifications-empty">Loading…</p>
          ) : items.length === 0 ? (
            <p className="notifications-empty">No notifications yet.</p>
          ) : (
            <ul className="notifications-list">
              {items.map((item) => {
                const name = item.actor ? friendDisplayLabel(item.actor, 'Someone') : 'Someone'
                const friendshipId = friendshipIdOf(item)
                const requestState = friendshipId ? requests[friendshipId] : undefined
                return (
                  <li key={item.id} className="notifications-row">
                    <button
                      type="button"
                      className={`notifications-item ${item.readAt ? 'read' : 'unread'}`}
                      onClick={() => handleSelect(item)}
                    >
                      {item.actor && (
                        <Avatar
                          displayName={name}
                          avatarUrl={item.actor.avatarUrl}
                          seed={item.actor.id}
                          size="sm"
                        />
                      )}
                      <span className="notifications-item-copy">
                        <span className="notifications-item-message">
                          {notificationMessage(item)}
                        </span>
                        <span className="notifications-item-time">
                          {formatNotificationTime(item.createdAt)}
                        </span>
                      </span>
                    </button>
                    {friendshipId && (requestState === 'pending' || requestState === 'busy') && (
                      <div className="notifications-request-actions" role="group" aria-label={`Friend request from ${name}`}>
                        <button
                          type="button"
                          className="btn primary small"
                          disabled={requestState === 'busy'}
                          onClick={() => void handleRespond(item, friendshipId, 'accepted')}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="btn ghost small"
                          disabled={requestState === 'busy'}
                          onClick={() => void handleRespond(item, friendshipId, 'declined')}
                        >
                          Decline
                        </button>
                      </div>
                    )}
                    {friendshipId && (requestState === 'accepted' || requestState === 'declined') && (
                      <p className="notifications-request-done" role="status">
                        {requestState === 'accepted' ? `You and ${name} are now friends.` : 'Request declined.'}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {requestError && <p className="form-error notifications-request-error">{requestError}</p>}
        </div>
      )}
    </div>
  )
}
