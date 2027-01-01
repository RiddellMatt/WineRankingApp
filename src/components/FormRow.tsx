import { useId, useState, type ReactNode } from 'react'
import { IconChevron } from './icons/UiIcons'

interface Props {
  title: string
  /** What is filled in, or what a tap would add. */
  value: string
  /** `value` is something the person or a scan entered, not an invitation. */
  filled?: boolean
  /** Names the row's field for a screen reader (`aria-labelledby`). */
  titleId?: string
  children: ReactNode
}

/** One optional part of the wine form: a line that says what is in it, and opens to change it. */
export function FormRow({ title, value, filled = false, titleId, children }: Props) {
  const bodyId = useId()
  const [open, setOpen] = useState(false)
  // Once opened it stays mounted, so closing it can't drop text that isn't added yet.
  const [opened, setOpened] = useState(false)
  return (
    <div className={`form-row${open ? ' open' : ''}`}>
      <button
        type="button"
        className="form-row-head"
        aria-expanded={open}
        aria-controls={opened ? bodyId : undefined}
        onClick={() => {
          setOpened(true)
          setOpen((current) => !current)
        }}
      >
        <span className="form-row-title" id={titleId}>
          {title}
        </span>{' '}
        <span className={`form-row-value${filled ? ' filled' : ''}`}>{value}</span>
        <IconChevron className="ui-icon form-row-chevron" size={16} />
      </button>
      {opened && (
        // A value refused at save is never left in a closed line.
        <div className="form-row-body" id={bodyId} hidden={!open} onInvalidCapture={() => setOpen(true)}>
          {children}
        </div>
      )}
    </div>
  )
}
