import { IconClose } from './icons/UiIcons'

interface Props {
  onClick: () => void
  disabled?: boolean
  label?: string
}

/** Round sheet close button: a visible 30px circle inside a 44px tap area. */
export function CloseButton({ onClick, disabled = false, label = 'Close' }: Props) {
  return (
    <button type="button" className="sheet-close" onClick={onClick} disabled={disabled} aria-label={label}>
      <span className="sheet-close-disc" aria-hidden="true">
        <IconClose />
      </span>
    </button>
  )
}
