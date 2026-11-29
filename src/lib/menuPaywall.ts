/**
 * The last free menu scan still shows the ranking. Reasons, taste, sharing,
 * and saving stay on Pro. `remaining` is the count left after this scan.
 */
export function menuScanDetailsLocked(pro: boolean, remaining: number | null | undefined): boolean {
  return !pro && remaining === 0
}
