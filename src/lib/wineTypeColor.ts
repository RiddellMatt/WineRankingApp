/** The colour in the glass, for swatches, dots and passport ink. The tokens are in index.css. */
const TYPE_COLORS: Record<string, string> = {
  Red: 'var(--type-red)',
  White: 'var(--type-white)',
  'Rosé': 'var(--type-rose)',
  Sparkling: 'var(--type-sparkling)',
  Orange: 'var(--type-orange)',
  Dessert: 'var(--type-dessert)',
  Fortified: 'var(--type-fortified)',
}

export const typeColor = (label: string) => TYPE_COLORS[label] ?? 'var(--text-faint)'
