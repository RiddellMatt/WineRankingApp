import { EXAMPLE_RANKING } from '../lib/exampleRanking'

interface Props {
  onRemove: () => void
}

export function ExampleRanking({ onRemove }: Props) {
  return (
    <div className="example-ranking">
      <div className="example-ranking-head">
        <p className="example-ranking-kicker">Example</p>
        <button type="button" className="link-btn" onClick={onRemove}>
          Remove example
        </button>
      </div>
      <p className="example-ranking-note">A finished ranking, so you can see the order before you log a bottle.</p>
      <ol className="example-ranking-list">
        {EXAMPLE_RANKING.map((bottle, index) => (
          <li className="example-ranking-row" key={bottle.id}>
            <span className="example-ranking-place">{index + 1}</span>
            <span className="example-ranking-copy">
              <span className="example-ranking-name">{bottle.name}</span>
              <span className="example-ranking-meta">
                {bottle.winery} · {bottle.vintage}
                {bottle.favorite ? ' · Favorite' : ''}
              </span>
            </span>
            <span className="example-ranking-score">{bottle.score.toFixed(1)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
