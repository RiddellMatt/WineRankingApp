/** The runs of posts each person opened with "Show more" (`foldRuns`), until the app closes. */
const opened = new Map<string, ReadonlySet<string>>()

/** What this person has opened, with `add` opened too. */
export function openedRuns(viewerId: string, add?: string): ReadonlySet<string> {
  let runs = opened.get(viewerId) ?? new Set<string>()
  if (add) opened.set(viewerId, (runs = new Set(runs).add(add)))
  return runs
}
