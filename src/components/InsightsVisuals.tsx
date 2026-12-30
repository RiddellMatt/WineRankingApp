import type { CSSProperties } from 'react'
import type { BottlePriceBand, PricedBottle, ScoreSpread } from '../lib/insightHero'
import { allSingles, wineCount, type GroupDatum } from '../lib/insightGroups'
import { formatAverageNumber } from '../lib/scoreScale'

const TYPE_COLORS: Record<string, string> = {
  Red: 'var(--type-red)',
  White: 'var(--type-white)',
  'Rosé': 'var(--type-rose)',
  Sparkling: 'var(--type-sparkling)',
  Orange: 'var(--type-orange)',
  Dessert: 'var(--type-dessert)',
  Fortified: 'var(--type-fortified)',
}

const typeColor = (label: string) => TYPE_COLORS[label] ?? 'var(--text-faint)'

/** Distance between two dots on the same score, and the room a range has for them (px). */
const DOT_PITCH = 9.5
const DOT_ROOM = 44

/** Wines with the same score sit side by side, closer together when there are many. */
function dotOffsets(wines: PricedBottle[]): { wine: PricedBottle; offset: number }[] {
  const byScore = new Map<number, PricedBottle[]>()
  for (const wine of wines) byScore.set(wine.enjoyment, [...(byScore.get(wine.enjoyment) ?? []), wine])
  return [...byScore.values()].flatMap((row) => {
    const pitch = Math.min(DOT_PITCH, DOT_ROOM / Math.max(row.length - 1, 1))
    return row
      .sort((a, b) => a.price - b.price)
      .map((wine, index) => ({ wine, offset: (index - (row.length - 1) / 2) * pitch }))
  })
}

/**
 * Every priced and scored wine as a dot over its price range, with each range's
 * average. The scale starts near the lowest score and says so on the axis:
 * dots compare by position, so it needs no zero.
 */
export function PriceScorePlot({
  bands,
  sweetSpot,
  valueId,
  splurgeId,
}: {
  bands: BottlePriceBand[]
  sweetSpot: string | null
  valueId?: string
  splurgeId?: string
}) {
  const lowest = Math.min(...bands.flatMap((band) => band.wines.map((wine) => wine.enjoyment)))
  const step = lowest >= 6 ? 1 : 2
  const floor = Math.min(6, Math.floor(lowest / step) * step)
  const at = (score: number) => `${((score - floor) / (10 - floor)) * 100}%`
  const ticks: number[] = []
  for (let tick = floor; tick <= 10; tick += step) ticks.push(tick)

  return (
    <div className="price-plot">
      <div className="price-plot-grid" aria-hidden="true">
        {ticks.map((tick) => (
          <div className="price-plot-line" style={{ bottom: at(tick) }} key={tick}>
            <span>{tick}</span>
          </div>
        ))}
      </div>
      <ol role="list" className="price-plot-bands" aria-label="Average enjoyment by bottle price">
        {bands.map((band) => (
          <li className={`price-band${band.label === sweetSpot ? ' is-sweet' : ''}`} key={band.label}>
            <div className="price-band-plot" aria-hidden="true">
              {/* One wine is not an average: its dot says it all. */}
              {band.avg != null && band.count > 1 && (
                <span className="price-average" style={{ bottom: at(band.avg) }} />
              )}
              {dotOffsets(band.wines).map(({ wine, offset }) => {
                // One wine can be both: it gets both marks.
                const marks = [wine.id === splurgeId && ' is-splurge', wine.id === valueId && ' is-value'].filter(Boolean)
                return (marks.length ? marks : ['']).map((mark) => (
                  <span
                    className={`price-dot${mark}`}
                    style={{ bottom: at(wine.enjoyment), left: `calc(50% + ${offset}px)` }}
                    key={`${wine.id}${mark}`}
                  />
                ))
              })}
            </div>
            <span className="price-band-label">{band.label}</span>
            <span className="price-band-avg">
              {band.avg != null && (
                <>
                  {band.count === 1 ? formatAverageNumber(band.wines[0]!.enjoyment) : band.avg.toFixed(1)}
                  <span className="visually-hidden">
                    {band.label === sweetSpot ? ' out of 10, your sweet spot,' : ' out of 10,'}
                  </span>
                </>
              )}
            </span>
            <span className="price-band-count">{band.count === 0 ? 'No wines' : wineCount(band.count)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** How many wines landed on each whole score, 1 to 10. Scores are counted, so columns, not a line. */
export function ScoreColumns({ spread, showPeaks }: { spread: ScoreSpread; showPeaks: boolean }) {
  const most = Math.max(...spread.counts, 1)
  // A small cellar gets a low chart, not one wine as a tall column.
  const room = Math.min(most * 26, 104)
  return (
    <ol
      role="list"
      className="score-columns"
      aria-label="Wines on each score"
      style={{ '--column-room': `${room}px` } as CSSProperties}
    >
      {spread.counts.map((count, index) => {
        const score = index + 1
        return (
          <li className={`score-column${showPeaks && spread.peaks.includes(score) ? ' is-peak' : ''}`} key={score}>
            <span className="visually-hidden">{`Score ${score}: ${wineCount(count)}`}</span>
            <span className="score-column-plot" aria-hidden="true">
              {count > 0 && (
                <>
                  <span className="score-column-count">{count}</span>
                  <span className="score-column-bar" style={{ height: `${(count / most) * room}px` }} />
                </>
              )}
            </span>
            <span className="score-column-label" aria-hidden="true">
              {score}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** The cellar's mix as one bar. The table under it names every type and its count. */
export function TypeMixBar({ data }: { data: GroupDatum[] }) {
  return (
    <div className="type-mix" aria-hidden="true">
      {data.map((d) => (
        <span key={d.label} style={{ flexGrow: d.count, background: typeColor(d.label) }} />
      ))}
    </div>
  )
}

/** Below this many scored wines, "above your average" says nothing. */
const SCALE_MIN_RATED = 3

/**
 * Groups with their count and average score. The bar is the distance from the
 * person's own average, because averages of 7 to 9 look alike from zero.
 */
export function AverageTable({
  name,
  caption,
  data,
  overall,
  ratedTotal,
  reach,
  swatches = false,
}: {
  name: string
  caption: string
  data: GroupDatum[]
  overall: number
  ratedTotal: number
  /** The distance from the average that fills half the column, shared by all tables. */
  reach: number
  swatches?: boolean
}) {
  // One wine each: a list of single scores, so no bars, no averages, no repeated count.
  const singles = !swatches && allSingles(data)
  const scale = !singles && ratedTotal >= SCALE_MIN_RATED && data.length > 1
  return (
    <table className="insight-table">
      <caption className="visually-hidden">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{name}</th>
          {scale && (
            <th scope="col" className="is-scale">
              Against your average
            </th>
          )}
          <th scope="col" className="is-figure">
            {singles ? 'Score' : 'Average'}
          </th>
        </tr>
      </thead>
      <tbody>
        {data.map((d) => {
          const gap = d.avg - overall
          const shown = Math.abs(gap).toFixed(1)
          return (
            <tr key={d.label}>
              <th scope="row">
                {swatches && (
                  <span className="type-swatch" style={{ background: typeColor(d.label) }} aria-hidden="true" />
                )}
                {d.label}
                {!singles && (
                  <span className="insight-table-count">
                    {wineCount(d.count)}
                    {d.rated > 0 && d.rated < d.count ? `, ${d.rated} scored` : ''}
                  </span>
                )}
              </th>
              {scale && (
                <td className="is-scale">
                  {d.rated > 0 && (
                    <>
                      {shown !== '0.0' && <span
                        className={`average-bar${gap < 0 ? ' is-below' : ''}${d.rated === 1 ? ' is-single' : ''}`}
                        style={{ width: `${Math.min(Math.abs(gap) / reach, 1) * 46}%` }}
                        aria-hidden="true"
                      />}
                      <span className="visually-hidden">
                        {shown === '0.0' ? 'the same' : `${shown} ${gap < 0 ? 'below' : 'above'}`}
                      </span>
                    </>
                  )}
                </td>
              )}
              <td className={`is-figure${d.rated > 0 ? '' : ' is-missing'}`}>
                {d.rated > 0 ? formatAverageNumber(d.avg) : 'No score'}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
