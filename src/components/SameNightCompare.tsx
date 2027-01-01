import { useState } from 'react'
import { formatScore } from '../lib/scoreScale'
import {
  companionDayLabel,
  sameNightHeading,
  type NightPick,
  type SameNightCompanion,
} from '../lib/sameNight'

interface Props {
  companions: readonly SameNightCompanion[]
  /** Bottles from other days within a week. */
  weekCompanions?: readonly SameNightCompanion[]
  place: string
  night: string
  today: string
  picks: Readonly<Record<string, NightPick>>
  note: string | null
  /** The wine had its score already: a line offers the question instead of asking it. */
  quiet?: boolean
  onPick: (companion: SameNightCompanion, pick: NightPick) => void
}

/** "Which did you like more?", for a wine that has a score: one other bottle, the rest a tap away. */
export function SameNightCompare({
  companions,
  weekCompanions = [],
  place,
  night,
  today,
  picks,
  note,
  quiet = false,
  onPick,
}: Props) {
  const [asked, setAsked] = useState(!quiet)
  const [all, setAll] = useState(false)
  const others = [...companions, ...weekCompanions]
  if (others.length === 0) return null

  if (!asked) {
    return (
      <button type="button" className="link-btn same-night-open" onClick={() => setAsked(true)}>
        Compare with {others[0].name}
      </button>
    )
  }

  const whenAndWhere = (companion: SameNightCompanion) => {
    if (companion.when === 'night') {
      const heading = sameNightHeading(night, place, today)
      return `You also had ${companion.name} ${night === today ? heading.replace(/^Tonight/, 'tonight') : `on ${heading}`}`
    }
    return `You had ${companion.name} ${companionDayLabel(companion.day, today)}${companion.place ? ` at ${companion.place}` : ''}`
  }
  const shown = all ? others : others.slice(0, 1)
  const more = others.length - shown.length

  return (
    <div className="same-night">
      <p className="same-night-question">Which did you like more?</p>
      {all && weekCompanions.length > 0 && <p className="same-night-about">Skip any you don't remember well.</p>}
      {shown.map((companion) => {
        const selected = picks[companion.id]
        const choice = (pick: NightPick, words: string) => (
          <button
            type="button"
            className={`same-night-pick${selected === pick ? ' active' : ''}`}
            aria-pressed={selected === pick}
            onClick={() => onPick(companion, pick)}
          >
            <span>{words}</span>
          </button>
        )
        return (
          <div className="same-night-item" key={companion.id}>
            <p className="same-night-about">
              {whenAndWhere(companion)}, scored {formatScore(companion.enjoyment)}.
            </p>
            <div className="same-night-picks" role="group" aria-label={`Compare with ${companion.name}`}>
              {choice('this', 'This one')}
              {choice('other', companion.name)}
              {choice('same', 'About the same')}
            </div>
          </div>
        )
      })}
      {note && (
        <p className="same-night-note" role="status">
          {note}
        </p>
      )}
      {more > 0 && (
        <button type="button" className="link-btn same-night-open" onClick={() => setAll(true)}>
          Compare with {more} more
        </button>
      )}
    </div>
  )
}
