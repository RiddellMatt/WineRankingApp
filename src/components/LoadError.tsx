interface Props {
  message: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
}

/** A failed load or action: one plain sentence and, when it can help, Try again. */
export function LoadError({ message, onRetry, retryLabel = 'Try again', className }: Props) {
  return (
    <div className={`load-error${className ? ` ${className}` : ''}`} role="alert">
      <p className="load-error-message">{message}</p>
      {onRetry && (
        <button type="button" className="btn ghost small load-error-retry" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  )
}
