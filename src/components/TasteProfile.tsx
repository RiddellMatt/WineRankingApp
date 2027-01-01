import type { PointerEvent } from 'react'
import { TASTE_AXES, type TasteProfile, type WineType } from '../types'
import { IconClose } from './icons/UiIcons'

/** Read-only pill-on-track rows, shown on wine cards. */
export function TasteDisplay({ taste }: { taste: TasteProfile }) {
  const rows = TASTE_AXES.filter((a) => taste[a.key] != null)
  if (rows.length === 0) return null
  return (
    <div className="taste-display">
      {rows.map((a) => {
        const value = taste[a.key]!
        return (
          <div className="taste-track-row" key={a.key}>
            <span className={`taste-end ${value < 50 ? 'strong' : ''}`}>{a.left}</span>
            <div className="taste-track">
              <div className="taste-pill" style={{ left: `${value}%` }} />
            </div>
            <span className={`taste-end right ${value >= 50 ? 'strong' : ''}`}>{a.right}</span>
          </div>
        )
      })}
    </div>
  )
}

/** Near enough to the middle that neither word is true. */
const MIDDLE = 5

/**
 * A wine's own page draws the same rows as a dot on a line: nothing there can be
 * dragged. A typical profile's dots are hollow, because nobody tasted it (DESIGN.md, Stats).
 */
export function TasteLines({ taste, typical }: { taste: TasteProfile; typical: boolean }) {
  return (
    <ul role="list" className={`taste-lines${typical ? ' is-typical' : ''}`}>
      {TASTE_AXES.filter((axis) => taste[axis.key] != null).map(({ key, left, right }) => {
        const value = taste[key]!
        return (
          <li key={key}>
            <span className="visually-hidden">{`${left} to ${right}: ${value} out of 100`}</span>
            <span aria-hidden="true" className={value < 50 - MIDDLE ? 'strong' : ''}>
              {left}
            </span>
            <span aria-hidden="true" className="taste-line">
              <span style={{ left: `${value}%` }} />
            </span>
            <span aria-hidden="true" className={value > 50 + MIDDLE ? 'strong right' : 'right'}>
              {right}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

interface InputProps {
  taste: TasteProfile
  wineType: WineType | null
  onChange: (taste: TasteProfile) => void
}

function stopScrollStealing(e: PointerEvent<HTMLInputElement>) {
  // Keep vertical drags on the slider from scrolling the page / modal (especially iOS WKWebView).
  e.stopPropagation()
}

/** Editable sliders for the wine form. Axes are optional; × clears one. */
export function TasteInput({ taste, wineType, onChange }: InputProps) {
  const axes = TASTE_AXES.filter((a) => !a.sparklingOnly || wineType === 'Sparkling')

  return (
    <div className="taste-input">
      {axes.map((a) => {
        const value = taste[a.key]
        const isSet = value != null
        return (
          <div className={`taste-slider-row ${isSet ? 'set' : ''}`} key={a.key}>
            <span className={`taste-end ${isSet && value < 50 ? 'strong' : ''}`}>{a.left}</span>
            <div className="taste-slider-track">
              <input
                type="range"
                tabIndex={-1}
                min="0"
                max="100"
                value={value ?? 50}
                aria-label={`${a.left} to ${a.right}`}
                onPointerDown={stopScrollStealing}
                onPointerMove={stopScrollStealing}
                onInput={(e) =>
                  onChange({ ...taste, [a.key]: Number(e.currentTarget.value) })
                }
                onChange={(e) => onChange({ ...taste, [a.key]: Number(e.target.value) })}
              />
              {!isSet && <span className="taste-unset-hint">slide to set</span>}
            </div>
            <span className={`taste-end right ${isSet && value >= 50 ? 'strong' : ''}`}>
              {a.right}
            </span>
            <button
              type="button"
              tabIndex={-1}
              className={`icon-btn taste-clear ${isSet ? '' : 'hidden'}`}
              aria-label={`Clear ${a.left}/${a.right}`}
              title="Clear"
              onClick={() => {
                const next = { ...taste }
                delete next[a.key]
                onChange(next)
              }}
            >
              <IconClose size={12} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
