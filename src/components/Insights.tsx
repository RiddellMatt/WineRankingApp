import { useMemo, useRef, useState, type ReactNode } from 'react'
import {
  bottlePriceBands,
  bottleSweetSpot,
  columnLabel,
  likedTypes,
  namedPeaks,
  plottedBands,
  scoreSpread,
  typePlural,
  wholeScore,
} from '../lib/insightHero'
import {
  CLAIM_MIN,
  countText,
  countryWine,
  groupWines,
  listedGroups,
  mostDrunk,
  notListed,
  wineCount,
  type GroupDatum,
} from '../lib/insightGroups'
import { compositeScore, wineEnjoyment } from '../lib/ranking'
import { formatAverageNumber, formatScore } from '../lib/scoreScale'
import { VERDICT_MIN_IN_BAND, gapBetween, priceVerdict } from '../lib/valueInsights'
import { pickLabel, pickTies, topInsightWines, type InsightsLeaderKind } from '../lib/insightsLeaders'
import { wineOriginCountry } from '../lib/wineGeo'
import { InsightsLeadersModal } from './InsightsLeadersModal'
import { GroupRows, PriceLine, ScoreColumns, TypeMixBar } from './InsightsVisuals'
import { StatsTabs } from './StatsTabs'
import { StatsWinesModal, type StatsWines } from './StatsWinesModal'
import { IconChevron } from './icons/UiIcons'
import type { RankingPreference, Wine } from '../types'

interface Props {
  wines: Wine[]
  rankingPreference: RankingPreference
  onLogWine?: () => void
}

const TABS = ['Price', 'Type', 'Country', 'Grape', 'Scores'] as const
type Tab = (typeof TABS)[number]

/** Which finding is offered first from another tab. */
const TIP_ORDER: readonly Tab[] = ['Price', 'Country', 'Type', 'Grape', 'Scores']
/** Wines before one tab points to a finding on another: below this the tabs are quick to look through. */
const TIP_MIN_WINES = 6

/** Scored wines with a bottle price before there is a chart: fewer are a few loose points. */
const CHART_MIN_PRICED = 6

/** Countries and grapes listed before "Show more". */
const GROUPS_SHOWN = 6

const PICKS: Record<InsightsLeaderKind, string> = { value: 'Best value', splurge: 'Biggest splurge' }

/** A finding in which "$40–75" never breaks at its dash. */
const unbroken = (text: string) =>
  text.split(/(\$\d+–\d+)/).map((part, index) => (index % 2 === 1 ? <span className="insight-range" key={index}>{part}</span> : part))

/** The rows of a long list, with a button that says how many more there are. */
function LongRows({ groups, bars, one, many, onOpen }: {
  groups: GroupDatum[]
  bars: boolean
  one: string
  many: string
  onOpen: (group: GroupDatum) => void
}) {
  const [all, setAll] = useState(false)
  const hidden = all ? 0 : Math.max(0, groups.length - GROUPS_SHOWN)
  return (
    <>
      <GroupRows bars={bars} groups={hidden > 0 ? groups.slice(0, GROUPS_SHOWN) : groups} onOpen={onOpen} />
      {hidden > 0 && (
        <button type="button" className="insight-more" onClick={() => setAll(true)}>
          Show {hidden} more {hidden === 1 ? one : many}
        </button>
      )}
    </>
  )
}

export function Insights({ wines, rankingPreference, onLogWine }: Props) {
  const [tab, setTab] = useState<Tab>('Price')
  const [leadersOpen, setLeadersOpen] = useState<InsightsLeaderKind | null>(null)
  const [open, setOpen] = useState<StatsWines | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const top = useRef<HTMLDivElement>(null)

  const stats = useMemo(() => {
    const score = (wine: Wine) => compositeScore(wine, rankingPreference)
    const bands = bottlePriceBands(wines)
    const spread = scoreSpread(wines, rankingPreference)
    const types = groupWines(wines, (wine) => wine.type, rankingPreference)
    const countries = groupWines(wines, wineOriginCountry, rankingPreference)
    const grapes = groupWines(wines, (wine) => wine.varietal, rankingPreference)
    const rated = wines.map(score).filter((value) => value > 0)
    const verdict = priceVerdict(bands)
    const sweetSpot = bottleSweetSpot(bands)
    const peaks = namedPeaks(spread)
    const topType = mostDrunk(types.groups)
    const topCountry = mostDrunk(countries.groups, countries.leftOut)
    const topGrape = mostDrunk(grapes.groups, grapes.leftOut)
    // What each tab has found, when it holds: its heading, and what the others point to.
    const findings: Record<Tab, string | null> = {
      Price: verdict,
      Type: likedTypes(types.groups) ?? (topType && `You drink ${typePlural(topType)} most`),
      Country: topCountry && `You drink ${countryWine(topCountry)} most`,
      Grape: topGrape && `You drink ${topGrape} most`,
      Scores: peaks.length > 0 ? `You score ${peaks.join(' and ')} most often` : null,
    }
    const inBands = new Set(bands.flatMap((band) => band.wines.map((wine) => wine.id)))
    return {
      bands,
      spread,
      types,
      countries,
      grapes,
      sweetSpot,
      peaks,
      findings,
      average: rated.length === 0 ? 0 : rated.reduce((sum, value) => sum + value, 0) / rated.length,
      // A value rating shifts a wine's cellar score, so price is compared on enjoyment alone.
      priceDiffers: wines.some((wine) => inBands.has(wine.id) && formatScore(score(wine)) !== formatScore(wineEnjoyment(wine))),
      // The best or dearest of one is no claim: it takes a second priced wine.
      picks: (['value', 'splurge'] as const).flatMap((kind) => {
        const ranked = topInsightWines(wines, kind, rankingPreference, 2)
        return ranked.length > 1 ? [{ kind, wine: ranked[0]!, ties: pickTies(wines, kind, rankingPreference) }] : []
      }),
    }
  }, [wines, rankingPreference])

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

  const { bands, spread, types, countries, grapes, sweetSpot, peaks, findings, average, priceDiffers, picks } = stats
  const cellarScore = (wine: Wine) => compositeScore(wine, rankingPreference)
  const unrated = wines.length - spread.rated
  const noScores = spread.rated === 0

  const openGroup = (group: GroupDatum) =>
    setOpen({
      title: group.label,
      hint: `${countText(group)}, average ${formatAverageNumber(group.avg)}`,
      wines: group.wines,
      score: cellarScore,
    })

  const tipTab =
    wines.length >= TIP_MIN_WINES ? TIP_ORDER.find((other) => other !== tab && findings[other] != null) : undefined
  const tip =
    tipTab === 'Price' && sweetSpot
      ? `Your sweet spot is ${sweetSpot.band.label.replace('Under', 'under')} a bottle`
      : tipTab && findings[tipTab]

  function followTip(next: Tab) {
    setTab(next)
    // The line sits at the end of the page: the finding it leads to is at the top.
    requestAnimationFrame(() => {
      top.current?.scrollIntoView({ block: 'start' })
      heading.current?.focus({ preventScroll: true })
    })
  }

  function groupsTab({ groups, leftOut }: { groups: GroupDatum[]; leftOut: number }, words: {
    one: string
    many: string
    /** What to do when no wine has the fact. */
    add: string
    unknown: (count: number) => string
  }): ReactNode {
    const listed = listedGroups(groups)
    const note = [listed.length > 0 && notListed(groups, words.one, words.many), leftOut > 0 && words.unknown(leftOut)]
      .filter(Boolean)
      .join(' ')
    if (groups.length === 0) return <p className="insight-text">{words.add}</p>
    return (
      <>
        {listed.length > 0 ? (
          <LongRows key={words.one} groups={listed} bars={groups !== types.groups} one={words.one} many={words.many} onOpen={openGroup} />
        ) : (
          <p className="insight-text">
            {noScores ? 'None of your wines has a score yet. ' : ''}A {words.one} gets its average here once you have scored two of its wines.
          </p>
        )}
        {note && <p className="insight-note">{note}</p>}
      </>
    )
  }

  const priced = bands.reduce((sum, band) => sum + band.count, 0)
  const charted = priced >= CHART_MIN_PRICED && plottedBands(bands).length > 1
  const comparable = bands.filter((band) => band.count >= VERDICT_MIN_IN_BAND).length > 1

  const panels: Record<Tab, { title: string; body: () => ReactNode }> = {
    Price: {
      title: findings.Price ?? (comparable ? 'How your scores change with price' : 'Does spending more pay off?'),
      body: () => (
        <>
          {!comparable && (
            <p className="insight-text">
              {unbroken(`To tell, score ${VERDICT_MIN_IN_BAND} bottles in each of two price ranges: under $15, $15–25, $25–40, $40–75 or $75+.`)} You have{' '}
              {priced === 0 ? 'no scored wine' : `${priced} scored ${priced === 1 ? 'wine' : 'wines'}`} with a bottle price
              {priced === 0 ? ' yet' : ''}.
            </p>
          )}
          {charted && (
            <div className="insight-figure">
              <p className="insight-note">
                {priceDiffers ? 'Your average enjoyment by bottle price, without your value ratings' : 'Your average score by bottle price'}
              </p>
              <PriceLine
                bands={bands}
                sweetSpot={sweetSpot?.band.label ?? null}
                averageOf={priceDiffers ? 'average enjoyment' : 'average'}
                onOpen={(band) => {
                  const ids = new Set(band.wines.map((wine) => wine.id))
                  setOpen({
                    title: `${band.label} a bottle`,
                    hint:
                      band.count > 1
                        ? `${wineCount(band.count)}, average ${formatAverageNumber(band.avg!)}${priceDiffers ? ' for enjoyment' : ''}`
                        : `${wineCount(band.count)}${priceDiffers ? ', scored for enjoyment' : ''}`,
                    wines: wines.filter((wine) => ids.has(wine.id)),
                    score: wineEnjoyment,
                  })
                }}
              />
            </div>
          )}
          {sweetSpot && (
            <p className="insight-note">
              {gapBetween(sweetSpot.best.avg, sweetSpot.band.avg) <= 0
                ? 'No pricier range scores higher for you.'
                : `Going above $${sweetSpot.band.label.split('–')[1] ?? sweetSpot.band.label.replace(/\D/g, '')} adds half a point at most.`}
            </p>
          )}
          {picks.length > 0 && (
            <div className="insight-picks">
              {picks.map(({ kind, wine, ties }) => (
                <button type="button" className="stat-feature" key={kind} onClick={() => setLeadersOpen(kind)}>
                  <span>
                    <span className="insight-pick-why">{PICKS[kind]}</span>
                    <span className="insight-pick-name">{wine.name}</span>
                    <span className="insight-pick-why">
                      {pickLabel(wine, kind, rankingPreference)}
                      {ties > 0 && `. ${ties} more ${kind === 'value' ? (ties === 1 ? 'is' : 'are') + ' just as good value' : 'cost the same'}`}
                    </span>
                  </span>
                  <IconChevron size={18} />
                </button>
              ))}
            </div>
          )}
        </>
      ),
    },
    Type: {
      title: findings.Type ?? 'What you drink',
      body: () => (
        <>
          <TypeMixBar groups={types.groups} />
          {groupsTab(types, { one: 'type', many: 'types', add: '', unknown: () => '' })}
        </>
      ),
    },
    Country: {
      title: findings.Country ?? 'Where your wines come from',
      body: () =>
        groupsTab(countries, {
          one: 'country',
          many: 'countries',
          add: 'Add a region when you log a wine, and its country shows here.',
          unknown: (count) => `${wineCount(count)} ${count === 1 ? 'has' : 'have'} no country we recognize.`,
        }),
    },
    Grape: {
      title: findings.Grape ?? 'Grapes you drink',
      body: () =>
        groupsTab(grapes, {
          one: 'grape',
          many: 'grapes',
          add: 'Add a grape when you log a wine, and it shows here.',
          unknown: (count) => `${wineCount(count)} ${count === 1 ? 'has' : 'have'} no grape filled in.`,
        }),
    },
    Scores: {
      title: findings.Scores ?? 'How you score',
      body: () =>
        noScores ? (
          <p className="insight-text">None of your wines has a score yet. Rate one and it shows here.</p>
        ) : (
          <>
            <p className="insight-text">
              {spread.rated === 1 ? 'Your one score so far is' : spread.rated < CLAIM_MIN ? 'Your two scores average' : 'Your usual score is'}{' '}
              <strong>{formatAverageNumber(average)}</strong>.
            </p>
            <p className="insight-note">Wines on each score</p>
            <ScoreColumns
              spread={spread}
              peaks={peaks}
              onOpen={(column) =>
                setOpen({
                  title: `Scored about ${columnLabel(column).replace('–', ' to ')}`,
                  hint: wineCount(column.count),
                  wines: wines.filter((wine) => {
                    const score = cellarScore(wine)
                    return score > 0 && wholeScore(score) >= column.from && wholeScore(score) <= column.to
                  }),
                  score: cellarScore,
                })
              }
            />
            {unrated > 0 && (
              <p className="insight-note">
                {unrated} more {unrated === 1 ? 'wine has' : 'wines have'} no score yet.
              </p>
            )}
          </>
        ),
    },
  }

  return (
    <>
      <div className="insights" ref={top}>
        <p className="insight-lead">
          {wineCount(wines.length)} in your cellar
          {wines.length === 1 && !noScores ? `, scored ${formatScore(average)}` : ''}.
        </p>
        <StatsTabs tabs={TABS} active={tab} onPick={setTab} />
        <section className="insight-section" key={tab}>
          <h2 ref={heading} tabIndex={-1}>
            {unbroken(panels[tab].title)}
          </h2>
          {panels[tab].body()}
        </section>
        {tipTab && tip && (
          <button type="button" className="insight-tip" onClick={() => followTip(tipTab)}>
            <span>{unbroken(tip)}</span>
            <IconChevron size={18} />
          </button>
        )}
      </div>
      {leadersOpen && (
        <InsightsLeadersModal
          kind={leadersOpen}
          wines={leadersWines}
          rankingPreference={rankingPreference}
          onClose={() => setLeadersOpen(null)}
        />
      )}
      {open && <StatsWinesModal {...open} onClose={() => setOpen(null)} />}
    </>
  )
}
