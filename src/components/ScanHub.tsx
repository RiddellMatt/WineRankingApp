import { MenuScan } from './MenuScan'
import { IconCamera, IconPen } from './icons/UiIcons'
import type { AddWineDestination } from '../lib/addWine'
import type { RankingPreference, Wine, WineDraft } from '../types'
import type { TastePrior } from '../lib/tasteQuiz'
import type { FriendWine } from '../lib/friendRatings'
import type { ProLink } from '../lib/proLink'
import type { CellarSource } from '../lib/useAccountCellar'

interface Props {
  wines: Wine[]
  /** Where `wines` came from: scan results offer an update when the cellar loads after them. */
  cellarSource: CellarSource
  wishlist: Wine[]
  rankingPreference: RankingPreference
  pro: boolean
  signedIn: boolean
  userId?: string
  cloudConfigured: boolean
  onUpgrade: (source?: 'menu_scan' | 'shelf_scan') => void
  /** The server refused an AI scan for want of Pro while the screen says Pro (#603). `sentAt`: when it was sent, on the clock of `performance.now()`. */
  onProRefused?: (sentAt: number) => void
  /** Asks the store and the server again about a purchase the server missed. */
  onLinkPro?: () => Promise<ProLink>
  /** Scan one bottle's label from shelf results. */
  onScanBottle?: () => void
  onSaveWishlist: (wine: WineDraft) => void | Promise<void>
  onAddToCellar?: (wine: WineDraft) => void
  /** Start a new wine: straight to the camera, or straight to the form. */
  onAddWine: (destination: AddWineDestination, openScan: boolean) => void
  cellarFull?: boolean
  tastePrior?: TastePrior | null
  /** Open the taste quiz over scan results that have nothing to rank by. */
  onTakeTasteQuiz?: () => void
  friendWines?: readonly FriendWine[]
}

export function ScanHub({
  wines,
  cellarSource,
  wishlist,
  rankingPreference,
  pro,
  signedIn,
  userId,
  cloudConfigured,
  onUpgrade,
  onProRefused,
  onLinkPro,
  onScanBottle,
  onSaveWishlist,
  onAddToCellar,
  onAddWine,
  cellarFull = false,
  tastePrior = null,
  onTakeTasteQuiz,
  friendWines,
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
          Want to try it later? Save to your want-to-try list
        </button>
      </section>

      <MenuScan
        wines={wines}
        cellarSource={cellarSource}
        wishlist={wishlist}
        rankingPreference={rankingPreference}
        pro={pro}
        signedIn={signedIn}
        userId={userId}
        cloudConfigured={cloudConfigured}
        onUpgrade={onUpgrade}
        onProRefused={onProRefused}
        onLinkPro={onLinkPro}
        onScanBottle={onScanBottle}
        onSaveWishlist={onSaveWishlist}
        onAddToCellar={onAddToCellar}
        tastePrior={tastePrior}
        onTakeTasteQuiz={onTakeTasteQuiz}
        friendWines={friendWines}
      />
    </div>
  )
}
