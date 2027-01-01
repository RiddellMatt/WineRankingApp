import type { ScorePrediction } from '../lib/predictScore'
import { formatScore, scoreTextStyle } from '../lib/scoreScale'
import { IconLock } from './icons/UiIcons'

interface Props {
  prediction: ScorePrediction | null
  /**
   * Free accounts see that a prediction exists, and unlock it with Pro.
   * Guesses from the taste quiz stay open to everyone.
   */
  locked?: boolean
  onUpgrade?: () => void
  compact?: boolean
  /** The vintage the score is for, when it isn't the one on the card. */
  ratedVintage?: number
  /** One line under the score slider, whose track shows the same score as a hollow mark. */
  line?: boolean
  /** On a scan result (#1017): a line of the wine's record with the hollow dot of a guess, not a box. */
  plain?: boolean
  /** What the guess rests on, in place of the usual words. */
  basisLine?: string
}

/** A likely score out of 10, with what the guess rests on. */
export function PredictedScore({ prediction, locked = false, onUpgrade, compact = false, ratedVintage, line = false, plain = false, basisLine }: Props) {
  if (!prediction) return null

  if (locked && !prediction.fromQuiz) {
    return (
      <button
        type="button"
        className={`predicted-score is-locked${compact ? ' is-compact' : ''}${line ? ' is-line' : ''}${plain ? ' is-plain' : ''}`}
        onClick={(e) => {
          e.stopPropagation()
          onUpgrade?.()
        }}
      >
        <IconLock size={14} />
        <span>See how much you&apos;d like it, from your ratings</span>
      </button>
    )
  }

  if (line) {
    return (
      <p className="predicted-score is-line">
        <span className="score-likely-mark" aria-hidden="true" />
        <span>
          Likely score <strong>{formatScore(prediction.score)}</strong>, based on {prediction.basis}.
        </span>
      </p>
    )
  }

  return (
    <p className={`predicted-score${compact ? ' is-compact' : ''}${plain ? ' is-plain' : ''}`}>
      {plain && !prediction.alreadyRated && <span className="score-likely-mark" aria-hidden="true" />}
      <span className="predicted-score-value score-text" style={scoreTextStyle(prediction.score)}>
        {formatScore(prediction.score)}
      </span>
      <span className="predicted-score-copy">
        <span className="predicted-score-line">
          {!prediction.alreadyRated
            ? 'Your likely score'
            : ratedVintage
              ? `Your score for the ${ratedVintage}`
              : 'Your score for this one'}
        </span>
        {!prediction.alreadyRated && (
          <span className="predicted-score-basis">{basisLine ?? `Based on ${prediction.basis}`}</span>
        )}
      </span>
    </p>
  )
}
