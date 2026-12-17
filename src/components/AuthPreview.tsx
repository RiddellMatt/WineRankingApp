/**
 * What Decanti does, shown before anyone signs in: a wine list ranked
 * against a palate, in the same match badges the real scan uses. Marked as an
 * example; nothing here is the visitor's data.
 */
const ROWS = [
  { match: 94, tone: 'great', line: 'Rioja Reserva 2016', why: 'Like the Tempranillo you rated 9' },
  { match: 87, tone: 'great', line: 'Sancerre 2022', why: 'Crisp, dry whites suit you' },
  { match: 71, tone: 'good', line: 'Malbec 2021', why: 'Bolder than you usually like' },
] as const

export function AuthPreview() {
  return (
    <figure className="auth-preview" aria-label="Example: a restaurant wine list, ranked for one palate">
      <figcaption className="auth-preview-caption">
        <span className="auth-preview-kicker">Example</span> Snap the wine list. See what you’ll like.
      </figcaption>
      <ol className="auth-preview-list">
        {ROWS.map((row) => (
          <li key={row.line} className="auth-preview-row">
            <span className={`menu-score auth-preview-score ${row.tone}`} aria-label={`${row.match}% match`}>
              <span aria-hidden="true">{row.match}%</span>
            </span>
            <span className="auth-preview-text">
              <span className="auth-preview-line">{row.line}</span>
              <span className="auth-preview-why">{row.why}</span>
            </span>
          </li>
        ))}
      </ol>
    </figure>
  )
}
