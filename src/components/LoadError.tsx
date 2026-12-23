import { useRef } from 'react'
import { useKeepPlace } from '../lib/keepPlace'
import { useSaysOffline } from '../lib/offlineSaid'

interface Props {
  message: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
  busy?: boolean
  /** A second, quieter way on, under the message. */
  extra?: { label: string; onClick: () => void }
  /** It stands for the whole page, so the offline pill needn't show too. */
  forPage?: boolean
  /** Something else says it to screen readers. */
  silent?: boolean
}

/** A failed load or action: one plain sentence and, when it can help, Try again. */
export function LoadError({ message, onRetry, retryLabel = 'Try again', className, busy, extra, forPage = false, silent = false }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useKeepPlace(ref)
  useSaysOffline(forPage)
  return (
    <div ref={ref} className={`load-error${className ? ` ${className}` : ''}`} role={silent ? undefined : 'alert'}>
      <p className="load-error-message">{message}</p>
      {onRetry && (
        <button type="button" className="btn ghost small load-error-retry" disabled={busy} onClick={onRetry}>
          {retryLabel}
        </button>
      )}
      {extra && (
        <button type="button" className="link-btn load-error-extra" disabled={busy} onClick={extra.onClick}>
          {extra.label}
        </button>
      )}
    </div>
  )
}
