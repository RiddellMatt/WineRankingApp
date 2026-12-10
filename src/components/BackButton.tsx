import { IconChevron } from './icons/UiIcons'

interface Props {
  /** The screen this goes back to, as iOS names it: "More", "Friends". */
  label: string
  onClick: () => void
}

/** iOS-style back control: a left chevron and the previous screen's name, 44pt tall. */
export function BackButton({ label, onClick }: Props) {
  return (
    <button type="button" className="nav-back" onClick={onClick}>
      <IconChevron className="ui-icon nav-back-chevron" size={22} />
      <span>{label}</span>
    </button>
  )
}
