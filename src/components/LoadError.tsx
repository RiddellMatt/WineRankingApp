import { useRef } from 'react'
import { useKeepPlace } from '../lib/keepPlace'

interface Props {
  message: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
  busy?: boolean
  /** A second, quieter way on, under the message. */
  extra?: { label: string; onClick: () => void }
}

/** A failed load or action: one plain sentence and, when it can help, Try again. */
export function LoadError({ message, onRetry, retryLabel = 'Try again', className, busy, extra }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useKeepPlace(ref)
  return (
    <div ref={ref} className={`load-error${className ? ` ${className}` : ''}`} role="alert">
      <div>
        <p className="load-error-message">{message}</p>
        {extra && (
          <button type="button" className="link-btn load-error-extra" disabled={busy} onClick={extra.onClick}>
            {extra.label}
          </button>
        )}
      </div>
      {onRetry && (
        <button type="button" className="btn ghost small load-error-retry" disabled={busy} onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  )
}
