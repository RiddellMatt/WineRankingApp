import { useState } from 'react'
import type { BottlePriceBand } from '../lib/insightHero'
import { formatScoreAverage } from '../lib/scoreScale'

export interface GroupDatum {
  label: string
  count: number
  avg: number
}

const TYPE_CHART_COLORS: Record<string, string> = {
  Red: '#c44d66',
  White: '#d4c48a',
  'Rosé': '#e89ab0',
  Sparkling: '#9ec4e8',
  Orange: '#e8a86a',
  Dessert: '#c9a0dc',
  Fortified: '#8b7355',
}

const FALLBACK_SLICE_COLOR = '#6a4a52'

function sliceColor(label: string): string {
  return TYPE_CHART_COLORS[label] ?? FALLBACK_SLICE_COLOR
}

export function TypeMixDonut({ data, total }: { data: GroupDatum[]; total: number }) {
  if (total === 0) {
    return <p className="insight-empty-copy">Log wines with a type to see your mix.</p>
  }

  let cursor = 0
  const stops = data
    .filter((d) => d.count > 0)
    .map((d) => {
      const pct = (d.count / total) * 100
      const start = cursor
      cursor += pct
      return `${sliceColor(d.label)} ${start}% ${cursor}%`
    })

  const gradient = stops.length > 0 ? `conic-gradient(from -90deg, ${stops.join(', ')})` : undefined

  return (
    <div className="type-mix-chart">
      <div
        className="type-mix-donut"
        style={gradient ? { background: gradient } : undefined}
        role="img"
        aria-label={`Wine types: ${data.map((d) => `${d.label} ${d.count}`).join(', ')}`}
      >
        <div className="type-mix-donut-hole">
          <span className="type-mix-total">{total}</span>
          <span className="type-mix-total-label">bottles</span>
        </div>
      </div>
      <ul className="type-mix-legend">
        {data.map((d) => (
          <li key={d.label}>
            <span className="type-mix-swatch" style={{ background: sliceColor(d.label) }} aria-hidden />
            <span className="type-mix-legend-label">{d.label}</span>
            <span className="type-mix-legend-value">
              {d.count}
              <span className="type-mix-legend-avg">{formatScoreAverage(d.avg)} avg</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * How many wines landed on each whole score, 1–10, as a line: the shape of
 * your ratings (usually a hump around your typical score) reads at a glance.
 * Tap a point to read its count; until then the readout names the peak.
 */
export function RatingLineChart({
  histogram,
  maxValue,
}: {
  histogram: { label: string; value: number; display: string }[]
  maxValue: number
}) {
  const [selected, setSelected] = useState<number | null>(null)
  const total = histogram.reduce((sum, d) => sum + d.value, 0)
  const peakIndex = histogram.reduce(
    (best, d, i) => (d.value > histogram[best].value ? i : best),
    0,
  )
  const n = histogram.length
  // Percent coordinates; the top 12% stays clear so the peak dot isn't clipped.
  const points = histogram.map((d, i) => ({
    x: ((i + 0.5) / n) * 100,
    y: 100 - (maxValue > 0 ? (d.value / maxValue) * 88 : 0),
  }))
  const line = points.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x},${pt.y}`).join(' ')
  const area = `${line} L${points[n - 1].x},100 L${points[0].x},100 Z`

  const wines = (count: number) => (count === 1 ? '1 wine' : `${count} wines`)
  const shown = selected ?? peakIndex
  const readout =
    total === 0
      ? 'No ratings yet'
      : selected == null
        ? `Most often ${histogram[peakIndex].label} · ${wines(histogram[peakIndex].value)}`
        : `Rated ${histogram[selected].label} · ${wines(histogram[selected].value)}`

  return (
    <div className="rating-line-chart">
      <p className="rating-line-readout" aria-live="polite">
        {readout}
      </p>
      <div className="rating-line-plot">
        <svg
          className="rating-line-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line className="rating-line-baseline" x1="0" y1="100" x2="100" y2="100" />
          {total > 0 && <path className="rating-line-area" d={area} />}
          <path className="rating-line-path" d={line} />
        </svg>
        {histogram.map((d, i) => (
          <button
            type="button"
            key={d.label}
            className={`rating-line-point${i === shown && total > 0 ? ' is-shown' : ''}${
              d.value === 0 ? ' is-zero' : ''
            }`}
            style={{ left: `${points[i].x}%`, top: `${points[i].y}%`, width: `${100 / n}%` }}
            aria-label={`Rated ${d.label}: ${wines(d.value)}`}
            aria-pressed={selected === i}
            onClick={() => setSelected((cur) => (cur === i ? null : i))}
          >
            <span className="rating-line-dot" aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="rating-line-labels" aria-hidden="true">
        {histogram.map((d) => (
          <span key={d.label}>{d.label}</span>
        ))}
      </div>
    </div>
  )
}

export function BottlePriceBands({ bands }: { bands: BottlePriceBand[] }) {
  return (
    <ol className="price-band-list" aria-label="Average enjoyment by bottle price">
      {bands.map((band) => {
        const width = band.avg == null ? 0 : Math.max((band.avg / 10) * 100, 6)
        const countLabel = band.count === 1 ? '1 bottle' : `${band.count} bottles`
        return (
          <li className={`price-band-row${band.count === 0 ? ' is-empty' : ''}`} key={band.label}>
            <span className="price-band-label">{band.label}</span>
            <div className="insight-ranked-track" aria-hidden="true">
              {width > 0 && <div className="insight-ranked-fill" style={{ width: `${width}%` }} />}
            </div>
            <span className="price-band-meta">
              <span className="price-band-score">
                {band.avg == null ? '—' : formatScoreAverage(band.avg)}
              </span>
              <span className="price-band-count">{countLabel}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function RankedBreakdown({
  title,
  data,
  emptyHint,
}: {
  title: string
  data: GroupDatum[]
  emptyHint: string
}) {
  if (data.length === 0) {
    return <p className="insight-empty-copy">{emptyHint}</p>
  }

  // Same layout as the price bands: the bar is the average score out of 10,
  // and the count sits under it, so one-bottle groups don't all look equal.
  return (
    <ol className="insight-ranked-list" aria-label={title}>
      {data.map((d, index) => (
        <li className="insight-ranked-row" key={d.label}>
          <span className="insight-ranked-rank">{index + 1}</span>
          <div className="insight-ranked-main">
            <span className="insight-ranked-label" title={d.label}>
              {d.label}
            </span>
            <div className="insight-ranked-track" aria-hidden="true">
              {d.avg > 0 && (
                <div
                  className="insight-ranked-fill"
                  style={{ width: `${Math.max((d.avg / 10) * 100, 6)}%` }}
                />
              )}
            </div>
          </div>
          <span className="insight-ranked-meta">
            <span className="insight-ranked-score">{d.avg > 0 ? formatScoreAverage(d.avg) : '—'}</span>
            <span className="insight-ranked-count">{d.count === 1 ? '1 wine' : `${d.count} wines`}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}
