interface Props {
  /** What friends see now; blank when there is no name. */
  name: string
  onChoose: () => void
  onDismiss: () => void
}

/** Asks someone whose name nobody chose to pick one, on Profile and Friends. When it shows: `lib/namePrompt.ts`. */
export function NamePromptCard({ name, onChoose, onDismiss }: Props) {
  return (
    <section className="taste-quiz-prompt name-prompt" aria-labelledby="name-prompt-title">
      <h2 id="name-prompt-title" className="taste-quiz-prompt-title">
        Choose the name friends see
      </h2>
      <p className="taste-quiz-prompt-lead">
        {name ? `Friends see “${name}” right now.` : 'Friends see no name for you right now.'}
      </p>
      <div className="taste-quiz-prompt-actions">
        <button type="button" className="btn ghost taste-quiz-prompt-start" onClick={onChoose}>
          Choose name
        </button>
        <button type="button" className="btn ghost" onClick={onDismiss}>
          Not now
        </button>
      </div>
    </section>
  )
}
