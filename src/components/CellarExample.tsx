import { CELLAR_EXAMPLE, CELLAR_EXAMPLE_CAPTION } from '../lib/cellarExample'
import { CellarImportLink } from './CellarImportLink'
import { IconCamera, IconChevron } from './icons/UiIcons'
import { ScoreReadout } from './ScoreSlider'

interface Props {
  /** Off once the person has removed it. The rest of the page stays. */
  example: boolean
  /** "Pick 3 wines you've loved": the quickest way to a first ranking. */
  onPickLoved: () => void
  onScan: () => void
  onRemove: () => void
  onImport: () => void
}

/** The empty cellar: what a ranked wine will look like, one main way to start and two others. */
export function CellarExample({ example, onPickLoved, onScan, onRemove, onImport }: Props) {
  const { rank, name, winery, score } = CELLAR_EXAMPLE

  return (
    <section className="cellar-example" aria-label="Your cellar is empty">
      {example && (
        <>
          <div className="cellar-example-top">
            <span>Example</span>
            <button type="button" className="cellar-example-remove" onClick={onRemove}>
              Remove example
            </button>
          </div>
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
        </>
      )}
      <p className="cellar-example-caption">{CELLAR_EXAMPLE_CAPTION}</p>
      <div className="cellar-example-actions">
        <button type="button" className="btn primary" onClick={onPickLoved}>
          Pick 3 wines you’ve loved
        </button>
      </div>
      <div className="cellar-ways">
        <button type="button" className="cellar-way" onClick={onScan}>
          <IconCamera size={20} />
          <span className="cellar-way-label">Scan a label</span>
          <IconChevron size={16} />
        </button>
        <CellarImportLink onClick={onImport} />
      </div>
    </section>
  )
}
