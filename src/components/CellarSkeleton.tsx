/** Placeholder rows shaped like the list's rows while the cellar loads. */
export function CellarSkeleton() {
  return (
    <ol className="wine-list cellar-skeleton" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <li className="cellar-skeleton-row" key={row}>
          <span className="skeleton skeleton-avatar" />
          <span className="cellar-skeleton-lines">
            <span className="skeleton skeleton-line" style={{ width: row % 2 ? '58%' : '74%' }} />
            <span className="skeleton skeleton-line skeleton-line-short" />
          </span>
          <span className="skeleton cellar-skeleton-score" />
        </li>
      ))}
    </ol>
  )
}
