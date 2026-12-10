import { THEME_OPTIONS, type ThemePreference } from '../lib/themes'

interface Props {
  theme: ThemePreference
  disabled?: boolean
  onChange: (theme: ThemePreference) => void
}

const darkOption = THEME_OPTIONS.find((option) => option.id === 'classic')
const lightOption = THEME_OPTIONS.find((option) => option.id === 'light')

export function ThemePicker({ theme, disabled = false, onChange }: Props) {
  return (
    <div className="theme-picker">
      <button
        type="button"
        className={`theme-option ${theme === 'system' ? 'active' : ''}`}
        onClick={() => onChange('system')}
        aria-pressed={theme === 'system'}
        disabled={disabled}
      >
        <span className="theme-preview theme-preview-logo theme-preview-split" aria-hidden="true">
          <img src={lightOption?.previewSrc} alt="" className="theme-preview-img" />
          <img src={darkOption?.previewSrc} alt="" className="theme-preview-img" />
        </span>
        <span className="theme-option-copy">
          <span className="theme-option-label">Automatic</span>
          <span className="theme-option-desc">White by day, red at night, following your phone's setting</span>
        </span>
      </button>
      {THEME_OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          className={`theme-option ${theme === option.id ? 'active' : ''}`}
          onClick={() => onChange(option.id)}
          aria-pressed={theme === option.id}
          disabled={disabled}
        >
          <span className={`theme-preview${option.logoSrc ? ' theme-preview-logo' : ''}`} aria-hidden="true">
            <img src={option.previewSrc} alt="" className="theme-preview-img" />
          </span>
          <span className="theme-option-copy">
            <span className="theme-option-label">{option.label}</span>
            <span className="theme-option-desc">{option.description}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
