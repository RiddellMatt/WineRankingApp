import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { hapticSuccess } from '../lib/haptics'
import { useToastLifetime } from './useToastLifetime'

const XP_TOAST_MS = 2800
const LEVEL_TOAST_MS = 4200
/** At most this many on screen; the rest wait their turn. */
const MAX_VISIBLE = 2

export interface XpGainToastItem {
  kind: 'xp'
  toastId: string
  amount: number
}

export interface LevelUpToastItem {
  kind: 'level'
  toastId: string
  level: number
  title: string
  gained: number
}

export type XpFeedbackToastItem = XpGainToastItem | LevelUpToastItem

interface Props {
  items: XpFeedbackToastItem[]
  onDismiss: (toastId: string) => void
}

export function createXpGainToast(amount: number): XpGainToastItem {
  return {
    kind: 'xp',
    toastId: `xp-${amount}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    amount,
  }
}

export function createLevelUpToast(
  level: number,
  title: string,
  gained: number,
): LevelUpToastItem {
  return {
    kind: 'level',
    toastId: `level-${level}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    level,
    title,
    gained,
  }
}

export function XpFeedbackToasts({ items, onDismiss }: Props) {
  if (items.length === 0) return null

  return createPortal(
    <div className="xp-toast-stack" aria-live="polite" aria-atomic="false">
      {items.slice(0, MAX_VISIBLE).map((item) =>
        item.kind === 'xp' ? (
          <XpGainToast key={item.toastId} item={item} onDismiss={onDismiss} />
        ) : (
          <LevelUpToast key={item.toastId} item={item} onDismiss={onDismiss} />
        ),
      )}
    </div>,
    document.body,
  )
}

function XpGainToast({
  item,
  onDismiss,
}: {
  item: XpGainToastItem
  onDismiss: (toastId: string) => void
}) {
  const { leaving, dismiss } = useToastLifetime(XP_TOAST_MS, () => onDismiss(item.toastId))

  return (
    <button
      type="button"
      className={`xp-toast xp-toast-gain ${leaving ? 'is-leaving' : ''}`}
      onClick={dismiss}
    >
      +{item.amount} points
    </button>
  )
}

function LevelUpToast({
  item,
  onDismiss,
}: {
  item: LevelUpToastItem
  onDismiss: (toastId: string) => void
}) {
  const { leaving, dismiss } = useToastLifetime(LEVEL_TOAST_MS, () => onDismiss(item.toastId))
  useEffect(() => hapticSuccess(), [])

  return (
    <button
      type="button"
      className={`xp-toast xp-toast-level ${leaving ? 'is-leaving' : ''}`}
      onClick={dismiss}
      aria-label={`Level up: level ${item.level}, ${item.title}`}
    >
      <span className="xp-toast-level-num" aria-hidden="true">
        {item.level}
      </span>
      <span className="xp-toast-level-copy">
        <span className="xp-toast-level-kicker">Level up</span>
        <span className="xp-toast-level-title">{item.title}</span>
        {item.gained > 0 && <span className="xp-toast-level-xp">+{item.gained} points</span>}
      </span>
    </button>
  )
}
