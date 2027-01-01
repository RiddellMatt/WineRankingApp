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
  /** icon: globe button. text: plain link. button: secondary pill button. row: a full-width line that names the shop. */
  variant: 'icon' | 'text' | 'button' | 'row'
}

export function ShopForWine({ target, wineName, variant }: Props) {
  const [gateOpen, setGateOpen] = useState(false)
  const href = shopUrl(target)
  const retailer = shopRetailerName()
  const words = variant === 'row' ? `Find a bottle on ${retailer}` : 'Find a bottle'
  const accessibleName = variant === 'icon' ? `Find ${wineName} on ${retailer}` : `${words}, ${wineName}`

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

  const className = {
    icon: 'icon-btn',
    button: 'btn ghost small',
    text: 'link-btn shop-find-btn',
    row: 'wine-detail-row',
  }[variant]
  const label = (
    <>
      {(variant === 'icon' || variant === 'row') && <IconGlobe />}
      {variant !== 'icon' && words}
    </>
  )
  const title = `Find ${wineName} on ${retailer}`

  const control =
    nativePlatform() === 'ios' ? (
      <button type="button" className={className} aria-label={accessibleName} title={title} onClick={onIosShop}>
        {label}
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
        {label}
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
