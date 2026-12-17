interface Props {
  /** One true line from the person's own ratings. */
  hook: string
  onOpen: () => void
  onDismiss: () => void
}

/**
 * Cellar card for a free account whose ratings have just filled in Stats.
 * It leads to the Stats tab, where their own numbers sit behind Pro, rather
 * than opening a paywall over the moment they rated a wine.
 */
export function StatsReadyPrompt({ hook, onOpen, onDismiss }: Props) {
  return (
    <section className="taste-quiz-prompt stats-ready-prompt" aria-labelledby="stats-ready-prompt-title">
      <div className="taste-quiz-prompt-text">
        <p className="taste-quiz-prompt-kicker">Your stats</p>
        <h2 id="stats-ready-prompt-title" className="taste-quiz-prompt-title">
          Your taste profile is ready
        </h2>
        <p className="taste-quiz-prompt-lead">{hook}</p>
      </div>
      <div className="taste-quiz-prompt-actions">
        <button type="button" className="btn ghost taste-quiz-prompt-start" onClick={onOpen}>
          See my stats
        </button>
        <button type="button" className="btn ghost" onClick={onDismiss}>
          Not now
        </button>
      </div>
    </section>
  )
}
