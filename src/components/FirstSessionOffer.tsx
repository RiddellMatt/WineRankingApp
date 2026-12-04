import { PRO_CONFIG } from '../config'
import { firstSessionPlanLabel } from '../lib/firstSessionOffer'
import { PRO_FEATURES } from '../lib/proOffer'
import { APP_NAME_PRO } from '../brand'
import { LegalDocLink } from './LegalDocLink'

interface Props {
  onDismiss: () => void
  onChoosePlan: () => void
}

export function FirstSessionOffer({ onDismiss, onChoosePlan }: Props) {
  const annual = PRO_CONFIG.annualPriceLabel
  const monthly = PRO_CONFIG.monthlyPriceLabel

  return (
    <section className="first-price" aria-label={APP_NAME_PRO}>
      <div className="first-price-head">
        <h2>{APP_NAME_PRO}</h2>
        <button type="button" className="link-btn" onClick={onDismiss}>
          Not now
        </button>
      </div>
      <ul className="account-pro-features">
        {PRO_FEATURES.map((feature) => (
          <li key={feature}>{feature}</li>
        ))}
      </ul>
      <p className="account-subscription-legal">{APP_NAME_PRO} · yearly or monthly, auto-renews</p>
      <div className="account-plan-choices">
        <button type="button" className="btn primary account-upgrade" onClick={onChoosePlan}>
          {firstSessionPlanLabel('annual', annual, monthly)}
        </button>
        <button type="button" className="btn ghost account-upgrade" onClick={onChoosePlan}>
          {firstSessionPlanLabel('monthly', annual, monthly)}
        </button>
      </div>
      <p className="account-legal-links">
        <LegalDocLink file="privacy.html">Privacy policy</LegalDocLink>
        <LegalDocLink file="terms.html">Terms of use</LegalDocLink>
      </p>
    </section>
  )
}
