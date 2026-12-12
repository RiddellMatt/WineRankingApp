import { IconClose } from './icons/UiIcons'

interface Props {
  year: number
  soFar: boolean
  onOpen: () => void
  /** Shown on the cellar banner, which can be put away for the year. */
  onDismiss?: () => void
}

/** The way into "Your year in wine", on the profile and the cellar. */
export function YearRecapEntry({ year, soFar, onOpen, onDismiss }: Props) {
  return (
    <div className="year-entry" role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onOpen()
      }
    }}>
      <span>
        <span className="year-entry-title">Your {year} in wine{soFar ? ' so far' : ''}</span>
        <span className="year-entry-sub">
          {/* The cellar banner is one line: the short version fits an iPhone SE. */}
          {onDismiss ? 'Your top bottles, grapes and places' : 'Your favorite bottles, grapes and places, ready to share'}
        </span>
      </span>
      {onDismiss ? (
        <button
          type="button"
          className="year-entry-dismiss"
          aria-label="Hide for this year"
          onClick={(e) => {
            e.stopPropagation()
            onDismiss()
          }}
        >
          <IconClose size={12} />
        </button>
      ) : (
        <span aria-hidden="true">→</span>
      )}
    </div>
  )
}
