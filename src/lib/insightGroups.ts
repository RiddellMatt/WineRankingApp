/** Wines grouped by type, place or grape on Stats. */
export interface GroupDatum {
  label: string
  count: number
  /** How many of them have a score: what the average rests on. */
  rated: number
  avg: number
}

export const wineCount = (count: number) => (count === 1 ? '1 wine' : `${count} wines`)

/** Whether every group is a single wine: a list of scores, not of averages. */
export const allSingles = (data: GroupDatum[]) => data.every((d) => d.count === 1)
