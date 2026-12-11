import { useState } from 'react'
import { cleanResetCode, RESET_CODE_LENGTH } from '../lib/passwordReset'

export type ResetCodeStatus = 'idle' | 'checking' | 'wrong'

interface ResetCodeFieldProps {
  value: string
  onChange: (code: string) => void
  /** Called once the last digit is in, by typing, paste or autofill. */
  onComplete: (code: string) => void
  status: ResetCodeStatus
  /** Goes up with each wrong code, so the tiles shake again. */
  attempt: number
  describedBy?: string
}

/**
 * The code from the reset email as six tiles. One real input sits over them,
 * so iOS can offer the code from Mail or Messages and a paste fills every tile.
 */
export function ResetCodeField({ value, onChange, onComplete, status, attempt, describedBy }: ResetCodeFieldProps) {
  const [focused, setFocused] = useState(false)
  const checking = status === 'checking'
  const active = Math.min(value.length, RESET_CODE_LENGTH - 1)

  return (
    <div className={`reset-code is-${status}`}>
      <input
        className="reset-code-input"
        type="text"
        name="code"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        enterKeyHint="go"
        aria-label={`${RESET_CODE_LENGTH}-digit code`}
        aria-invalid={status === 'wrong' ? true : undefined}
        aria-describedby={describedBy}
        autoFocus
        readOnly={checking}
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const next = cleanResetCode(e.target.value)
          onChange(next)
          if (next.length === RESET_CODE_LENGTH && next !== value) onComplete(next)
        }}
        // Keep the caret at the end, so tapping a tile never edits the middle.
        onSelect={(e) => {
          const input = e.currentTarget
          const end = input.value.length
          if (input.selectionStart !== end || input.selectionEnd !== end) input.setSelectionRange(end, end)
        }}
      />
      <div className="reset-code-tiles" aria-hidden="true" key={attempt}>
        {Array.from({ length: RESET_CODE_LENGTH }, (_, i) => {
          const digit = value[i]
          const isActive = focused && !checking && i === active && (value.length < RESET_CODE_LENGTH || i === RESET_CODE_LENGTH - 1)
          return (
            <span
              key={i}
              className={`reset-code-tile${digit ? ' is-filled' : ''}${isActive ? ' is-active' : ''}`}
            >
              {digit && <span key={digit} className="reset-code-digit">{digit}</span>}
            </span>
          )
        })}
      </div>
    </div>
  )
}
