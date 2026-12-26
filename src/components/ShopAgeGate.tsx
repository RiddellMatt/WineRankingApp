import { useEffect } from 'react'
import { useTabTap } from '../lib/tabTap'
import { useDialogExit } from '../lib/useSheetDismiss'
import { lockAppScroll } from '../lib/lockAppScroll'
import { CloseButton } from './CloseButton'

interface Props {
  wineName: string
  retailerName: string
  onConfirm: () => void
  onClose: () => void
}

export function ShopAgeGate({ wineName, retailerName, onConfirm, onClose }: Props) {
  const exit = useDialogExit(onClose)
  useTabTap({ close: onClose, slideClose: exit.close })
  useEffect(() => lockAppScroll(), [])

  return (
    <div
      className={`modal-backdrop shop-age-backdrop${exit.closingClass}`}
      role="presentation"
      onClick={(event) => event.target === event.currentTarget && exit.close()}
    >
      <div className="modal shop-age-gate" role="dialog" aria-labelledby="shop-age-title">
        <div className="modal-header">
          <h2 id="shop-age-title">Are you 21 or older?</h2>
          <CloseButton onClick={exit.close} />
        </div>
        <div className="shop-age-body">
          <p>
            {retailerName === 'Wine-Searcher'
              ? `Wine-Searcher is a retailer search for ${wineName}.`
              : `This opens ${retailerName} to find ${wineName}.`}{' '}
            Confirm once on this device to open it.
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={exit.close}>
            Not now
          </button>
          <button type="button" className="btn primary" onClick={onConfirm}>
            I am 21 or older
          </button>
        </div>
      </div>
    </div>
  )
}
