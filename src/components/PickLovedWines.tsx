import { useEffect, useMemo, useState } from 'react'
import type { Wine, WineType } from '../types'
import {
  LOVED_DEFAULT_SCORE,
  LOVED_WINES,
  LOVED_WINES_TO_PICK,
  filterLovedWines,
  lovedWineToTried,
  type LovedWine,
} from '../lib/lovedWines'
import { lockAppScroll } from '../lib/lockAppScroll'
import { useTabTap } from '../lib/tabTap'
import { CloseButton } from './CloseButton'
import { ScoreSlider } from './ScoreSlider'
import { IconCheck, IconChevron } from './icons/UiIcons'

interface Props {
  /** Saves the picks to the cellar. Throws with a message people can read. */
  onSave: (wines: Wine[]) => Promise<void>
  /** Not listed: log it with the full form instead. */
  onAddOther: () => void
  onClose: () => void
}

const TYPES: (WineType | 'All')[] = ['All', 'Red', 'White', 'Rosé', 'Sparkling']

/**
 * First run: "Pick 3 wines you've loved", then a score for each, so a new
 * cellar opens with a ranking. A full-screen sheet in two steps, like the
 * taste quiz.
 */
export function PickLovedWines({ onSave, onAddOther, onClose }: Props) {
  const [step, setStep] = useState<'pick' | 'rate'>('pick')
  const [query, setQuery] = useState('')
  const [type, setType] = useState<WineType | 'All'>('All')
  const [picked, setPicked] = useState<string[]>([])
  const [scores, setScores] = useState<Record<string, number>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useTabTap({ close: onClose, busy: () => saving })
  useEffect(() => lockAppScroll(), [])

  const shown = useMemo(() => filterLovedWines(query, type), [query, type])
  const pickedWines = picked
    .map((key) => LOVED_WINES.find((w) => w.key === key))
    .filter((w): w is LovedWine => Boolean(w))
  const full = picked.length >= LOVED_WINES_TO_PICK

  function toggle(key: string) {
    setPicked((current) =>
      current.includes(key)
        ? current.filter((k) => k !== key)
        : current.length >= LOVED_WINES_TO_PICK
          ? current
          : [...current, key],
    )
  }

  async function save() {
    if (saving || !pickedWines.length) return
    setSaving(true)
    setError('')
    try {
      const now = Date.now()
      await onSave(
        pickedWines.map((w, i) => lovedWineToTried(w, scores[w.key] ?? LOVED_DEFAULT_SCORE, now - i)),
      )
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Those wines didn’t save. Try again.')
      setSaving(false)
    }
  }

  const count = picked.length
  const addLabel = count === 1 ? 'Add 1 wine to your cellar' : `Add ${count} wines to your cellar`

  return (
    <div className="taste-quiz loved-wines" role="dialog" aria-modal="true" aria-labelledby="loved-wines-title">
      <header className="taste-quiz-bar">
        {step === 'rate' ? (
          <button type="button" className="nav-back" onClick={() => setStep('pick')} disabled={saving}>
            <IconChevron className="ui-icon nav-back-chevron" size={22} />
            <span>Back</span>
          </button>
        ) : (
          <span />
        )}
        <span className="taste-quiz-count">{step === 'pick' ? '1 of 2' : '2 of 2'}</span>
        <CloseButton onClick={onClose} disabled={saving} label="Close" />
      </header>
      <div
        className="taste-quiz-progress"
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={1}
        aria-valuemax={2}
        aria-valuenow={step === 'pick' ? 1 : 2}
      >
        <div style={{ width: step === 'pick' ? '50%' : '100%' }} />
      </div>

      {step === 'pick' ? (
        <div className="taste-quiz-body" key="pick">
          <h2 id="loved-wines-title">Pick 3 wines you’ve loved</h2>
          <p className="taste-quiz-lead">Your cellar starts with a ranking, and Decanti learns what you like.</p>
          <input
            type="search"
            className="search loved-wines-search"
            placeholder="Search bottles"
            aria-label="Search bottles"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="cellar-chip-row loved-wines-types" role="toolbar" aria-label="Wine type">
            {TYPES.map((t) => (
              <button
                key={t}
                type="button"
                className={`cellar-chip${type === t ? ' active' : ''}`}
                aria-pressed={type === t}
                onClick={() => setType(t)}
              >
                {t}
              </button>
            ))}
          </div>
          {shown.length ? (
            <ul className="loved-wines-list">
              {shown.map((w) => {
                const on = picked.includes(w.key)
                return (
                  <li key={w.key}>
                    <button
                      type="button"
                      className={`loved-wine${on ? ' active' : ''}`}
                      aria-pressed={on}
                      disabled={!on && full}
                      onClick={() => toggle(w.key)}
                    >
                      <span className="loved-wine-text">
                        <span className="loved-wine-name">
                          {w.winery} {w.name}
                        </span>
                        <span className="loved-wine-meta">
                          {w.type} · {w.region}
                        </span>
                      </span>
                      <span className="loved-wine-check" aria-hidden="true">
                        {on && <IconCheck size={16} />}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="loved-wines-empty">No bottles match. Try another name, or add it yourself.</p>
          )}
          <button type="button" className="link-btn loved-wines-other" onClick={onAddOther}>
            Not listed? Add it yourself
          </button>
        </div>
      ) : (
        <div className="taste-quiz-body" key="rate">
          <h2 id="loved-wines-title">How much did you love them?</h2>
          <p className="taste-quiz-lead">Out of 10. You can change these later.</p>
          <ul className="loved-wines-rate">
            {pickedWines.map((w) => (
              <li key={w.key}>
                <p className="loved-wine-name">
                  {w.winery} {w.name}
                </p>
                <ScoreSlider
                  value={scores[w.key] ?? LOVED_DEFAULT_SCORE}
                  onChange={(value) => setScores((s) => ({ ...s, [w.key]: value }))}
                  label={`Score for ${w.winery} ${w.name}`}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      <footer className="taste-quiz-footer">
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {step === 'pick' ? (
          <button type="button" className="btn primary" disabled={count === 0} onClick={() => setStep('rate')}>
            {count === 0 ? 'Pick up to 3' : `Next: score ${count === 1 ? 'it' : 'them'} (${count} of 3)`}
          </button>
        ) : (
          <button type="button" className="btn primary" disabled={saving || count === 0} onClick={() => void save()}>
            {saving ? 'Adding…' : addLabel}
          </button>
        )}
      </footer>
    </div>
  )
}
