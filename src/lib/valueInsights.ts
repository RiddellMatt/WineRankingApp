import type { BottlePriceBand } from './insightHero'

/**
 * Value on Stats (Pro, DEVELOPMENT_PLAN #33): does spending more buy more
 * enjoyment for this person? Bottle prices only, in the same ranges as the
 * chart, so the headline can't say one thing and the figures another (#1116).
 */

/** Scored wines a price range needs before anything is claimed about it. */
export const VERDICT_MIN_IN_BAND = 3
/** Scored wines a price range needs before it has an average of its own. */
export const PLOT_MIN_IN_BAND = 2
/** Averages closer than this count as the same. */
export const SAME_WITHIN = 0.3

/** To the hundredth: averages can sit on a quarter step, so 0.25 must not round up to 0.3. */
export const gapBetween = (a: number, b: number) => Math.round((a - b) * 100) / 100

type Averaged = BottlePriceBand & { avg: number }
const atLeast = (bands: BottlePriceBand[], count: number) =>
  bands.filter((band): band is Averaged => band.avg != null && band.count >= count)

const bottles = (label: string) =>
  label.startsWith('Under') ? `bottles ${label.replace('Under', 'under')}` : `${label} bottles`

/**
 * How price and enjoyment go together, or null while nothing holds: too few
 * ranges with enough wines, or a figure on the chart that would argue with it.
 */
export function priceVerdict(bands: BottlePriceBand[]): string | null {
  const compared = atLeast(bands, VERDICT_MIN_IN_BAND)
  if (compared.length < 2) return null
  const averages = compared.map((band) => band.avg)
  const top = Math.max(...averages)
  // Every average on the chart, the ranges of two wines included.
  const plotted = atLeast(bands, PLOT_MIN_IN_BAND).map((band) => band.avg)
  if (gapBetween(Math.max(...plotted), Math.min(...plotted)) < SAME_WITHIN) {
    return 'You score cheaper and pricier bottles about the same'
  }
  // A range with a wine or two that scores higher still: no best to name.
  if (bands.some((band) => band.avg != null && band.avg > top)) return null

  const gap = gapBetween(averages[averages.length - 1]!, averages[0]!)
  if (gap >= SAME_WITHIN && plotted.every((avg, i) => i === 0 || avg >= plotted[i - 1]!)) {
    // A dearer bottle than any compared that scores lower argues with "spend more".
    const pricier = bands.slice(bands.indexOf(compared[compared.length - 1]!) + 1)
    if (pricier.some((band) => band.avg != null && band.avg < top)) return null
    return gap < 1 ? 'Pricier bottles score a little higher for you' : 'Spending more pays off for you'
  }
  if (gap <= -SAME_WITHIN && plotted.every((avg, i) => i === 0 || avg <= plotted[i - 1]!)) {
    return 'You enjoy cheaper bottles more'
  }
  const best = compared.filter((band) => gapBetween(top, band.avg) < SAME_WITHIN)
  if (best.length > 1) return null
  // A range of a wine or two that is level, or nearly: too close to call it.
  const close = (band: BottlePriceBand) =>
    band.avg != null && band.count < VERDICT_MIN_IN_BAND && gapBetween(top, band.avg) < SAME_WITHIN
  if (bands.some(close)) return null
  return `You score ${bottles(best[0]!.label)} best`
}
