import { IconCheck } from './icons/UiIcons'

interface Props {
  label: string
  /** Nothing to share until the profile has loaded. */
  code?: string
  copied: boolean
  message: string
  onShare: () => void
  onCopy: () => void
}

/** Share or copy your invite link, on both Social tabs. */
export function InviteButtons({ label, code, copied, message, onShare, onCopy }: Props) {
  return (
    <>
      {code && (
        <div className="friends-invite-actions">
          <button type="button" className="btn primary" onClick={onShare}>
            {label}
          </button>
          <button type="button" className={`btn ghost invite-copy-btn ${copied ? 'is-copied' : ''}`} onClick={onCopy}>
            {copied ? (
              <>
                <IconCheck size={18} />
                Copied
              </>
            ) : (
              'Copy link'
            )}
            <span className="visually-hidden" aria-live="polite">
              {copied ? 'Invite link copied' : ''}
            </span>
          </button>
        </div>
      )}
      {message && <p className={message === 'Invite link copied.' ? 'auth-info' : 'form-error'}>{message}</p>}
    </>
  )
}
