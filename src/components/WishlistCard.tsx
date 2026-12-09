import { formatWinePriceSummary } from '../lib/winePrice'
import type { Wine } from '../types'
import { formatWishlistDate } from '../lib/wishlist'
import { ShopForWine } from './ShopForWine'
import { PredictedScore } from './PredictedScore'
import { IconPencil, IconTrash } from './icons/UiIcons'
import type { ScorePrediction } from '../lib/predictScore'

interface Props {
  wine: Wine
  onMarkTried: () => void
  onEdit: () => void
  onDelete: () => void
  prediction?: ScorePrediction | null
  predictionLocked?: boolean
  onUpgrade?: () => void
}

const TYPE_CLASS: Record<string, string> = {
  Red: 'type-red',
  White: 'type-white',
  'Rosé': 'type-rose',
  Sparkling: 'type-sparkling',
  Orange: 'type-orange',
  Dessert: 'type-dessert',
  Fortified: 'type-fortified',
}

export function WishlistCard({
  wine,
  onMarkTried,
  onEdit,
  onDelete,
  prediction = null,
  predictionLocked = false,
  onUpgrade,
}: Props) {
  const meta = [wine.varietal, wine.region].filter(Boolean).join(' · ')
  const priceLabel = formatWinePriceSummary(wine)

  return (
    <li className="wishlist-card">
      <div className="wishlist-main">
        <div className="wine-title-row">
          <h3 className="wine-name">
            {wine.name}
            {wine.vintage && <span className="wine-vintage"> {wine.vintage}</span>}
          </h3>
          <span className={`type-pill ${TYPE_CLASS[wine.type] ?? ''}`}>{wine.type}</span>
        </div>
        {wine.winery && <p className="wine-winery">{wine.winery}</p>}
        {meta && <p className="wine-meta">{meta}</p>}
        <p className="wishlist-meta">
          {priceLabel && <span className="wishlist-price">{priceLabel}</span>}
          <span className="wishlist-saved">Saved {formatWishlistDate(wine.addedAt)}</span>
        </p>
        {wine.notes && <p className="wine-notes">“{wine.notes}”</p>}
        <PredictedScore prediction={prediction} locked={predictionLocked} onUpgrade={onUpgrade} compact />
      </div>

      {/* One main action, one secondary, then edit and remove as icons. */}
      <div className="wishlist-actions">
        <button type="button" className="btn primary small" onClick={onMarkTried}>
          Mark as tried
        </button>
        <ShopForWine target={wine} wineName={wine.name} variant="button" />
        <span className="wishlist-actions-end">
          <button type="button" className="icon-btn" onClick={onEdit} aria-label={`Edit ${wine.name}`} title="Edit">
            <IconPencil />
          </button>
          <button
            type="button"
            className="icon-btn danger"
            onClick={onDelete}
            aria-label={`Remove ${wine.name}`}
            title="Remove"
          >
            <IconTrash />
          </button>
        </span>
      </div>
    </li>
  )
}
