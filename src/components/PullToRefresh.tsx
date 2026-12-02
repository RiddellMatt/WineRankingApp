export function PullRefreshIndicator({
  offset,
  refreshing,
  pulling,
  ready,
}: {
  offset: number
  refreshing: boolean
  pulling: boolean
  ready: boolean
}) {
  const label = refreshing ? 'Updating…' : offset <= 0 ? '' : ready ? 'Release to refresh' : 'Pull to refresh'
  return (
    <div
      className={[
        'pull-refresh',
        pulling ? 'is-pulling' : 'is-settling',
        refreshing ? 'is-refreshing' : '',
        ready ? 'is-ready' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ height: offset }}
      role="status"
      aria-live="polite"
      aria-hidden={offset <= 0}
    >
      <span className="pull-refresh-mark" aria-hidden="true" />
      <span className="pull-refresh-label">{label}</span>
    </div>
  )
}
