import { useEffect, useState } from 'react'
import type { PlayerLevelState } from '../lib/playerLevel'

interface Props {
  level: PlayerLevelState
  compact?: boolean
  /**
   * Storage key for the level last shown. With it, the bar fills from there
   * to now, so points earned since are seen going in. Your own profile only.
   */
  seenKey?: string
}

interface SeenLevel {
  level: number
  percent: number
}

function readSeen(key: string): SeenLevel | null {
  try {
    const raw = window.localStorage.getItem(key)
    const seen = raw ? (JSON.parse(raw) as Partial<SeenLevel>) : null
    return typeof seen?.level === 'number' && typeof seen.percent === 'number'
      ? { level: seen.level, percent: seen.percent }
      : null
  } catch {
    return null
  }
}

/** Where the fill starts: the last width shown, or empty after a level up. */
function startPercent(seen: SeenLevel | null, level: number, percent: number): number {
  if (!seen) return percent
  if (seen.level < level) return 0
  if (seen.level === level && seen.percent < percent) return seen.percent
  return percent
}

export function ProfileLevelBar({ level, compact = false, seenKey }: Props) {
  const atMax = level.level >= 50
  const target = atMax ? 100 : level.progressPercent
  const [width, setWidth] = useState(() =>
    seenKey ? startPercent(readSeen(seenKey), level.level, target) : target,
  )

  useEffect(() => {
    // Next frame, so the starting width paints first and the fill animates.
    const frame = window.requestAnimationFrame(() => setWidth(target))
    if (seenKey) {
      try {
        window.localStorage.setItem(seenKey, JSON.stringify({ level: level.level, percent: target }))
      } catch {
        // Private mode: the bar just shows the current value next time.
      }
    }
    return () => window.cancelAnimationFrame(frame)
  }, [seenKey, level.level, target])

  return (
    <div
      className={`profile-level ${compact ? 'profile-level-compact' : ''}`}
      aria-label={`Level ${level.level}, ${level.title}`}
    >
      <div className="profile-level-meta">
        <span className="profile-level-title">{level.title}</span>
        <span className="profile-level-num">
          Level {level.level}
          {!compact && !atMax && (
            <span className="profile-level-xp-delta">
              {' '}
              · {level.xpIntoLevel} / {level.xpForNextLevel} pts
            </span>
          )}
        </span>
      </div>
      <div className="profile-level-track" role="progressbar" aria-valuenow={level.progressPercent} aria-valuemin={0} aria-valuemax={100}>
        <div
          className="profile-level-fill"
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  )
}
