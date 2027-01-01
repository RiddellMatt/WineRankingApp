import { IconCamera, IconLock, IconPen, IconPhoto } from './icons/UiIcons'
import { ViewfinderPicture } from './ViewfinderPicture'
import type { FinderMode } from '../lib/viewfinderCopy'

/** Where a photo comes from. */
export type PhotoSource = 'camera' | 'photos'

const MODES: readonly [FinderMode, string][] = [
  ['label', 'Label'],
  ['menu', 'Menu'],
  ['shelf', 'Shelf'],
]

/** What the round button is called. It shows only a camera. */
const BUTTON_NAME: Record<FinderMode, string> = {
  label: 'Scan label',
  menu: 'Scan a menu',
  shelf: 'Scan a shop shelf',
}

interface Props {
  mode: FinderMode
  onMode: (mode: FinderMode) => void
  wish: boolean
  onWish: (wish: boolean) => void
  title: string
  detail: string
  /** The free plan has no room for this wine: the button goes to Pro. */
  locked: boolean
  /** A scan of this kind is being read: no second one until it ends. */
  busy: boolean
  /** Results or a failed scan are below: the buttons stay, the picture makes room. */
  compact: boolean
  onPick: (from: PhotoSource) => void
  onType: () => void
}

/** The Add tab's frame: what to scan, an example of it, and the camera. The picture is drawn, never a live camera. */
export function Viewfinder({ mode, onMode, wish, onWish, title, detail, locked, busy, compact, onPick, onType }: Props) {
  return (
    <section className={`finder${compact ? ' is-compact' : ''}`} aria-label="Add a wine or choose one">
      {!compact && (
        <div className="finder-stage">
          {mode === 'label' && (
            <div className="finder-saveas" role="group" aria-label="Save it as">
              <button type="button" aria-pressed={!wish} onClick={() => onWish(false)}>
                I tried it
              </button>
              <button type="button" aria-pressed={wish} onClick={() => onWish(true)}>
                Want to try
              </button>
            </div>
          )}
          <ViewfinderPicture mode={mode} />
          <div className="finder-words" aria-live="polite">
            <h2>{title}</h2>
            <p>{detail}</p>
          </div>
        </div>
      )}
      <div className="finder-modes" role="group" aria-label="What to scan">
        {MODES.map(([each, name]) => (
          <button key={each} type="button" aria-pressed={mode === each} onClick={() => onMode(each)}>
            {name}
          </button>
        ))}
      </div>
      <div className="finder-controls">
        <button type="button" className="finder-side" disabled={busy} onClick={() => onPick('photos')}>
          <IconPhoto size={24} /> Photos
        </button>
        <button
          type="button"
          className={`finder-shutter${locked ? ' is-locked' : ''}`}
          aria-label={locked ? 'Go Pro' : BUTTON_NAME[mode]}
          disabled={busy}
          onClick={() => onPick('camera')}
        >
          <span>{locked ? <IconLock size={30} /> : <IconCamera size={30} />}</span>
        </button>
        {mode === 'label' && (
          <button type="button" className="finder-side" onClick={onType}>
            <IconPen size={24} /> Type it in
          </button>
        )}
      </div>
    </section>
  )
}
