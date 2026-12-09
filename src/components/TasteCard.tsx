import { tasteSummary, type TastePrior } from '../lib/tasteQuiz'
import { TasteDisplay } from './TasteProfile'

interface Props {
  prior: TastePrior | null
  /** Own profile: offers the quiz, or a retake. Omit on someone else's profile. */
  onTakeQuiz?: () => void
}

/** The taste summary from the quiz, on profiles. */
export function TasteCard({ prior, onTakeQuiz }: Props) {
  if (!prior) {
    if (!onTakeQuiz) return null
    return (
      <section className="taste-card taste-card-empty">
        <span className="taste-card-label">Your taste</span>
        <p>Take the 60-second taste quiz so menu scans rank wines for you from the start.</p>
        <button type="button" className="btn primary small" onClick={onTakeQuiz}>
          Take the taste quiz
        </button>
      </section>
    )
  }

  return (
    <section className="taste-card" aria-label="Taste">
      <div className="taste-card-head">
        <div>
          <span className="taste-card-label">{onTakeQuiz ? 'Your taste' : 'Taste'}</span>
          <p className="taste-card-summary">{tasteSummary(prior)}</p>
        </div>
        {onTakeQuiz && (
          <button type="button" className="link-btn" onClick={onTakeQuiz}>
            Retake
          </button>
        )}
      </div>
      <TasteDisplay taste={prior.target} />
    </section>
  )
}
