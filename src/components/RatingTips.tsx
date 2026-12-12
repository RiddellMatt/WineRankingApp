import { useState } from 'react'
import { compositeScore, getScoreWeights, RANKING_PREFERENCE_OPTIONS } from '../lib/ranking'
import { formatScore, scoreColor, scoreRgb } from '../lib/scoreScale'
import type { RankingPreference } from '../types'
import { IconChevron } from './icons/UiIcons'
import { SCALE_GUIDE, type Scale } from '../lib/ratingGuide'

/** The worked example: a wine you loved that cost too much. */
const EXAMPLE = { ratingEnjoyment: 8, ratingValue: 4 }

/** Relative luminance of #231f20, the White theme's text colour. */
const INK_LUMINANCE = 0.0144

/** Dark text on the light middle of the scale (amber to lime), white elsewhere. */
function chipTextColor(score: number): string {
  const { r, g, b } = scoreRgb(score)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  // Whichever of white or ink has more contrast on this chip.
  const onWhite = 1.05 / (luminance + 0.05)
  const onInk = (luminance + 0.05) / (INK_LUMINANCE + 0.05)
  return onInk > onWhite ? '#231f20' : '#fff'
}

function percent(weight: number): string {
  return `${Math.round(weight * 100)}%`
}

interface Props {
  rankingPreference: RankingPreference
  onOpenRankingPreference: () => void
}

export function RatingTips({ rankingPreference, onOpenRankingPreference }: Props) {
  const [scale, setScale] = useState<Scale>('enjoyment')

  return (
    <div className="rating-tips">
      <section className="account-section">
        <p className="rating-tips-lead">Every wine gets two scores, 1 to 10.</p>
        <p>
          <strong>Enjoyment:</strong> how much you liked drinking it, whatever it cost.
        </p>
        <p>
          <strong>Value:</strong> whether it was worth the price. It's optional: skip it when
          someone else paid or price shouldn't count.
        </p>
        <p>Scores move in quarter steps (7.25, 7.5…). Drag the bar, or tap the number to type.</p>
      </section>

      <section className="account-section">
        <h3>How your list is ordered</h3>
        <p>Your cellar ranks wines by a blend of the two scores.</p>
        <ul className="rating-tips-weights">
          {RANKING_PREFERENCE_OPTIONS.map((option) => {
            const w = getScoreWeights(option.value)
            const mine = option.value === rankingPreference
            return (
              <li key={option.value} className={mine ? 'is-mine' : undefined}>
                <span className="rating-tips-weight-name">
                  {option.title}
                  {mine && <span className="rating-tips-mine"> · yours</span>}
                </span>
                <span className="rating-tips-weight-split">
                  {w.enjoyment === w.value
                    ? 'Half each'
                    : `${percent(w.enjoyment)} enjoyment, ${percent(w.value)} value`}
                </span>
              </li>
            )
          })}
        </ul>
        <p>Skip value and the rank is just your enjoyment score.</p>
        <p className="rating-tips-example">
          Example: enjoyment {EXAMPLE.ratingEnjoyment}, value {EXAMPLE.ratingValue} ranks as{' '}
          {RANKING_PREFERENCE_OPTIONS.map((option, i) => (
            <span key={option.value}>
              {i > 0 && (i === RANKING_PREFERENCE_OPTIONS.length - 1 ? ' or ' : ', ')}
              <strong>{formatScore(compositeScore(EXAMPLE, option.value))}</strong> with{' '}
              {option.title}
            </span>
          ))}
          .
        </p>
        <button type="button" className="rating-tips-link" onClick={onOpenRankingPreference}>
          Change ranking preference
          <IconChevron size={16} />
        </button>
      </section>

      <section className="account-section">
        <h3>What each score means</h3>
        <div className="cellar-segment rating-tips-segment" role="group" aria-label="Scale">
          {(['enjoyment', 'value'] as const).map((s) => (
            <button
              key={s}
              type="button"
              className={`cellar-segment-btn ${scale === s ? 'active' : ''}`}
              aria-pressed={scale === s}
              onClick={() => setScale(s)}
            >
              {s === 'enjoyment' ? 'Enjoyment' : 'Value'}
            </button>
          ))}
        </div>
        <ol className="rating-tip-list" aria-label={`${scale === 'enjoyment' ? 'Enjoyment' : 'Value'} scale`}>
          {SCALE_GUIDE[scale].map((tip, i) => {
            const score = i + 1
            return (
              <li key={score}>
                <span
                  className="rating-tip-score"
                  style={{ background: scoreColor(score), color: chipTextColor(score) }}
                  aria-hidden="true"
                >
                  {score}
                </span>
                <span className="rating-tip-text">
                  <span className="visually-hidden">{score}: </span>
                  <span className="rating-tip-title">{tip.title}.</span> {tip.body}
                </span>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
