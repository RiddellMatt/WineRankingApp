/** Wines grouped by type, place or grape on Stats. */
export interface GroupDatum {
  label: string
  count: number
  /** How many of them have a score: what the average rests on. */
  rated: number
  avg: number
}

export const wineCount = (count: number) => (count === 1 ? '1 wine' : `${count} wines`)

/**
 * The distance from the person's average as text, '0.0' when a group sits on
 * it: no bar is drawn then, and no note should describe one.
 */
export const gapText = (avg: number, overall: number) => Math.abs(avg - overall).toFixed(1)

/** Whether every group is a single wine: a list of scores, not of averages. */
export const allSingles = (data: GroupDatum[]) => data.every((d) => d.count === 1)
