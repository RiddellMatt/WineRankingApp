import { useRef, useState, type ChangeEvent } from 'react'
import { MenuScan } from './MenuScan'
import { Viewfinder, type PhotoSource } from './Viewfinder'
import type { AddWineDestination } from '../lib/addWine'
import { useFreeScansLeft } from '../lib/freeScans'
import { useScanReturnPending } from '../lib/scanReturns'
import { menuScanSession } from '../lib/menuScanSession'
import { useOnline } from '../lib/useOnline'
import { compositeScore } from '../lib/ranking'
import { finderCopy, finderLocked, type FinderMode } from '../lib/viewfinderCopy'
import { planIsKnown } from '../pro'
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
  /** Start a new wine: with the photo of its label to read, or to type in. */
  onAddWine: (destination: AddWineDestination, label: File | null) => void
  /** The free plan has no room for another wine tried, or to try. */
  cellarFull?: boolean
  wishlistFull?: boolean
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
  wishlistFull = false,
  tastePrior = null,
  onTakeTasteQuiz,
  friendWines,
}: Props) {
  // A scan, or what came of it, is kept when the tab is left (#695): come back to its kind.
  const [mode, setMode] = useState<FinderMode>(() => {
    const { state, source } = menuScanSession(userId ?? null).view()
    if (state.phase === 'results') return state.source
    if (state.phase === 'failed') return state.mode
    return state.phase === 'scanning' ? source : 'label'
  })
  const [wish, setWish] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const photosRef = useRef<HTMLInputElement>(null)
  const freeScans = useFreeScansLeft(userId)
  const returnPending = useScanReturnPending(userId)

  const destination: AddWineDestination = wish ? 'wishlist' : 'tried'
  const online = useOnline()
  const facts = {
    online,
    mode,
    wish,
    tried: wines.length,
    cellarKnown: !signedIn || cellarSource !== 'none',
    rated: wines.some((wine) => compositeScore(wine, rankingPreference) > 0),
    quiz: tastePrior !== null,
    cellarFull,
    wishlistFull,
    shelfReady: signedIn && cloudConfigured && (pro || freeScans !== 0),
    // Not while the plan or the count is unknown, or a scan may still be given back: then the scan itself finds out.
    shelfNeedsPro: signedIn && !pro && userId !== undefined && planIsKnown(userId) && freeScans === 0 && !returnPending,
  }
  const locked = finderLocked(facts)
  const words = finderCopy(facts)

  function pickLabel(from: PhotoSource) {
    // No room: the way to Pro comes before the camera, not after the photo.
    if (locked) onAddWine(destination, null)
    else (from === 'camera' ? cameraRef : photosRef).current?.click()
  }

  function readLabel(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) onAddWine(destination, file)
  }

  return (
    <div className="scan-hub">
      <MenuScan
        finder={({ pick, reading, scanning, settled }) => (
          <Viewfinder
            mode={mode}
            onMode={setMode}
            wish={wish}
            onWish={setWish}
            title={mode === 'menu' && reading ? reading : words.title}
            detail={words.detail}
            locked={locked}
            busy={mode !== 'label' && scanning}
            compact={mode !== 'label' && settled}
            onPick={(from) => (mode === 'label' ? pickLabel(from) : pick(mode, from))}
            onType={() => onAddWine(destination, null)}
          />
        )}
        goProShown={locked}
        shelfLocked={locked && mode === 'shelf'}
        shelfNeedsPro={facts.shelfNeedsPro}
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
      {/* `capture` goes straight to the camera; without it the phone offers its photos. */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden data-scan="label-camera" onChange={readLabel} />
      <input ref={photosRef} type="file" accept="image/*" hidden data-scan="label-photos" onChange={readLabel} />
    </div>
  )
}
