import { formatWinePriceSummary } from '../lib/winePrice'
import type { Wine } from '../types'
import { formatWishlistDate } from '../lib/wishlist'
import { WineRowText } from './WineRowText'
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

export function WishlistCard({
  wine,
  onMarkTried,
  onEdit,
  onDelete,
  prediction = null,
  predictionLocked = false,
  onUpgrade,
}: Props) {
  const priceLabel = formatWinePriceSummary(wine)

  return (
    <li className="wishlist-card">
      <div className="wishlist-main">
        <WineRowText wine={wine} sayType />
        <p className="wishlist-meta">
          {priceLabel && <span className="wishlist-price">{priceLabel}</span>}
          <span className="wishlist-saved">Saved {formatWishlistDate(wine.addedAt)}</span>
        </p>
        {wine.notes && <p className="wine-notes">“{wine.notes}”</p>}
        <PredictedScore prediction={prediction} locked={predictionLocked} onUpgrade={onUpgrade} compact />
      </div>

      {/* None is red: with a row per wine, that would be a red button on every one. */}
      <div className="wishlist-actions">
        <button type="button" className="btn ghost small" onClick={onMarkTried}>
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
