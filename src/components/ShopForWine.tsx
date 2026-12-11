import { useState } from 'react'
import { shopLinksAreAffiliate, shopRetailerName, shopUrl, type ShopTarget } from '../lib/shopLink'
import { openExternalUrl, openInSystemBrowser } from '../lib/openUrl'
import { nativePlatform } from '../lib/platform'
import { confirmShopAge, hasShopAgeConfirmation, shopTapAction } from '../lib/shopAge'
import { ShopAgeGate } from './ShopAgeGate'
import { IconGlobe } from './icons/UiIcons'

interface Props {
  target: ShopTarget
  wineName: string
  /** icon: globe button. text: plain link. button: secondary pill button. */
  variant: 'icon' | 'text' | 'button'
}

export function ShopForWine({ target, wineName, variant }: Props) {
  const [gateOpen, setGateOpen] = useState(false)
  const href = shopUrl(target)
  const retailer = shopRetailerName()
  const accessibleName =
    variant === 'icon' ? `Find ${wineName} on ${retailer}` : `Find a bottle, ${wineName}`

  async function openShop() {
    // Affiliate links open in Safari itself so the referral cookie outlives this visit.
    if (shopLinksAreAffiliate()) await openInSystemBrowser(href)
    else await openExternalUrl(href)
  }

  function onIosShop() {
    const action = shopTapAction('ios', hasShopAgeConfirmation())
    if (action === 'open') {
      void openShop()
      return
    }
    setGateOpen(true)
  }

  const className =
    variant === 'icon' ? 'icon-btn' : variant === 'button' ? 'btn ghost small' : 'link-btn shop-find-btn'
  const title = `Find ${wineName} on ${retailer}`

  const control =
    nativePlatform() === 'ios' ? (
      <button type="button" className={className} aria-label={accessibleName} title={title} onClick={onIosShop}>
        {variant === 'icon' ? <IconGlobe /> : 'Find a bottle'}
      </button>
    ) : (
      <a
        className={className}
        href={href}
        target="_blank"
        rel={
          shopLinksAreAffiliate() ? 'noopener noreferrer sponsored' : 'noopener noreferrer'
        }
        aria-label={accessibleName}
        title={title}
      >
        {variant === 'icon' ? <IconGlobe /> : 'Find a bottle'}
      </a>
    )

  return (
    <>
      {control}
      {gateOpen && (
        <ShopAgeGate
          wineName={wineName}
          retailerName={retailer}
          onConfirm={() => {
            confirmShopAge()
            setGateOpen(false)
            void openShop()
          }}
          onClose={() => setGateOpen(false)}
        />
      )}
    </>
  )
}
