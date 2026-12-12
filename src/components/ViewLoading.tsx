import { useEffect, useRef, useState } from 'react'

/**
 * Shown while a lazily loaded tab (Stats, Social, Profile) downloads on its
 * first open. Placeholder rows appear only if the load takes longer than a
 * blink, and when the tab arrives it fades in instead of popping, because
 * the fallback leaves a class on the scrolling content as it unmounts.
 */
export function ViewLoading() {
  const ref = useRef<HTMLDivElement>(null)
  const [showRows, setShowRows] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setShowRows(true), 120)
    const content = ref.current?.closest<HTMLElement>('.content')
    return () => {
      window.clearTimeout(timer)
      if (!content) return
      content.classList.remove('content--reveal')
      // Restart the animation even if it ran before.
      void content.offsetWidth
      content.classList.add('content--reveal')
      window.setTimeout(() => content.classList.remove('content--reveal'), 400)
    }
  }, [])

  return (
    <div ref={ref} className="view-loading" aria-busy="true" aria-label="Loading">
      {showRows && (
        <div className="view-loading-rows" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <span className="cellar-skeleton-row" key={row}>
              <span className="cellar-skeleton-lines">
                <span className="skeleton skeleton-line" style={{ width: row === 1 ? '52%' : '70%' }} />
                <span className="skeleton skeleton-line skeleton-line-short" />
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
