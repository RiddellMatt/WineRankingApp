import { CELLAR_EXAMPLE, CELLAR_EXAMPLE_CAPTION } from '../lib/cellarExample'
import { ScoreReadout } from './ScoreSlider'

interface Props {
  /** "Pick 3 wines you've loved": the quickest way to a first ranking. */
  onPickLoved?: () => void
  onScan: () => void
  onRemove: () => void
  onImport?: () => void
}

export function CellarExample({ onPickLoved, onScan, onRemove, onImport }: Props) {
  const { rank, name, winery, score } = CELLAR_EXAMPLE

  return (
    <section className="empty cellar-empty cellar-example" aria-labelledby="cellar-example-title">
      <p className="cellar-example-kicker">Example</p>
      <div
        className="cellar-example-card"
        role="img"
        aria-label={`Example. Rank ${rank}. ${name}, ${winery}. ${score} out of 10.`}
      >
        <div className="rank-badge gold" aria-hidden="true">
          {rank}
        </div>
        <div className="cellar-example-main">
          <h3 id="cellar-example-title" className="wine-name">
            {name}
          </h3>
          <p className="wine-winery">{winery}</p>
        </div>
        <ScoreReadout value={score} />
      </div>
      <p className="cellar-example-caption">{CELLAR_EXAMPLE_CAPTION}</p>
      <div className="cellar-example-actions">
        {onPickLoved ? (
          <>
            <button type="button" className="btn primary" onClick={onPickLoved}>
              Pick 3 wines you’ve loved
            </button>
            <button type="button" className="btn ghost" onClick={onScan}>
              Scan a label
            </button>
          </>
        ) : (
          <button type="button" className="btn primary" onClick={onScan}>
            Scan a label
          </button>
        )}
        <button type="button" className="link-btn" onClick={onRemove}>
          Remove example
        </button>
      </div>
      {onImport && (
        <button type="button" className="link-btn cellar-import-link" onClick={onImport}>
          Import from Vivino or CellarTracker
        </button>
      )}
    </section>
  )
}
