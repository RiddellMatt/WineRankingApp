import type { SortKey } from '../types'
import { IconSliders } from './icons/UiIcons'

export interface CellarSortOption {
  key: SortKey
  label: string
}

interface Props {
  value: SortKey
  options: CellarSortOption[]
  /** How many filters are on. */
  filters: number
  open: boolean
  onOpen: () => void
}

/** Says the list's order in words, and opens the sheet that changes it and narrows the list. */
export function CellarSortMenu({ value, options, filters, open, onOpen }: Props) {
  const label = options.find((option) => option.key === value)?.label ?? 'Recently added'
  return (
    <button
      type="button"
      className="cellar-order-btn"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`Sort by, ${label}. ${filters === 0 ? 'No filters' : filters === 1 ? '1 filter' : `${filters} filters`} on`}
      onClick={onOpen}
    >
      <span className="cellar-order-icon" aria-hidden="true">
        <IconSliders size={18} />
        {filters > 0 && <span className="cellar-order-count">{filters}</span>}
      </span>
      <span className="cellar-order-label">{label}</span>
    </button>
  )
}
