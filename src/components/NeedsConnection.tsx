import { useSaysOffline } from '../lib/offlineSaid'

interface Props {
  title: string
  message: string
  onRetry?: () => void
}

/** In place of what only the server can show, so an empty list is never taken for the truth (#452). */
export function NeedsConnection({ title, message, onRetry }: Props) {
  useSaysOffline()
  return (
    <section className="empty">
      <h2>{title}</h2>
      <p>{message}</p>
      {onRetry && (
        <div className="empty-actions">
          <button type="button" className="btn ghost" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </section>
  )
}
