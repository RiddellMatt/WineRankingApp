import { STORAGE_PREFIX } from '../brand'

/** Guests see the cellar nudge from this many tried wines. */
export const GUEST_NUDGE_FROM = 3
/** After "Not now", ask again once this many more wines are logged. */
export const GUEST_NUDGE_EVERY = 5

const DISMISSED_KEY = `${STORAGE_PREFIX}.guest-nudge-dismissed-at`

function dismissedAt(): number | null {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY)
    const value = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

/** Whether the cellar should ask a guest to save. `tick` only forces a re-read after a dismissal. */
export function guestNudgeDue(triedCount: number, _tick = 0, dismissed = dismissedAt()): boolean {
  if (triedCount < GUEST_NUDGE_FROM) return false
  return dismissed === null || triedCount >= dismissed + GUEST_NUDGE_EVERY
}

export function dismissGuestNudge(triedCount: number): void {
  try {
    localStorage.setItem(DISMISSED_KEY, String(triedCount))
  } catch {
    // The card comes back next launch.
  }
}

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
          Save your account
        </button>
        <button type="button" className="btn ghost" onClick={props.onDismiss}>
          Not now
        </button>
      </div>
    </section>
  )
}
