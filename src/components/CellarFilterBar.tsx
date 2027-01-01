import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SortKey, Wine, WineType } from '../types'
import type { TastingTagDef } from '../lib/tastingTags'
import { tastingTagLabel } from '../lib/tastingTags'
import { NO_CELLAR_FILTERS, countMatches, isPriceFilterActive, type CellarFilters, type PriceRange } from '../lib/cellarFilters'
import { wineTypePillClass } from '../lib/wineTypePill'
import { lockAppScroll } from '../lib/lockAppScroll'
import { useSheetDismiss } from '../lib/useSheetDismiss'
import { useTabTap } from '../lib/tabTap'
import { CellarSortMenu, type CellarSortOption } from './CellarSortMenu'
import { CloseButton } from './CloseButton'
import { IconClose, IconHeart, IconSearch } from './icons/UiIcons'

interface Props {
  search: string
  onSearchChange: (value: string) => void
  sortKey: SortKey
  sortOptions: CellarSortOption[]
  onSortChange: (key: SortKey) => void
  filters: CellarFilters
  onFiltersChange: (next: CellarFilters) => void
  tagOptions: TastingTagDef[]
  offerFavorites: boolean
  priceBounds: PriceRange | null
  /** Types that appear in the list; only these can be picked. */
  types: readonly WineType[]
  /** Every wine on this side of the cellar, before search and filters. */
  wines: readonly Wine[]
  /** How many of them the list shows now. */
  shown: number
}

const wineCount = (count: number) => `${count} ${count === 1 ? 'wine' : 'wines'}`

/** What narrows the list now, each with the filters that are left without it. */
function filtersOn(filters: CellarFilters, bounds: PriceRange | null): { key: string; label: string; without: CellarFilters }[] {
  const { favorites, type, price, tag } = filters
  const on = []
  if (favorites) on.push({ key: 'favorites', label: 'Favorites', without: { ...filters, favorites: false } })
  if (type !== 'All') on.push({ key: 'type', label: type, without: { ...filters, type: 'All' as const } })
  if (isPriceFilterActive(price, bounds)) on.push({ key: 'price', label: `$${price.min} to $${price.max}`, without: { ...filters, price: null } })
  if (tag != null) on.push({ key: 'tag', label: tastingTagLabel(tag), without: { ...filters, tag: null } })
  return on
}

/**
 * Search and order, pinned over the list however deep it is scrolled. The filters
 * are in a sheet; only the ones that are on take room here.
 */
export function CellarFilterBar(props: Props) {
  const { search, onSearchChange, sortKey, sortOptions, filters, onFiltersChange, priceBounds, wines, shown } = props
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const on = filtersOn(filters, priceBounds)

  return (
    <>
      <section className="cellar-bar" aria-label="Search, sort and filter">
        <div className="cellar-search">
          <IconSearch className="cellar-search-icon" size={18} />
          <input
            ref={inputRef}
            className="search cellar-search-input"
            type="search"
            enterKeyHint="search"
            placeholder="Search"
            aria-label="Search by name, winery, region or tag"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
          />
          {search && (
            <button
              type="button"
              className="cellar-search-clear"
              aria-label="Clear search"
              onClick={() => {
                onSearchChange('')
                inputRef.current?.focus()
              }}
            >
              <IconClose size={14} />
            </button>
          )}
        </div>
        <CellarSortMenu value={sortKey} options={sortOptions} filters={on.length} open={open} onOpen={() => setOpen(true)} />
      </section>

      {(on.length > 0 || search.trim() !== '') && (
        <div className="cellar-narrowed">
          <p role="status">
            <strong>{shown}</strong> of {wineCount(wines.length)}
          </p>
          {on.map(({ key, label, without }) => (
            <button key={key} type="button" className="cellar-filter-on" aria-label={`Remove filter ${label}`} onClick={() => onFiltersChange(without)}>
              {label}
              <IconClose size={10} />
            </button>
          ))}
        </div>
      )}

      {open && createPortal(<CellarViewSheet {...props} filtered={on.length > 0} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

/** Order and filters in one sheet. Every tap applies at once; the button says what it left. */
function CellarViewSheet({
  search,
  sortKey,
  sortOptions,
  onSortChange,
  filters,
  onFiltersChange,
  tagOptions,
  offerFavorites,
  priceBounds,
  types,
  wines,
  shown,
  filtered,
  onClose,
}: Props & { filtered: boolean; onClose: () => void }) {
  const sheet = useSheetDismiss({ onClose })
  const closeSheet = sheet.close
  useTabTap({ close: onClose, slideClose: () => void closeSheet(true) })
  const priceId = useId()

  useEffect(() => lockAppScroll(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void closeSheet()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeSheet])

  const priceLo = filters.price?.min ?? priceBounds?.min ?? 0
  const priceHi = filters.price?.max ?? priceBounds?.max ?? 0
  const typeChoices = types.length > 1 || filters.type !== 'All' ? types : []
  /** What the list would hold with this choice, given the search and the other filters. */
  const countWith = (choice: Partial<CellarFilters>) => countMatches(wines, search, { ...filters, ...choice }, priceBounds)

  function applyPriceRange(a: number, b: number) {
    if (!priceBounds) return
    const price = { min: Math.min(a, b), max: Math.max(a, b) }
    onFiltersChange({ ...filters, price: isPriceFilterActive(price, priceBounds) ? price : null })
  }

  function choice(label: string, on: boolean, choose: Partial<CellarFilters>, clear: Partial<CellarFilters>, mark?: ReactNode) {
    const count = countWith(choose)
    return (
      <button
        key={JSON.stringify(choose)}
        type="button"
        className={`cellar-view-option${on ? ' active' : ''}`}
        aria-pressed={on}
        aria-label={`${label}, ${wineCount(count)}`}
        onClick={() => onFiltersChange({ ...filters, ...(on ? clear : choose) })}
      >
        {mark}
        {label} <span className="cellar-view-count">{count}</span>
      </button>
    )
  }

  return (
    <div
      className={`modal-backdrop cellar-view-backdrop${sheet.closingClass}`}
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && void sheet.close()}
    >
      <div ref={sheet.sheetRef} className="modal cellar-view-sheet" role="dialog" aria-modal="true" aria-labelledby="cellar-view-title">
        <span className="sheet-grabber" aria-hidden="true" {...sheet.dragHandleProps} />
        <header className="cellar-view-header" {...sheet.dragHandleProps}>
          <h2 id="cellar-view-title">Sort and filter</h2>
          <CloseButton onClick={() => void sheet.close()} />
        </header>

        <div className="cellar-view-body">
          <h3>Order</h3>
          <div className="cellar-view-options" role="group" aria-label="Order">
            {sortOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`cellar-view-option${sortKey === option.key ? ' active' : ''}`}
                aria-pressed={sortKey === option.key}
                onClick={() => onSortChange(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>

          {(offerFavorites || typeChoices.length > 0) && (
            <>
              <h3>Show only</h3>
              <div className="cellar-view-options" role="group" aria-label="Show only">
                {offerFavorites &&
                  choice('Favorites', filters.favorites, { favorites: true }, { favorites: false }, <IconHeart className="cellar-view-heart" size={16} filled />)}
                {typeChoices.map((type) =>
                  choice(
                    type,
                    filters.type === type,
                    { type },
                    { type: 'All' },
                    <span className={`wine-type-dot ${wineTypePillClass(type).replace('type-', 'dot-')}`} aria-hidden="true" />,
                  ),
                )}
              </div>
            </>
          )}

          {priceBounds && (
            <>
              <h3>
                Price <span className="cellar-view-price">${priceLo} to ${priceHi}</span>
              </h3>
              <div className="cellar-view-range">
                <label htmlFor={`${priceId}-lo`}>From</label>
                <input id={`${priceId}-lo`} type="range" aria-valuetext={`$${priceLo}`} min={priceBounds.min} max={priceBounds.max} step={1} value={priceLo} onChange={(e) => applyPriceRange(Number(e.target.value), priceHi)} />
                <label htmlFor={`${priceId}-hi`}>To</label>
                <input id={`${priceId}-hi`} type="range" aria-valuetext={`$${priceHi}`} min={priceBounds.min} max={priceBounds.max} step={1} value={priceHi} onChange={(e) => applyPriceRange(priceLo, Number(e.target.value))} />
              </div>
              <p className="cellar-view-note">Glass or bottle price. Wines without a price are left out while this is set.</p>
            </>
          )}

          {tagOptions.length > 0 && (
            <>
              <h3>Tag</h3>
              <div className="cellar-view-options" role="group" aria-label="Tag">
                {tagOptions.map((tag) => choice(tag.label, filters.tag === tag.id, { tag: tag.id }, { tag: null }))}
              </div>
            </>
          )}
        </div>

        <footer className="cellar-view-footer">
          {filtered && (
            <button type="button" className="btn ghost" onClick={() => onFiltersChange(NO_CELLAR_FILTERS)}>
              Clear filters
            </button>
          )}
          <button type="button" className="btn primary" onClick={() => void sheet.close()}>
            Show {wineCount(shown)}
          </button>
        </footer>
      </div>
    </div>
  )
}
