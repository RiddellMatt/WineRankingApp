interface Props {
  onStart: () => void
  onDismiss: () => void
}

/** Cellar card that offers the taste quiz instead of opening it over the app on first launch. */
export function TasteQuizPrompt({ onStart, onDismiss }: Props) {
  return (
    <section className="taste-quiz-prompt" aria-labelledby="taste-quiz-prompt-title">
      <div className="taste-quiz-prompt-text">
        <p className="taste-quiz-prompt-kicker">Taste quiz · 60 seconds</p>
        <h2 id="taste-quiz-prompt-title" className="taste-quiz-prompt-title">
          Get wine lists ranked for you
        </h2>
        <p className="taste-quiz-prompt-lead">A few quick questions, no wine knowledge needed.</p>
      </div>
      <div className="taste-quiz-prompt-actions">
        <button type="button" className="btn ghost taste-quiz-prompt-start" onClick={onStart}>
          Take the quiz
        </button>
        <button type="button" className="btn ghost" onClick={onDismiss}>
          Not now
        </button>
      </div>
    </section>
  )
}
