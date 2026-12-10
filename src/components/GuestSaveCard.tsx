type Props =
  | { variant: 'cellar'; count: number; onSave: () => void; onDismiss: () => void }
  | { variant: 'social'; onSave: () => void }

/** Asks a guest to save their account: in the cellar after a few wines, and in place of Social. */
export function GuestSaveCard(props: Props) {
  if (props.variant === 'social') {
    return (
      <section className="feed-invite guest-save-social" aria-labelledby="guest-save-social-title">
        <h2 id="guest-save-social-title" className="feed-invite-title">
          Rank wines with friends
        </h2>
        <p className="feed-invite-lead">
          Save your account to add friends, see what they're drinking, and share your rankings. It takes one tap with
          Apple.
        </p>
        <div className="feed-invite-actions">
          <button type="button" className="btn primary" onClick={props.onSave}>
            Save your account
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="taste-quiz-prompt guest-save-cellar" aria-labelledby="guest-save-cellar-title">
      <p className="taste-quiz-prompt-kicker">{props.count} wines logged</p>
      <h2 id="guest-save-cellar-title" className="taste-quiz-prompt-title">
        Keep your cellar safe
      </h2>
      <p className="taste-quiz-prompt-lead">
        You're using Decanti as a guest. Add a login so your wines aren't lost if you delete the app or change phones.
      </p>
      <div className="taste-quiz-prompt-actions">
        <button type="button" className="btn ghost taste-quiz-prompt-start" onClick={props.onSave}>
          Save account
        </button>
        <button type="button" className="btn ghost" onClick={props.onDismiss}>
          Not now
        </button>
      </div>
    </section>
  )
}
