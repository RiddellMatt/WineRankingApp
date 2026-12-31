import { wineTypePillClass } from '../lib/wineTypePill'
import type { Wine } from '../types'

/** A wine in a list, the same in Tried, Want to try and a friend's cellar. A fact that isn't known takes no room. */
export function WineRowText({ wine, sayType = false }: { wine: Wine; sayType?: boolean }) {
  return (
    <>
      <h3 className="wine-name">
        {wine.name}
        {wine.vintage && <span className="wine-vintage"> {wine.vintage}</span>}
      </h3>
      {wine.winery && <p className="wine-winery">{wine.winery}</p>}
      <p className="wine-meta">
        {/* Rows show the type as a coloured dot, and the details sheet says it. A row
            with no details sheet (Want to try) says it here, in words. */}
        <span
          className={`wine-type-dot ${wineTypePillClass(wine.type).replace('type-', 'dot-')}`}
          role={sayType ? undefined : 'img'}
          aria-label={sayType ? undefined : wine.type}
          aria-hidden={sayType || undefined}
        />
        {[sayType && wine.type, wine.varietal, wine.region].filter(Boolean).join(' · ') || wine.type}
      </p>
    </>
  )
}
