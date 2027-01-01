import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconEllipsis } from './icons/UiIcons'

export interface MoreAction {
  label: string
  onSelect: () => void
  destructive?: boolean
}

/** The tap that closes the menu does nothing else: the click it ends in reaches nothing under the finger. */
function swallowClick() {
  const stop = (e: MouseEvent) => {
    done()
    // Enter or Space on a button is a click too, with no tap behind it.
    if (e.detail === 0) return
    e.preventDefault()
    e.stopPropagation()
  }
  const done = () => {
    document.removeEventListener('click', stop, true)
    document.removeEventListener('pointerdown', done, true)
    document.removeEventListener('pointercancel', done, true)
  }
  document.addEventListener('click', stop, true)
  // A scroll ends in no click: then the next tap is its own.
  document.addEventListener('pointerdown', done, true)
  document.addEventListener('pointercancel', done, true)
}

/** "…": the actions a row has but doesn't need to show. */
export function MoreMenu({ label, actions, disabled }: { label: string; actions: MoreAction[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [above, setAbove] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return
    // Two or three short rows: whichever half of the screen the button is in, the other half has room.
    setAbove(trigger.current.getBoundingClientRect().top > window.innerHeight * 0.45)
    menu.current.querySelector('button')?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (root.current?.contains(e.target as Node)) return
      setOpen(false)
      swallowClick()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const items = [...(menu.current?.querySelectorAll('button') ?? [])]
      const step = e.key === 'ArrowDown' ? 1 : -1
      items[(items.indexOf(document.activeElement as HTMLButtonElement) + step + items.length) % items.length]?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className={`more-menu${open ? ' is-open' : ''}`} ref={root}>
      <button
        ref={trigger}
        type="button"
        className="more-menu-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <IconEllipsis />
      </button>
      {open && (
        <div ref={menu} className={`more-menu-list${above ? ' is-above' : ''}`} role="menu" aria-label={label}>
          {actions.map((action) => (
            <button
              type="button"
              role="menuitem"
              className={action.destructive ? 'is-destructive' : undefined}
              key={action.label}
              onClick={() => {
                setOpen(false)
                trigger.current?.focus({ preventScroll: true })
                action.onSelect()
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
