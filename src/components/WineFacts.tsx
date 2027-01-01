import { wineTypePillClass } from '../lib/wineTypePill'
import type { Wine } from '../types'

/** Who made it, then its colour, grape and place. Wraps, never cut short. */
export function WineFacts({ wine }: { wine: Wine }) {
  const kind = [wine.varietal, wine.region].map((part) => part?.trim()).filter(Boolean).join(' · ') || wine.type
  return (
    <div className="wine-facts">
      {wine.winery?.trim() && <p className="wine-facts-winery">{wine.winery.trim()}</p>}
      {kind && (
        <p className="wine-facts-kind">
          {wine.type && (
            <span
              className={`wine-type-dot ${wineTypePillClass(wine.type).replace('type-', 'dot-')}`}
              role="img"
              aria-label={wine.type}
            />
          )}
          {kind}
        </p>
      )}
    </div>
  )
}
