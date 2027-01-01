import { Fragment, type CSSProperties } from 'react'
import { scoreColumns, type BottlePriceBand, type ScoreColumn, type ScoreSpread } from '../lib/insightHero'
import { typeMix, wineCount, type GroupDatum } from '../lib/insightGroups'
import { formatAverageNumber } from '../lib/scoreScale'
import { PLOT_MIN_IN_BAND } from '../lib/valueInsights'
import { typeColor } from '../lib/wineTypeColor'
import { IconChevron } from './icons/UiIcons'

/** "10 wines", or how many of them the average rests on when that is fewer. */
const countText = ({ count, rated }: GroupDatum) => `${wineCount(count)}${rated < count ? `, ${rated} scored` : ''}`

/** Ranges with an average of their own. */
export const plottedBands = (bands: BottlePriceBand[]) =>
  bands.filter((band): band is BottlePriceBand & { avg: number } => band.avg != null && band.count >= PLOT_MIN_IN_BAND)

/**
 * The average score in each price range, as one line with its figures on it.
 * A range with a wine or none keeps its place and its count, with no figure and
 * no point: the line passes over it.
 */
export function PriceLine({
  bands,
  sweetSpot,
  averageOf,
  onOpen,
}: {
  bands: BottlePriceBand[]
  sweetSpot: string | null
  /** What the averages are of, for VoiceOver: "average" or "average enjoyment". */
  averageOf: string
  onOpen: (band: BottlePriceBand) => void
}) {
  // Ranges before the cheapest wine and after the dearest say nothing.
  const first = bands.findIndex((band) => band.count > 0)
  const last = bands.findLastIndex((band) => band.count > 0)
  const shown = bands.slice(first, last + 1)
  const averages = plottedBands(shown).map((band) => band.avg)
  const low = Math.min(...averages)
  // At least a point from bottom to top, so small differences look small.
  const reach = Math.max(1, Math.max(...averages) - low)
  const spare = (reach - (Math.max(...averages) - low)) / 2
  const points = shown.map((band, index) => ({
    band,
    x: ((index + 0.5) / shown.length) * 100,
    y: band.avg != null && band.count >= PLOT_MIN_IN_BAND ? ((band.avg - low + spare) / reach) * 100 : null,
  }))
  const line = points.flatMap(({ x, y }) => (y == null ? [] : [`${x},${100 - y}`])).join(' ')

  return (
    <div className="price-line" style={{ '--ranges': shown.length } as CSSProperties}>
      <div className={`price-line-plot${sweetSpot ? ' has-sweet' : ''}`} aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <polyline points={line} />
        </svg>
        {points.map(({ band, x, y }, index) => {
          if (y == null) return null
          const sweet = band.label === sweetSpot
          // In a dip the line rises on either side, so the figure goes under the point.
          const dip = !sweet && (points[index - 1]?.y ?? 0) > y && (points[index + 1]?.y ?? 0) > y
          return (
            <span
              className={`price-point${sweet ? ' is-sweet' : ''}${dip ? ' is-dip' : ''}`}
              style={{ left: `${x}%`, bottom: `${y}%` }}
              key={band.label}
            >
              <span className="price-point-avg">{formatAverageNumber(band.avg!)}</span>
              {sweet && <span className="price-point-sweet">Sweet spot</span>}
            </span>
          )
        })}
      </div>
      <ol role="list" className="price-ranges">
        {shown.map((band) => {
          const spoken = [
            `${band.label} a bottle`,
            band.avg != null && band.count >= PLOT_MIN_IN_BAND && `${averageOf} ${formatAverageNumber(band.avg)}`,
            band.count === 0 ? 'no wines' : wineCount(band.count),
            band.label === sweetSpot && 'your sweet spot',
          ].filter(Boolean)
          const text = (
            <>
              <span className="price-range-label">
                {/* "$15–25" never breaks at its dash; "Under $15" may take two lines. */}
                <span>
                  {band.label.split(' ').map((word, index) => (
                    <Fragment key={word}>
                      {index > 0 && ' '}
                      <b>{word}</b>
                    </Fragment>
                  ))}
                </span>
                {band.count > 0 && <IconChevron />}
              </span>
              <span className="price-range-count">{band.count === 0 ? 'No wines' : wineCount(band.count)}</span>
            </>
          )
          return (
            <li key={band.label}>
              {band.count === 0 ? (
                <span className="price-range">{text}</span>
              ) : (
                <button type="button" className="price-range" aria-label={spoken.join(', ')} onClick={() => onOpen(band)}>
                  {text}
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

export const columnLabel = ({ from, to }: ScoreColumn) => (from === to ? String(to) : `${from}–${to}`)

/** How many wines landed on each whole score. Scores are counted, so columns, not a line. */
export function ScoreColumns({
  spread,
  peaks,
  onOpen,
}: {
  spread: ScoreSpread
  peaks: number[]
  onOpen: (column: ScoreColumn) => void
}) {
  const columns = scoreColumns(spread)
  const most = Math.max(...columns.map((column) => column.count), 1)
  // A small cellar gets a low chart, not one wine as a tall column.
  const room = Math.min(most * 24, 180)
  return (
    <ol
      role="list"
      className="score-columns"
      aria-label="Wines on each score"
      style={{ '--column-room': `${room}px`, '--columns': columns.length } as CSSProperties}
    >
      {columns.map((column) => {
        const label = columnLabel(column)
        const spoken = `Score ${label.replace('–', ' to ')}: ${wineCount(column.count)}`
        const drawing = (
          <>
            <span className="score-column-plot" aria-hidden="true">
              {column.count > 0 && (
                <>
                  <span className="score-column-count">{column.count}</span>
                  <span className="score-column-bar" style={{ height: `${(column.count / most) * room}px` }} />
                </>
              )}
            </span>
            <span className="score-column-label" aria-hidden="true">
              {label}
            </span>
          </>
        )
        return (
          <li className={peaks.includes(column.to) ? 'is-peak' : undefined} key={label}>
            {column.count > 0 ? (
              <button type="button" className="score-column" aria-label={spoken} onClick={() => onOpen(column)}>
                {drawing}
              </button>
            ) : (
              <span className="score-column">
                <span className="visually-hidden">{spoken}</span>
                {drawing}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** The cellar's mix as one bar, each part with its name on it. */
export function TypeMixBar({ groups }: { groups: GroupDatum[] }) {
  const parts = typeMix(groups)
  return (
    <>
      <div className="type-mix" aria-hidden="true">
        {parts.map(({ label, count }) => (
          <span key={label} style={{ flexGrow: count, '--part': typeColor(label) } as CSSProperties}>
            {label}
          </span>
        ))}
      </div>
      <p className="visually-hidden">{parts.map(({ label, count }) => `${label}: ${wineCount(count)}`).join(', ')}.</p>
    </>
  )
}

/** Groups with their number of wines and their average. A row opens its wines. */
export function GroupRows({
  groups,
  bars = false,
  onOpen,
}: {
  groups: GroupDatum[]
  /** Draws the number of wines as a bar beside it. */
  bars?: boolean
  onOpen: (group: GroupDatum) => void
}) {
  const most = Math.max(...groups.map((group) => group.count))
  return (
    <div className="group-rows">
      <p className="group-rows-head" aria-hidden="true">
        Average
      </p>
      <ol role="list">
        {groups.map((group) => (
          <li key={group.label}>
            <button
              type="button"
              className="group-row"
              aria-label={`${group.label}, ${countText(group)}, average ${formatAverageNumber(group.avg)}`}
              onClick={() => onOpen(group)}
            >
              <span className="group-row-copy">
                <span className="group-row-name">{group.label}</span>
                <span className="group-row-count">
                  {bars && <span className="group-row-bar" style={{ width: `${(group.count / most) * 45}%` }} />}
                  <span>{countText(group)}</span>
                </span>
              </span>
              <span className="group-row-avg">{formatAverageNumber(group.avg)}</span>
              <IconChevron size={18} />
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
