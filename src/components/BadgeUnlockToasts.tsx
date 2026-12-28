import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { keepBadgeToastsClear } from '../lib/badgeToastLift'
import { hapticTap } from '../lib/haptics'
import { BadgeMedal } from './BadgeMedal'
import { useToastLifetime } from './useToastLifetime'
import type { BadgeUnlock } from '../lib/badgeUnlocks'
import { unlockDetail, unlockHeadline } from '../lib/badgeUnlocks'
import type { JourneyDefinition } from '../lib/journeys'
import { journeyCompleteMessage } from '../lib/journeys'

const TOAST_MS = 4500
/** Shorter when more are waiting, so a batch doesn't take half a minute. */
const QUEUED_TOAST_MS = 3000
/** At most this many on screen; the rest wait their turn. */
const MAX_VISIBLE = 2

export interface BadgeToastItem extends BadgeUnlock {
  toastId: string
}

export interface JourneyToastItem {
  toastId: string
  id: string
  title: string
  icon: string
  description: string
}

export type MilestoneToastItem =
  | ({ kind: 'badge' } & BadgeToastItem)
  | ({ kind: 'journey' } & JourneyToastItem)

interface Props {
  items: MilestoneToastItem[]
  onDismiss: (toastId: string) => void
}

export function createBadgeToastItems(unlocks: BadgeUnlock[]): MilestoneToastItem[] {
  return unlocks.map((unlock) => ({
    kind: 'badge' as const,
    ...unlock,
    toastId: `badge-${unlock.id}-${unlock.tier}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  }))
}

export function createJourneyToastItems(journeys: JourneyDefinition[]): MilestoneToastItem[] {
  return journeys.map((journey) => ({
    kind: 'journey' as const,
    toastId: `journey-${journey.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    id: journey.id,
    title: journey.title,
    icon: journey.icon,
    description: journeyCompleteMessage(journey),
  }))
}

export function BadgeUnlockToasts({ items, onDismiss }: Props) {
  const stack = useRef<HTMLDivElement>(null)
  const shown = items.length > 0
  useLayoutEffect(() => {
    if (shown && stack.current) return keepBadgeToastsClear(stack.current)
  }, [shown])
  if (!shown) return null

  const ms = items.length > MAX_VISIBLE ? QUEUED_TOAST_MS : TOAST_MS
  return createPortal(
    <div className="badge-toast-stack" ref={stack} aria-live="polite" aria-atomic="false">
      {items.slice(0, MAX_VISIBLE).map((item) =>
        item.kind === 'badge' ? (
          <BadgeToast key={item.toastId} item={item} ms={ms} onDismiss={onDismiss} />
        ) : (
          <JourneyToast key={item.toastId} item={item} ms={ms} onDismiss={onDismiss} />
        ),
      )}
    </div>,
    document.body,
  )
}

function BadgeToast({
  item,
  ms,
  onDismiss,
}: {
  item: BadgeToastItem
  ms: number
  onDismiss: (toastId: string) => void
}) {
  const { leaving, dismiss } = useToastLifetime(ms, () => onDismiss(item.toastId))
  useEffect(() => hapticTap(), [])

  return (
    <button type="button" className={`badge-toast ${leaving ? 'is-leaving' : ''}`} onClick={dismiss}>
      <BadgeMedal icon={item.icon} tier={item.tier} size="sm" ribbon={false} />
      <span className="badge-toast-copy">
        <span className="badge-toast-title">{unlockHeadline(item)}</span>
        <span className="badge-toast-desc">{unlockDetail(item)}</span>
      </span>
    </button>
  )
}

function JourneyToast({
  item,
  ms,
  onDismiss,
}: {
  item: JourneyToastItem
  ms: number
  onDismiss: (toastId: string) => void
}) {
  const { leaving, dismiss } = useToastLifetime(ms, () => onDismiss(item.toastId))
  useEffect(() => hapticTap(), [])

  return (
    <button type="button" className={`badge-toast journey-toast ${leaving ? 'is-leaving' : ''}`} onClick={dismiss}>
      <BadgeMedal icon={item.icon} tier="gold" size="sm" ribbon={false} />
      <span className="badge-toast-copy">
        <span className="badge-toast-title">{item.title} complete!</span>
        <span className="badge-toast-desc">{item.description}</span>
      </span>
    </button>
  )
}
