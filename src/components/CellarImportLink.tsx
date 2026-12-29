/** The empty cellar's way into the import sheet: one control, two lines. */
export function CellarImportLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="link-btn cellar-import-link" onClick={onClick}>
      <span className="cellar-import-link-label">Import your wines</span>
      <span className="cellar-import-link-detail">From a spreadsheet, Vivino or CellarTracker</span>
    </button>
  )
}
