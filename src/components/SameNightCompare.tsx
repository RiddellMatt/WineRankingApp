import { formatScore } from '../lib/scoreScale'
import {
  companionDayLabel,
  sameNightHeading,
  thisBottleChoice,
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
  thisName: string
  picks: Readonly<Record<string, NightPick>>
  note: string | null
  onPick: (companion: SameNightCompanion, pick: NightPick) => void
}

export function SameNightCompare({
  companions,
  weekCompanions = [],
  place,
  night,
  today,
  thisName,
  picks,
  note,
  onPick,
}: Props) {
  if (companions.length === 0 && weekCompanions.length === 0) return null
  const heading = sameNightHeading(night, place, today)
  const thisLabel = thisBottleChoice(thisName)

  const item = (companion: SameNightCompanion, question: string) => {
    const selected = picks[companion.id]
    return (
      <div className="same-night-item" key={companion.id}>
        <p className="same-night-question">{question}</p>
        <div className="buy-again-options" role="group" aria-label={`Compare with ${companion.name}`}>
          <button
            type="button"
            className={`buy-again-btn${selected === 'this' ? ' active' : ''}`}
            aria-pressed={selected === 'this'}
            onClick={() => onPick(companion, 'this')}
          >
            {thisLabel}
          </button>
          <button
            type="button"
            className={`buy-again-btn${selected === 'other' ? ' active' : ''}`}
            aria-pressed={selected === 'other'}
            onClick={() => onPick(companion, 'other')}
          >
            {companion.name}
          </button>
          <button
            type="button"
            className={`buy-again-btn${selected === 'same' ? ' active' : ''}`}
            aria-pressed={selected === 'same'}
            onClick={() => onPick(companion, 'same')}
          >
            About the same
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="same-night">
      {note && <p className="same-night-note">{note}</p>}
      {companions.length > 0 && (
        <>
          <p className="same-night-kicker">{heading}</p>
          {companions.map((companion) =>
            item(
              companion,
              `You also had ${companion.name}, scored ${formatScore(companion.enjoyment)}. Which did you like more?`,
            ),
          )}
        </>
      )}
      {weekCompanions.length > 0 && (
        <>
          <p className="same-night-kicker">Within a week</p>
          <p className="same-night-hint">Skip any you don't remember well.</p>
          {weekCompanions.map((companion) => {
            const when = companionDayLabel(companion.day, today)
            const where = companion.place ? ` at ${companion.place}` : ''
            return item(
              companion,
              `You had ${companion.name} ${when}${where}, scored ${formatScore(companion.enjoyment)}. Which did you like more?`,
            )
          })}
        </>
      )}
    </div>
  )
}
