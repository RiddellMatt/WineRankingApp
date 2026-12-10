import { tasteSummary, type TastePrior } from '../lib/tasteQuiz'
import { TasteDisplay } from './TasteProfile'
import { IconChevron } from './icons/UiIcons'

interface Props {
  prior: TastePrior | null
  /** Own profile: offers the quiz, or a retake. Omit on someone else's profile. */
  onTakeQuiz?: () => void
}

/** The taste summary from the quiz, on profiles. */
export function TasteCard({ prior, onTakeQuiz }: Props) {
  if (!prior) {
    if (!onTakeQuiz) return null
    // A quiet row, not a second call to action: the Cellar card already asks.
    return (
      <button type="button" className="taste-card taste-card-empty" onClick={onTakeQuiz}>
        <span className="taste-card-empty-copy">
          <span className="taste-card-label">Your taste</span>
          <span className="taste-card-empty-text">Take the 60-second quiz to rank menus for you</span>
        </span>
        <IconChevron className="ui-icon taste-card-chevron" />
      </button>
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
