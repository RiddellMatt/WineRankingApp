type Props =
  | { variant: 'cellar'; count: number; onSave: () => void; onDismiss: () => void }
  | { variant: 'social'; onSave: () => void }
  | { variant: 'code'; place: 'cellar' | 'social'; email: string; onEnter: () => void }

/** Asks a guest to save their account: in the cellar after a few wines, and in place of Social. */
export function GuestSaveCard(props: Props) {
  // They have asked to save it by email: only the code is missing (#931).
  if (props.variant === 'code') {
    const social = props.place === 'social'
    const block = social ? 'feed-invite' : 'taste-quiz-prompt'
    return (
      <section className={`${block} guest-save-code${social ? ' guest-save-social' : ''}`} aria-labelledby="guest-save-code-title">
        <h2 id="guest-save-code-title" className={`${block}-title`}>
          Finish saving your account
        </h2>
        <p className={`${block}-lead`}>
          Enter the code we sent to {props.email}. Until then you&apos;re still a guest: deleting Decanti or changing phones
          would lose your wines.
        </p>
        <div className={`${block}-actions`}>
          <button type="button" className={social ? 'btn primary' : 'btn ghost taste-quiz-prompt-start'} onClick={props.onEnter}>
            Enter code
          </button>
        </div>
      </section>
    )
  }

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
