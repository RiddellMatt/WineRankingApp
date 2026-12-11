import { useMemo } from 'react'
import { computeTastingRhythm, rhythmLabel } from '../lib/tastingRhythm'
import type { Wine } from '../types'

interface Props {
  wines: Wine[]
}

/** Weekly tasting rhythm under the level bar: the last eight weeks as dots. */
export function TastingRhythmRow({ wines }: Props) {
  const rhythm = useMemo(() => computeTastingRhythm(wines), [wines])
  const activeCount = rhythm.recent.filter((w) => w === 'active').length
  const label = rhythmLabel(rhythm)

  return (
    <div
      className="profile-rhythm"
      role="img"
      aria-label={`${label}. Active ${activeCount} of the last ${rhythm.recent.length} weeks.`}
    >
      {rhythm.weeks > 0 && (
        <span className="profile-rhythm-dots" aria-hidden="true">
          {rhythm.recent.map((week, i) => (
            <span key={i} className={`profile-rhythm-dot ${week}`} />
          ))}
        </span>
      )}
      {rhythm.weeks > 0 ? (
        <span className="profile-rhythm-label">
          <strong>{rhythm.weeks}-week rhythm</strong>
          {rhythm.atRisk && ' · due this week'}
        </span>
      ) : (
        <span className="profile-rhythm-label">{label}</span>
      )}
    </div>
  )
}
