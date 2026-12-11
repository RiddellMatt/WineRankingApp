import { useEffect, useState } from 'react'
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
  /** Progress through the current level before and after, 0–100. */
  fromPercent: number
  toPercent: number
}

export interface LevelUpToastItem {
  kind: 'level'
  toastId: string
  level: number
  title: string
  gained: number
  /** Progress into the new level, 0–100. */
  toPercent: number
}

export type XpFeedbackToastItem = XpGainToastItem | LevelUpToastItem

interface Props {
  items: XpFeedbackToastItem[]
  onDismiss: (toastId: string) => void
}

export function createXpGainToast(amount: number, fromPercent = 0, toPercent = 0): XpGainToastItem {
  return {
    kind: 'xp',
    toastId: `xp-${amount}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    amount,
    fromPercent,
    toPercent,
  }
}

export function createLevelUpToast(
  level: number,
  title: string,
  gained: number,
  toPercent = 0,
): LevelUpToastItem {
  return {
    kind: 'level',
    toastId: `level-${level}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    level,
    title,
    gained,
    toPercent,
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

/**
 * A thin bar that fills from where the level stood to where it stands now,
 * once the toast has arrived.
 */
function XpProgress({ from, to }: { from: number; to: number }) {
  const [width, setWidth] = useState(from)
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setWidth(to))
    return () => window.cancelAnimationFrame(frame)
  }, [to])
  return (
    <span className="xp-toast-progress" aria-hidden="true">
      <span className="xp-toast-progress-fill" style={{ width: `${Math.max(0, Math.min(100, width))}%` }} />
    </span>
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
      <span className="xp-toast-amount">+{item.amount} points</span>
      {item.toPercent > item.fromPercent && <XpProgress from={item.fromPercent} to={item.toPercent} />}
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
        <XpProgress from={0} to={item.toPercent} />
      </span>
    </button>
  )
}
