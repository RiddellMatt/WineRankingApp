import { useMemo, useState } from 'react'
import { bottlePriceBands, bottleSweetSpot, cellarCounts, likedTypes, scoreSpread } from '../lib/insightHero'
import { allSingles, gapText, wineCount, type GroupDatum } from '../lib/insightGroups'
import { compositeScore, wineEnjoyment } from '../lib/ranking'
import { formatAverageNumber, formatScoreOutOf } from '../lib/scoreScale'
import { VALUE_MIN_PRICED, formatPrice, greatForLess, priceVerdict } from '../lib/valueInsights'
import { formatInsightWinePrice, splurgeLabel, topInsightWines, type InsightsLeaderKind } from '../lib/insightsLeaders'
import { InsightsLeadersModal } from './InsightsLeadersModal'
import { AverageTable, PriceScorePlot, ScoreColumns, TypeMixBar } from './InsightsVisuals'
import { IconChevron } from './icons/UiIcons'
import type { RankingPreference, Wine } from '../types'

interface Props {
  wines: Wine[]
  rankingPreference: RankingPreference
  onLogWine?: () => void
}

function groupBy(
  wines: Wine[],
  key: (w: Wine) => string,
  rankingPreference: RankingPreference,
): GroupDatum[] {
  const groups = new Map<string, Wine[]>()
  for (const w of wines) {
    const k = key(w).trim()
    if (!k) continue
    groups.set(k, [...(groups.get(k) ?? []), w])
  }
  return [...groups.entries()]
    .map(([label, ws]) => {
      const rated = ws.filter((w) => wineEnjoyment(w) > 0)
      return {
        label,
        count: ws.length,
        rated: rated.length,
        avg:
          rated.length === 0
            ? 0
            : rated.reduce((s, w) => s + compositeScore(w, rankingPreference), 0) / rated.length,
      }
    })
    // Most-tasted first; ties go to the higher average.
    .sort((a, b) => b.count - a.count || b.avg - a.avg)
}

/** A value rating already counts the price, so price is compared without it. */
const ENJOYMENT_ONLY = 'Prices are compared on enjoyment alone, without your value ratings.'

/** Priced wines the chart needs: one or two dots compare nothing. */
const PLOT_MIN_PRICED = 3

/** Places and grapes shown: the rest would be a list of single wines. */
const GROUPS_SHOWN = 6

/** "6 of 24 places, most tasted first." with what the hollow bars mean, when there are any. */
function breakdownNote(noun: string, total: number, shown: GroupDatum[], compares: boolean, overall: number): string {
  const bars = compares ? shown.filter((d) => d.rated > 0 && gapText(d.avg, overall) !== '0.0') : []
  const some = total > shown.length ? `${shown.length} of ${total} ${noun}` : ''
  if (noun !== 'types' && allSingles(shown)) {
    return some ? `${some}, one wine each so far, highest score first.` : 'One wine each so far.'
  }
  const parts = []
  if (some) parts.push(`${some}, most tasted first.`)
  if (bars.length > 0) parts.push('Bars to the right are above your average.')
  if (bars.some((d) => d.rated === 1)) parts.push('An outlined one rests on a single wine.')
  return parts.join(' ')
}

export function Insights({ wines, rankingPreference, onLogWine }: Props) {
  const [leadersOpen, setLeadersOpen] = useState<InsightsLeaderKind | null>(null)

  const insights = useMemo(() => {
    const rated = wines.filter((w) => compositeScore(w, rankingPreference) > 0)
    const byType = groupBy(wines, (w) => w.type, rankingPreference)
    const places = groupBy(wines, (w) => w.region, rankingPreference)
    const grapes = groupBy(wines, (w) => w.varietal, rankingPreference)
    const byRegion = places.slice(0, GROUPS_SHOWN)
    const byVarietal = grapes.slice(0, GROUPS_SHOWN)
    const overall =
      rated.length === 0 ? 0 : rated.reduce((sum, w) => sum + compositeScore(w, rankingPreference), 0) / rated.length
    const gaps = [...byType, ...byRegion, ...byVarietal]
      .filter((d) => d.rated > 0)
      .map((d) => Math.abs(d.avg - overall))
    const byValue = topInsightWines(wines, 'value', rankingPreference, 2)
    const bySplurge = topInsightWines(wines, 'splurge', rankingPreference, 2)
    return {
      // The best or dearest of one is no claim: it takes a second priced wine.
      bestValue: byValue.length > 1 ? byValue[0] : undefined,
      splurge: bySplurge.length > 1 ? bySplurge[0] : undefined,
      byType,
      byRegion,
      byVarietal,
      placeCount: places.length,
      grapeCount: grapes.length,
      liked: likedTypes(byType),
      // At least a point each way, so small differences look small.
      table: { overall, ratedTotal: rated.length, reach: Math.max(1, ...gaps) },
    }
  }, [wines, rankingPreference])

  const priceBands = useMemo(() => bottlePriceBands(wines), [wines])
  const sweetSpot = useMemo(() => bottleSweetSpot(priceBands), [priceBands])
  const counts = useMemo(() => cellarCounts(wines), [wines])
  // A value rating shifts a wine's cellar score, so price is compared on enjoyment alone.
  const priceDiffers = useMemo(
    () =>
      priceBands.some((band) =>
        band.wines.some(({ id, enjoyment }) => {
          const wine = wines.find((w) => w.id === id)
          return wine != null && compositeScore(wine, rankingPreference) !== compositeScore({ ratingEnjoyment: enjoyment })
        }),
      ),
    [priceBands, wines, rankingPreference],
  )
  const spread = useMemo(() => scoreSpread(wines, rankingPreference), [wines, rankingPreference])
  const verdict = useMemo(() => priceVerdict(wines), [wines])
  const forLess = useMemo(() => greatForLess(wines, 'region', rankingPreference), [wines, rankingPreference])

  const leadersWines = useMemo(
    () => (leadersOpen ? topInsightWines(wines, leadersOpen, rankingPreference, 3) : []),
    [leadersOpen, wines, rankingPreference],
  )

  if (wines.length === 0) {
    return (
      <section className="empty">
        <h2>No wines yet</h2>
        <p>Log a wine and your stats start here.</p>
        {onLogWine && (
          <button type="button" className="btn primary" onClick={onLogWine}>
            Log your first wine
          </button>
        )}
      </section>
    )
  }

  const { bestValue, splurge, liked, table } = insights
  const pricedCount = priceBands.reduce((sum, band) => sum + band.count, 0)
  const marked = (wine: Wine) => priceBands.some((band) => band.wines.some((dot) => dot.id === wine.id))
  // The chart marks a wine at its enjoyment; say so when its cellar score is another number.
  const enjoymentAside = (wine: Wine) => {
    const enjoyment = wineEnjoyment(wine)
    return enjoyment > 0 && formatScoreOutOf(enjoyment) !== formatScoreOutOf(compositeScore(wine, rankingPreference))
      ? ` (${formatAverageNumber(enjoyment)} for enjoyment)`
      : ''
  }
  const unrated = wines.length - spread.rated
  const compares = spread.rated >= 3
  const showPeaks = spread.rated >= 5 && spread.peaks.length <= 2
  const typesNote = breakdownNote(
    'types',
    insights.byType.length,
    insights.byType,
    compares && insights.byType.length > 1,
    table.overall,
  )
  const placesNote =
    insights.placeCount === 0
      ? 'Add regions when you log wines.'
      : breakdownNote('places', insights.placeCount, insights.byRegion, compares && insights.byRegion.length > 1, table.overall)
  const grapesNote =
    insights.grapeCount === 0
      ? 'Add varietals when you log wines.'
      : breakdownNote('grapes', insights.grapeCount, insights.byVarietal, compares && insights.byVarietal.length > 1, table.overall)

  return (
    <div className="insights">
      <section className="insight-section insight-answer">
        <p className="insight-lead">
          {wineCount(wines.length)} in your cellar.
          {spread.rated > 0 && (
            <>
              {' '}
              {spread.rated === 1 ? 'Your one score so far is' : 'Your usual score is'} <strong>{formatAverageNumber(table.overall)}</strong>.
            </>
          )}
        </p>

        {verdict ? (
          <>
            <h2>{verdict.sentence}</h2>
            {priceDiffers && <p className="insight-note">{ENJOYMENT_ONLY}</p>}
            <dl className="insight-versus">
              <div>
                <dt>
                  average under ${formatPrice(verdict.split)}
                  <span>{wineCount(verdict.cheaperCount)}</span>
                </dt>
                <dd>{formatAverageNumber(verdict.cheaperAvg)}</dd>
              </div>
              <div>
                <dt>
                  average at ${formatPrice(verdict.split)} and up
                  <span>{wineCount(verdict.pricierCount)}</span>
                </dt>
                <dd>{formatAverageNumber(verdict.pricierAvg)}</dd>
              </div>
            </dl>
          </>
        ) : (
          <div className="insight-head">
            <h2>Too early to say if spending more pays off</h2>
            <p className="insight-note">
              {pricedCount < VALUE_MIN_PRICED
                ? `It takes ${VALUE_MIN_PRICED} scored wines with a bottle price. You have ${pricedCount === 0 ? 'none yet' : pricedCount}.`
                : 'It takes three cheaper and three pricier wines, and too many of yours cost the same.'}
            </p>
          </div>
        )}

        {pricedCount >= PLOT_MIN_PRICED && (
          <>
            <p className="insight-note insight-plot-title">
              Your scores by bottle price
              {priceDiffers && !verdict && `. ${ENJOYMENT_ONLY}`}
            </p>
            <PriceScorePlot
              bands={priceBands}
              sweetSpot={sweetSpot?.band.label ?? null}
              valueId={bestValue?.id}
              splurgeId={splurge?.id}
            />
            <div className="insight-key" aria-hidden="true">
              <span>
                <i className="insight-key-dot" />
                One wine
              </span>
              {priceBands.some((band) => band.count > 1) && (
                <span>
                  <i className="insight-key-average" />
                  Average
                </span>
              )}
              {bestValue && marked(bestValue) && (
                <span>
                  <i className="insight-mark is-value" />
                  Best value
                </span>
              )}
              {splurge && marked(splurge) && (
                <span>
                  <i className="insight-mark is-splurge" />
                  Biggest splurge
                </span>
              )}
              {sweetSpot && (
                <span>
                  <i className="insight-key-sweet" />
                  Sweet spot
                </span>
              )}
            </div>
            {sweetSpot && (
              <p className="insight-sweet">
                <strong>Your sweet spot is {sweetSpot.band.label.replace('Under', 'under')}.</strong>{' '}
                {sweetSpot.band === sweetSpot.best
                  ? 'No pricier range scores higher for you.'
                  : `It scores within half a point of ${sweetSpot.best.label}, your best range, for less.`}
              </p>
            )}
          </>
        )}

        {(bestValue || splurge) && (
          <div className="insight-picks">
            {bestValue && (
              <button type="button" className="stat-feature" onClick={() => setLeadersOpen('value')}>
                <span className="insight-mark is-value" aria-hidden="true" />
                <span>
                  <span className="insight-pick-name">{bestValue.name}</span>
                  <span className="insight-pick-why">
                    Best value · {formatInsightWinePrice(bestValue, 'value')},{' '}
                    {formatScoreOutOf(compositeScore(bestValue, rankingPreference))}
                    {enjoymentAside(bestValue)}
                  </span>
                </span>
                <IconChevron size={18} />
              </button>
            )}
            {splurge && (
              <button type="button" className="stat-feature" onClick={() => setLeadersOpen('splurge')}>
                <span className="insight-mark is-splurge" aria-hidden="true" />
                <span>
                  <span className="insight-pick-name">{splurge.name}</span>
                  <span className="insight-pick-why">Biggest splurge · {splurgeLabel(splurge, rankingPreference)}{enjoymentAside(splurge)}</span>
                </span>
                <IconChevron size={18} />
              </button>
            )}
          </div>
        )}
      </section>

      {forLess.length > 0 && (
        <section className="insight-section">
          <div className="insight-head">
            <h2>Great wine for less</h2>
            <p className="insight-note">Places you score at or above your average, cheapest first.</p>
          </div>
          <table className="insight-table">
            <thead>
              <tr>
                <th scope="col">Place</th>
                <th scope="col" className="is-figure">
                  Bottle, about
                </th>
                <th scope="col" className="is-figure">
                  Average
                </th>
              </tr>
            </thead>
            <tbody>
              {forLess.map((g) => (
                <tr key={g.label}>
                  <th scope="row">
                    {g.label}
                    <span className="insight-table-count">{wineCount(g.count)}</span>
                  </th>
                  <td className="is-figure">${g.avgPrice}</td>
                  <td className="is-figure">{formatAverageNumber(g.avg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="insight-section">
        <div className="insight-head">
          <h2>
            {showPeaks
              ? `You score ${spread.peaks.join(' and ')} most often`
              : 'How you score'}
          </h2>
          <p className="insight-note">
            {spread.rated === 0
              ? 'None of your wines has a score yet.'
              : `${wineCount(spread.rated)}, ${spread.rated === 1 ? '' : 'each '}rounded to the nearest whole score.`}
            {spread.rated > 0 && unrated > 0 && ` ${unrated} more ${unrated === 1 ? 'has' : 'have'} no score yet.`}
            {counts && ` ${counts}.`}
          </p>
        </div>
        {spread.rated > 0 && <ScoreColumns spread={spread} showPeaks={showPeaks} />}
      </section>

      <section className="insight-section">
        <div className="insight-head">
          <h2>{liked ?? 'What you drink'}</h2>
          {typesNote && <p className="insight-note">{typesNote}</p>}
        </div>
        <TypeMixBar data={insights.byType} />
        <AverageTable name="Type" caption="Wine types" data={insights.byType} swatches {...table} />
      </section>

      <div className="insight-breakdowns">
        <section className="insight-section">
          <div className="insight-head">
            <h2>Where your wines come from</h2>
            {placesNote && <p className="insight-note">{placesNote}</p>}
          </div>
          {insights.placeCount > 0 && (
            <AverageTable name="Place" caption="Top regions" data={insights.byRegion} {...table} />
          )}
        </section>
        <section className="insight-section">
          <div className="insight-head">
            <h2>Grapes you drink</h2>
            {grapesNote && <p className="insight-note">{grapesNote}</p>}
          </div>
          {insights.grapeCount > 0 && (
            <AverageTable name="Grape" caption="Top varietals" data={insights.byVarietal} {...table} />
          )}
        </section>
      </div>

      {leadersOpen && (
        <InsightsLeadersModal
          kind={leadersOpen}
          wines={leadersWines}
          rankingPreference={rankingPreference}
          onClose={() => setLeadersOpen(null)}
        />
      )}
    </div>
  )
}
