import type { ReactNode } from 'react'
import { RANKING_PREFERENCE_OPTIONS } from '../lib/ranking'
import type { RankingPreference } from '../types'
import { IconCheck } from './icons/UiIcons'

interface Props {
  value: RankingPreference
  onChange: (preference: RankingPreference) => void
  disabled?: boolean
  /** Left out on its own settings page, where the nav bar already names it. */
  title?: string
  className?: string
  children?: ReactNode
}

/** One-tap choice, as in iOS Settings: a checkmark marks the current option. */
export function RankingPreferencePicker({
  value,
  onChange,
  disabled = false,
  title,
  className = '',
  children,
}: Props) {
  return (
    <section className={`account-section ranking-preference-block ${className}`.trim()}>
      {title && <h3>{title}</h3>}
      <div
        className="ranking-preference-list account-ranking-list"
        role="radiogroup"
        aria-label={title ?? 'Ranking preference'}
      >
        {RANKING_PREFERENCE_OPTIONS.map((option) => {
          const checked = value === option.value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              className={`ranking-preference-card ${checked ? 'active' : ''}`}
              disabled={disabled}
              aria-checked={checked}
              onClick={() => onChange(option.value)}
            >
              <span className="ranking-preference-copy">
                <span className="ranking-preference-title">{option.title}</span>
                <span className="ranking-preference-desc">{option.description}</span>
              </span>
              <span className="ranking-preference-check" aria-hidden="true">
                {checked && <IconCheck />}
              </span>
            </button>
          )
        })}
      </div>
      {children}
    </section>
  )
}
