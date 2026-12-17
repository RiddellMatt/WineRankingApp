import { MenuScan } from './MenuScan'
import { IconCamera, IconPen } from './icons/UiIcons'
import type { AddWineDestination } from '../lib/addWine'
import type { RankingPreference, Wine } from '../types'
import type { TastePrior } from '../lib/tasteQuiz'
import type { FriendWine } from '../lib/friendRatings'

interface Props {
  wines: Wine[]
  wishlist: Wine[]
  rankingPreference: RankingPreference
  pro: boolean
  signedIn: boolean
  cloudConfigured: boolean
  onUpgrade: (source?: 'menu_scan' | 'shelf_scan') => void
  /** Scan one bottle's label from shelf results. */
  onScanBottle?: () => void
  onSaveWishlist: (wine: Wine) => void | Promise<void>
  onAddToCellar?: (wine: Wine) => void
  isInCellar?: (wine: Pick<Wine, 'name' | 'winery' | 'vintage'>) => boolean
  /** Start a new wine: straight to the camera, or straight to the form. */
  onAddWine: (destination: AddWineDestination, openScan: boolean) => void
  cellarFull?: boolean
  tastePrior?: TastePrior | null
  friendWines?: readonly FriendWine[]
  guest?: boolean
  /** A wine-list photo taken from the cellar, to scan as soon as this tab opens. */
  pendingMenuFile?: File | null
  onPendingMenuFileTaken?: () => void
  onTakeTasteQuiz?: () => void
}

export function ScanHub({
  wines,
  wishlist,
  rankingPreference,
  pro,
  signedIn,
  cloudConfigured,
  onUpgrade,
  onScanBottle,
  onSaveWishlist,
  onAddToCellar,
  isInCellar,
  onAddWine,
  cellarFull = false,
  tastePrior = null,
  friendWines,
  guest = false,
  pendingMenuFile = null,
  onPendingMenuFileTaken,
  onTakeTasteQuiz,
}: Props) {
  return (
    <div className="scan-hub">
      <section className="scan-hub-add" aria-labelledby="scan-hub-add-title">
        <h2 id="scan-hub-add-title">Log a wine</h2>
        <p className="scan-hub-add-lead">
          {cellarFull
            ? 'Your free cellar is full. Go Pro to keep logging.'
            : 'Snap the label, or type the name and rate it.'}
        </p>
        <div className="scan-hub-add-actions">
          <button type="button" className="btn primary scan-hub-add-btn" onClick={() => onAddWine('tried', true)}>
            <IconCamera size={26} /> Scan label
          </button>
          <button type="button" className="btn ghost scan-hub-add-btn" onClick={() => onAddWine('tried', false)}>
            <IconPen size={26} /> Type it in
          </button>
        </div>
        <button type="button" className="link-btn scan-hub-wishlist" onClick={() => onAddWine('wishlist', false)}>
          Want to try it later? Save to your wishlist
        </button>
      </section>

      <MenuScan
        wines={wines}
        wishlist={wishlist}
        rankingPreference={rankingPreference}
        pro={pro}
        signedIn={signedIn}
        cloudConfigured={cloudConfigured}
        onUpgrade={onUpgrade}
        onScanBottle={onScanBottle}
        onSaveWishlist={onSaveWishlist}
        onAddToCellar={onAddToCellar}
        isInCellar={isInCellar}
        tastePrior={tastePrior}
        friendWines={friendWines}
        guest={guest}
        pendingFile={pendingMenuFile}
        onPendingFileTaken={onPendingMenuFileTaken}
        onTakeTasteQuiz={onTakeTasteQuiz}
      />
    </div>
  )
}
