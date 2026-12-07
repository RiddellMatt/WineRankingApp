import { useEffect, useId, useRef, useState } from 'react'
import type { SortKey, WineType, Wine } from '../types'
import type { TastingTagDef } from '../lib/tastingTags'
import { tastingTagLabel } from '../lib/tastingTags'
import { listedPrices } from '../lib/winePrice'
import { CellarSortMenu, type CellarSortOption } from './CellarSortMenu'

export interface PriceBounds {
  min: number
  max: number
}

export interface PriceFilterRange {
  min: number
  max: number
}

type FilterPanel = 'price' | 'tags'

interface Props {
  search: string
  onSearchChange: (value: string) => void
  sortKey: SortKey
  sortOptions: CellarSortOption[]
  onSortChange: (key: SortKey) => void
  typeFilter: WineType | 'All'
  onTypeFilter: (type: WineType | 'All') => void
  tagFilter: string | null
  onTagFilter: (tagId: string | null) => void
  tagOptions: TastingTagDef[]
  showTagFilter: boolean
  favoriteFilter: boolean
  onFavoriteFilterChange: (onlyFavorites: boolean) => void
  showFavoriteFilter: boolean
  priceBounds: PriceBounds | null
  priceFilter: PriceFilterRange | null
  onPriceFilterChange: (range: PriceFilterRange | null) => void
  /** Types that appear in the list; only these get a chip. */
  availableTypes: readonly WineType[]
}

function isPriceFilterActive(
  filter: PriceFilterRange | null,
  bounds: PriceBounds | null,
): boolean {
  if (!filter || !bounds) return false
  return filter.min > bounds.min || filter.max < bounds.max
}

export function CellarFilterBar({
  search,
  onSearchChange,
  sortKey,
  sortOptions,
  onSortChange,
  typeFilter,
  onTypeFilter,
  tagFilter,
  onTagFilter,
  tagOptions,
  showTagFilter,
  favoriteFilter,
  onFavoriteFilterChange,
  showFavoriteFilter,
  priceBounds,
  priceFilter,
  onPriceFilterChange,
  availableTypes,
}: Props) {
  const [openPanel, setOpenPanel] = useState<FilterPanel | null>(null)
  const barRef = useRef<HTMLElement>(null)
  const priceLoId = useId()
  const priceHiId = useId()

  const tagsActive = tagFilter != null
  const priceActive = isPriceFilterActive(priceFilter, priceBounds)

  const priceLo = priceFilter?.min ?? priceBounds?.min ?? 0
  const priceHi = priceFilter?.max ?? priceBounds?.max ?? 0

  useEffect(() => {
    if (!openPanel) return
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node
      if (barRef.current?.contains(target)) return
      setOpenPanel(null)
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenPanel(null)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [openPanel])

  function togglePanel(panel: FilterPanel) {
    setOpenPanel((current) => (current === panel ? null : panel))
  }

  function applyPriceRange(min: number, max: number) {
    if (!priceBounds) return
    const lo = Math.min(min, max)
    const hi = Math.max(min, max)
    if (lo <= priceBounds.min && hi >= priceBounds.max) {
      onPriceFilterChange(null)
      return
    }
    onPriceFilterChange({ min: lo, max: hi })
  }

  const typeChips: (WineType | 'All')[] =
    availableTypes.length > 1 ? ['All', ...availableTypes] : []
  if (typeFilter !== 'All' && !typeChips.includes(typeFilter)) typeChips.push(typeFilter)

  return (
    <section className="toolbar cellar-toolbar" ref={barRef}>
      <div className="cellar-search-row">
        <input
          className="search cellar-search-input"
          type="search"
          placeholder="Search your cellar"
          aria-label="Search by name, winery, region or tag"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              ;(e.currentTarget as HTMLInputElement).blur()
            }
          }}
        />
        <CellarSortMenu value={sortKey} options={sortOptions} onChange={onSortChange} layout="bar" />
      </div>

      <div className="cellar-chip-row" role="toolbar" aria-label="Filter cellar">
        {showFavoriteFilter && (
          <button
            type="button"
            className={`cellar-chip${favoriteFilter ? ' active' : ''}`}
            aria-pressed={favoriteFilter}
            onClick={() => onFavoriteFilterChange(!favoriteFilter)}
          >
            <span aria-hidden="true">♥</span> Favorites
          </button>
        )}
        {typeChips.map((t) => (
          <button
            key={t}
            type="button"
            className={`cellar-chip${typeFilter === t ? ' active' : ''}`}
            aria-pressed={typeFilter === t}
            onClick={() => onTypeFilter(t)}
          >
            {t}
          </button>
        ))}
        {priceBounds && (
          <button
            type="button"
            className={`cellar-chip${priceActive ? ' active' : ''}${openPanel === 'price' ? ' open' : ''}`}
            aria-expanded={openPanel === 'price'}
            onClick={() => togglePanel('price')}
          >
            {priceActive && priceFilter ? `$${priceFilter.min}–$${priceFilter.max}` : 'Price'} ▾
          </button>
        )}
        {showTagFilter && tagOptions.length > 0 && (
          <button
            type="button"
            className={`cellar-chip${tagsActive ? ' active' : ''}${openPanel === 'tags' ? ' open' : ''}`}
            aria-expanded={openPanel === 'tags'}
            onClick={() => togglePanel('tags')}
          >
            {tagsActive && tagFilter ? tastingTagLabel(tagFilter) : 'Tags'} ▾
          </button>
        )}
      </div>

      {openPanel && (
        <div className="cellar-filter-sheet" role="region" aria-label={`${openPanel} filter`}>
          {openPanel === 'price' && priceBounds && (
            <div className="cellar-filter-price">
              <p className="cellar-filter-price-readout">
                ${priceLo} – ${priceHi}
              </p>
              <label className="cellar-filter-range-label" htmlFor={priceLoId}>
                Minimum
              </label>
              <input
                id={priceLoId}
                type="range"
                min={priceBounds.min}
                max={priceBounds.max}
                step={1}
                value={priceLo}
                onChange={(e) => applyPriceRange(Number(e.target.value), priceHi)}
              />
              <label className="cellar-filter-range-label" htmlFor={priceHiId}>
                Maximum
              </label>
              <input
                id={priceHiId}
                type="range"
                min={priceBounds.min}
                max={priceBounds.max}
                step={1}
                value={priceHi}
                onChange={(e) => applyPriceRange(priceLo, Number(e.target.value))}
              />
              <p className="cellar-filter-price-note">
                A wine matches when its glass or bottle price is in range. Wines with neither
                price are hidden.
              </p>
              <button
                type="button"
                className="btn ghost cellar-filter-reset"
                onClick={() => {
                  onPriceFilterChange(null)
                  setOpenPanel(null)
                }}
              >
                Reset price
              </button>
            </div>
          )}

          {openPanel === 'tags' && (
            <ul className="cellar-filter-sheet-list">
              <li>
                <button
                  type="button"
                  className={`cellar-filter-sheet-option ${tagFilter === null ? 'active' : ''}`}
                  onClick={() => {
                    onTagFilter(null)
                    setOpenPanel(null)
                  }}
                >
                  All tags
                </button>
              </li>
              {tagOptions.map((tag) => (
                <li key={tag.id}>
                  <button
                    type="button"
                    className={`cellar-filter-sheet-option ${tagFilter === tag.id ? 'active' : ''}`}
                    onClick={() => {
                      onTagFilter(tag.id)
                      setOpenPanel(null)
                    }}
                  >
                    {tag.label}
                  </button>
                </li>
              ))}
            </ul>
          )}

        </div>
      )}
    </section>
  )
}

export function priceBoundsFromWines(wines: Wine[]): PriceBounds | null {
  const prices = wines.flatMap((wine) => listedPrices(wine))
  if (prices.length === 0) return null
  const min = Math.floor(Math.min(...prices))
  let max = Math.ceil(Math.max(...prices))
  if (min === max) max = min + 1
  return { min, max }
}

export function wineMatchesPriceFilter(
  wine: Wine,
  filter: PriceFilterRange | null,
  bounds: PriceBounds | null,
): boolean {
  if (!isPriceFilterActive(filter, bounds) || !filter) return true
  const prices = listedPrices(wine)
  if (prices.length === 0) return false
  return prices.some((price) => price >= filter.min && price <= filter.max)
}
