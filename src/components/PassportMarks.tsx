import type { CSSProperties } from 'react'
import { typeColor } from '../lib/wineTypeColor'
import type { CountryStamp } from '../lib/passportAtlas'
import type { JourneyProgress } from '../lib/journeys'
import { wineCount } from '../lib/insightGroups'
import { MilestoneGlyph } from './icons/MilestoneGlyph'

/** Stamp outlines on a 100 by 88 grid, stretched to the stamp. Each has an outer and an inner line. */
const FRAMES = [
  ['M9 2H91Q98 2 98 9V79Q98 86 91 86H9Q2 86 2 79V9Q2 2 9 2Z', 'M11 6H89Q94 6 94 11V77Q94 82 89 82H11Q6 82 6 77V11Q6 6 11 6Z'],
  ['M50 2C77 2 98 20 98 44S77 86 50 86 2 68 2 44 23 2 50 2Z', 'M50 6C75 6 94 23 94 44S75 82 50 82 6 65 6 44 25 6 50 6Z'],
  ['M18 2H82L98 20V68L82 86H18L2 68V20Z', 'M20 6H80L94 22V66L80 82H20L6 66V22Z'],
  ['M2 2H98V86H2Z', 'M6 6H94V82H6Z'],
  ['M12 2H88A10 10 0 0 0 98 12V76A10 10 0 0 0 88 86H12A10 10 0 0 0 2 76V12A10 10 0 0 0 12 2Z', 'M16 6H84A12 12 0 0 0 94 16V72A12 12 0 0 0 84 82H16A12 12 0 0 0 6 72V16A12 12 0 0 0 16 6Z'],
]
const TILTS = [-3, 2.5, -1.5, 3.5, 1, -4, 2]

const stampDay = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function StampButton({ stamp, onSelect }: { stamp: CountryStamp; onSelect: () => void }) {
  const [outer, inner] = FRAMES[stamp.order % FRAMES.length]!
  return (
    <button
      type="button"
      className="passport-stamp passport-stamp-btn"
      aria-label={`${stamp.country}, ${wineCount(stamp.count)}. The first was ${stamp.firstType.toLowerCase()}, on ${stampDay(stamp.firstAt)}`}
      style={{ '--ink': typeColor(stamp.firstType), '--tilt': `${TILTS[stamp.order % TILTS.length]}deg` } as CSSProperties}
      onClick={onSelect}
    >
      <svg className="passport-stamp-frame" viewBox="0 0 100 88" preserveAspectRatio="none" aria-hidden="true">
        <path d={outer} />
        <path d={inner} />
      </svg>
      <span className="passport-stamp-flag" aria-hidden="true">
        <MilestoneGlyph icon={stamp.flag} />
      </span>
      <span className="passport-stamp-label">{stamp.country}</span>
      <span className="passport-stamp-date">{stampDay(stamp.firstAt)}</span>
      <span className="passport-stamp-count">{wineCount(stamp.count)}</span>
    </button>
  )
}

const RING = 2 * Math.PI * 28

/** A journey's seal: one part of the ring per wine it takes. Whole and filled once it's finished. */
export function JourneySeal({ journey }: { journey: JourneyProgress }) {
  const parts = journey.requiredWines
  const part = RING / parts
  return (
    <span className={`journey-seal${journey.completed ? ' is-done' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 64 64">
        {journey.completed ? (
          <path d={WAX} />
        ) : (
          Array.from({ length: parts }, (_, n) => (
            <circle
              key={n}
              className={n < journey.current ? 'is-inked' : undefined}
              cx="32"
              cy="32"
              r="28"
              strokeDasharray={`${part - 7} ${RING - part + 7}`}
              transform={`rotate(${-90 + (360 / parts) * n + (3.5 / RING) * 360} 32 32)`}
            />
          ))
        )}
      </svg>
      <MilestoneGlyph icon={journey.icon} />
    </span>
  )
}

/** The scalloped edge of a finished seal. */
const WAX = `${Array.from({ length: 72 }, (_, n) => {
  const angle = (n / 72) * 2 * Math.PI
  const r = 29 + 1.6 * Math.cos(angle * 14)
  return `${n === 0 ? 'M' : 'L'}${(32 + r * Math.cos(angle)).toFixed(2)} ${(32 + r * Math.sin(angle)).toFixed(2)}`
}).join('')}Z`

/** One dot per thing the challenge asks for. The count beside it says the same in words. */
export function ChallengeDots({ count, of }: { count: number; of: number }) {
  return (
    <span className="passport-dots" aria-hidden="true">
      {Array.from({ length: of }, (_, n) => (
        <i key={n} className={n < count ? undefined : 'is-open'} />
      ))}
    </span>
  )
}
