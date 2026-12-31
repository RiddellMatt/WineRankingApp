import { IconChevron, IconWineList } from './icons/UiIcons'

/** The empty cellar's way into the import sheet: one control, two lines. */
export function CellarImportLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="cellar-way cellar-import-link" onClick={onClick}>
      <IconWineList size={20} />
      <span className="cellar-way-label">
        Import your wines
        <span className="cellar-way-detail">From a spreadsheet, Vivino or CellarTracker</span>
      </span>
      <IconChevron size={16} />
    </button>
  )
}
