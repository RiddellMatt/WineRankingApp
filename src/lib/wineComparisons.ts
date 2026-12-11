/** The most comparisons kept on one wine. */
export const MAX_COMPARED_WITH = 20

/**
 * Wines this one was compared with ("Which did you like more?"): earlier answers
 * plus new ones, without duplicates or the wine itself. Later edits add to the
 * list; they never clear it.
 */
export function mergeComparedWithIds(
  previous: unknown,
  added: readonly string[] = [],
  selfId?: string,
): string[] {
  const list = [...(Array.isArray(previous) ? previous : []), ...added]
  const ids = list.filter(
    (id): id is string => typeof id === 'string' && id.length > 0 && id !== selfId,
  )
  return [...new Set(ids)].slice(0, MAX_COMPARED_WITH)
}
