import { useEffect, useRef, useState } from 'react'
import { IconChevron } from './icons/UiIcons'

/**
 * The choice of finding on Stats. At large text the row is wider than the
 * phone: it fades at the edge with more behind it, under a chevron, and the
 * chosen one always scrolls into view.
 */
export function StatsTabs<T extends string>({
  tabs,
  active,
  onPick,
}: {
  tabs: readonly T[]
  active: T
  onPick: (tab: T) => void
}) {
  const row = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ before: false, after: false })

  useEffect(() => {
    const element = row.current
    if (!element) return
    const look = () => {
      const before = element.scrollLeft > 2
      const after = element.scrollLeft + element.clientWidth < element.scrollWidth - 2
      setMore((was) => (was.before === before && was.after === after ? was : { before, after }))
    }
    look()
    element.addEventListener('scroll', look, { passive: true })
    // The text size can change while the app is open.
    const sizes = new ResizeObserver(look)
    sizes.observe(element)
    for (const child of element.children) sizes.observe(child)
    return () => {
      element.removeEventListener('scroll', look)
      sizes.disconnect()
    }
  }, [])

  useEffect(() => {
    const element = row.current
    const chosen = element?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!element || !chosen) return
    element.scrollLeft = chosen.offsetLeft - (element.clientWidth - chosen.offsetWidth) / 2
  }, [active])

  return (
    <div className={`stats-tabs${more.before ? ' has-before' : ''}${more.after ? ' has-after' : ''}`}>
      <div className="stats-tabs-row" role="group" aria-label="Stats by" ref={row}>
        {tabs.map((tab) => (
          <button type="button" key={tab} aria-pressed={tab === active} onClick={() => onPick(tab)}>
            {tab}
          </button>
        ))}
      </div>
      {more.before && <IconChevron className="ui-icon stats-tabs-before" size={18} />}
      {more.after && <IconChevron className="ui-icon stats-tabs-after" size={18} />}
    </div>
  )
}
