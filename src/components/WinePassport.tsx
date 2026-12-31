import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  buildPersonalPassport,
  friendSnapshotFromWines,
  type FriendCellarSnapshot,
  type PersonalPassport,
} from '../lib/explorerStats'
import { fetchFriendships } from '../lib/friendsDb'
import { showError } from '../lib/feedback'
import { wineCount } from '../lib/insightGroups'
import { computeJourneyProgress, type JourneyProgress } from '../lib/journeys'
import {
  allWines,
  buildCountryStamps,
  compareWithFriends,
  countryFlag,
  drankSummary,
  journeyNextStep,
  originsSummary,
  pickActiveJourney,
  singleRegions,
  sortJourneys,
} from '../lib/passportAtlas'
import { newestTried, winesForCountry } from '../lib/passportStampWines'
import { shareReferralInvite } from '../lib/referrals'
import { fetchWines } from '../lib/wineDb'
import { typeColor } from '../lib/wineTypeColor'
import type { RankingPreference, Wine } from '../types'
import { MonthlyChallengeCard, type FriendsState } from './MonthlyChallengeCard'
import { JourneySeal, StampButton } from './PassportMarks'
import { StampWinesModal } from './StampWinesModal'
import { IconChevron } from './icons/UiIcons'

interface Props {
  userId: string
  wines: Wine[]
  completedJourneys: Set<string>
  rankingPreference: RankingPreference
  viewerName: string
  viewerEmail?: string
  viewerAvatarUrl?: string
  inviteCode?: string
  onViewCellar?: (friendId: string, friendName: string, avatarUrl?: string) => void
  onLogWine: () => void
}

/** Two rows of seals; the rest are asked for. */
const SEALS_SHOWN = 8
/** Regions and places listed before the rest is asked for or added up. */
const PLACES_SHOWN = 6

const progressText = (journey: JourneyProgress) =>
  journey.completed ? 'Finished' : `${journey.current} of ${journey.requiredWines}`

function OriginsSection({ passport, wines }: { passport: PersonalPassport; wines: Wine[] }) {
  const [all, setAll] = useState(false)
  const { heading, note } = originsSummary(passport, wines)
  const repeated = passport.regions.filter((region) => region.count > 1)
  const singles = passport.regions.filter((region) => region.count === 1)
  const rows = all ? repeated : repeated.slice(0, PLACES_SHOWN)
  return (
    <section className="passport-section" aria-labelledby="passport-origins-title">
      <div className="passport-head">
        <h2 id="passport-origins-title">{heading}</h2>
        <p className="passport-note">{note}</p>
      </div>
      {rows.length > 0 && (
        <dl className="passport-ledger">
          {rows.map((region) => (
            <div key={region.label}>
              <dt>{region.label}</dt>
              <dd>{wineCount(region.count)}</dd>
            </div>
          ))}
        </dl>
      )}
      {repeated.length > rows.length && (
        <button type="button" className="passport-more" onClick={() => setAll(true)}>
          Show {repeated.length - rows.length} more
        </button>
      )}
      {/* A single wine's region is already in the heading. */}
      {singles.length > 0 && passport.regions.length > 1 && (
        <p className="passport-singles">
          <span>{singles.length === 1 ? 'One wine from' : 'One wine each from'}</span>{' '}
          {singleRegions(singles, Math.max(3, PLACES_SHOWN - repeated.length))}.
        </p>
      )}
    </section>
  )
}

function DrankSection({ passport, wines }: { passport: PersonalPassport; wines: Wine[] }) {
  const { heading, note } = drankSummary(passport, wines)
  const places = passport.drinkLocations
  const shown = places.slice(0, PLACES_SHOWN)
  const others = places.slice(PLACES_SHOWN)
  const rest = others.reduce((sum, place) => sum + place.count, 0)
  const step = (index: number) => ({ '--step': index }) as CSSProperties
  return (
    <section className="passport-section" aria-labelledby="passport-drank-title">
      <div className="passport-head">
        <h2 id="passport-drank-title">{heading}</h2>
        <p className="passport-note">{note}</p>
      </div>
      {places.length > 1 && (
        <>
          <div className="passport-split" aria-hidden="true">
            {shown.map((place, index) => (
              <span key={place.label} style={{ ...step(index), flexGrow: place.count }} />
            ))}
            {rest > 0 && <span className="is-rest" style={{ flexGrow: rest }} />}
          </div>
          <dl className="passport-ledger">
            {shown.map((place, index) => (
              <div key={place.label}>
                <dt>
                  <i className="passport-swatch" style={step(index)} aria-hidden="true" />
                  {place.label}
                </dt>
                <dd>{wineCount(place.count)}</dd>
              </div>
            ))}
            {rest > 0 && (
              <div>
                <dt>
                  <i className="passport-swatch is-rest" aria-hidden="true" />
                  {others.length} more {others.length === 1 ? 'place' : 'places'}
                </dt>
                <dd>{wineCount(rest)}</dd>
              </div>
            )}
          </dl>
        </>
      )}
    </section>
  )
}

export function WinePassport({
  userId,
  wines,
  completedJourneys,
  rankingPreference,
  viewerName,
  viewerEmail,
  viewerAvatarUrl,
  inviteCode,
  onViewCellar,
  onLogWine,
}: Props) {
  const [friends, setFriends] = useState<FriendCellarSnapshot[]>([])
  const [friendsState, setFriendsState] = useState<FriendsState>('loading')
  const [openCountry, setOpenCountry] = useState<string | null>(null)
  const [openJourney, setOpenJourney] = useState<JourneyProgress | null>(null)
  const [allSeals, setAllSeals] = useState(false)
  const sealList = useRef<HTMLUListElement>(null)

  const passport = useMemo(() => buildPersonalPassport(wines), [wines])
  const stamps = useMemo(() => buildCountryStamps(wines), [wines])
  const journeys = useMemo(
    () => sortJourneys(computeJourneyProgress(wines, completedJourneys)),
    [wines, completedJourneys],
  )
  const next = useMemo(() => pickActiveJourney(journeys), [journeys])

  const loadFriends = useCallback(async () => {
    setFriendsState('loading')
    try {
      const accepted = (await fetchFriendships(userId)).filter((f) => f.status === 'accepted')
      setFriends(
        await Promise.all(
          accepted.map(async (f) => {
            const friendId = f.friend?.id ?? (f.requesterId === userId ? f.addresseeId : f.requesterId)
            return friendSnapshotFromWines(f.friend ?? { id: friendId, displayName: '' }, await fetchWines(friendId))
          }),
        ),
      )
      setFriendsState('ready')
    } catch (error) {
      console.error(error)
      setFriends([])
      setFriendsState('failed')
    }
  }, [userId])

  useEffect(() => {
    void loadFriends()
  }, [loadFriends])

  const comparison = useMemo(() => compareWithFriends(wines, friends), [wines, friends])

  const tried = passport.totalTried
  const stamped = stamps.reduce((sum, stamp) => sum + stamp.count, 0)
  const inks = [...new Set(stamps.map((stamp) => stamp.firstType))]
  const finished = journeys.filter((journey) => journey.completed).length
  // The closest one leads the page, so it isn't listed twice.
  const leads = next && next.current > 0 ? next : null
  const otherJourneys = journeys.filter((journey) => journey !== leads)
  const seals = allSeals ? otherJourneys : otherJourneys.slice(0, SEALS_SHOWN)
  const needs = [...new Set(journeys.map((journey) => journey.requiredWines))].sort((a, b) => a - b)
  const takes = needs.length === 1 ? wineCount(needs[0]!) : `${needs[0]} to ${needs[needs.length - 1]} wines`
  // "Show more" goes away once it's tapped, so VoiceOver carries on from the first ring it added.
  const showAllSeals = () => {
    setAllSeals(true)
    requestAnimationFrame(() => sealList.current?.querySelectorAll('button')[SEALS_SHOWN]?.focus({ preventScroll: true }))
  }

  return (
    <div className="wine-passport">
      <section className="passport-page passport-stamps-card" aria-labelledby="passport-stamps-title">
        <div className="passport-head">
          <h2 id="passport-stamps-title" className="passport-title">
            {stamps.length === 0 ? 'No stamps yet' : `${stamps.length} ${stamps.length === 1 ? 'country' : 'countries'} so far`}
          </h2>
          <p className="passport-note">
            {tried === 0
              ? 'Log a wine with its region, and its country is stamped here with the day you tried it.'
              : stamps.length === 0
                ? `We can’t match ${allWines(tried)} to a country yet. Log a wine with its region and that country is stamped here.`
                : stamped === tried
                  ? `Stamped by ${allWines(tried)}.`
                  : `Stamped by ${stamped} of your ${wineCount(tried)}. ${tried - stamped} ${tried - stamped === 1 ? 'has' : 'have'} no country we recognize.`}
          </p>
        </div>

        {leads && (
          <button type="button" className="passport-next" onClick={() => setOpenJourney(leads)}>
            <JourneySeal journey={leads} />
            <span className="passport-next-copy">
              <span className="passport-next-step">{journeyNextStep(leads)}</span>
              <span className="passport-next-progress">{progressText(leads)} logged</span>
            </span>
            <IconChevron size={18} />
          </button>
        )}

        {stamps.length > 0 ? (
          <>
            <ol className="passport-stamp-grid">
              {stamps.map((stamp) => (
                <li key={stamp.country}>
                  <StampButton stamp={stamp} onSelect={() => setOpenCountry(stamp.country)} />
                </li>
              ))}
            </ol>
            <p className="passport-note passport-ink-key">
              Tap a stamp for its wines. Dated and inked by the first wine you tried there:{' '}
              {inks.map((type) => (
                <span key={type}>
                  <i style={{ background: typeColor(type) }} aria-hidden="true" />
                  {type.toLowerCase()}
                </span>
              ))}
            </p>
          </>
        ) : (
          <>
            <div className="passport-blank passport-empty-state" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <button type="button" className="btn primary passport-first" onClick={onLogWine}>
              {tried === 0 ? 'Log your first wine' : 'Log a wine'}
            </button>
          </>
        )}
      </section>

      <section className="passport-section" aria-labelledby="passport-journeys-title">
        <div className="passport-head">
          <h2 id="passport-journeys-title">
            {finished === 0
              ? `${journeys.length} journeys to finish`
              : finished === journeys.length
                ? `All ${journeys.length} journeys finished`
                : `${finished} of ${journeys.length} journeys finished`}
          </h2>
          <p className="passport-note">
            {`Each takes ${takes} of one grape or place. Tap one for what it needs.${leads ? ` ${leads.title} is at the top.` : ''}`}
          </p>
        </div>
        <ul className="passport-seals" ref={sealList}>
          {seals.map((journey) => (
            <li key={journey.id}>
              <button
                type="button"
                className="passport-seal"
                aria-label={`${journey.title}, ${progressText(journey)}${journey.completed ? '. See its wines' : ' logged. See what it needs'}`}
                onClick={() => setOpenJourney(journey)}
              >
                <JourneySeal journey={journey} />
                <span className="passport-seal-title">{journey.title}</span>
                <span className="passport-seal-progress">
                  {progressText(journey)}
                  <IconChevron size={12} />
                </span>
              </button>
            </li>
          ))}
        </ul>
        {otherJourneys.length > seals.length && (
          <button type="button" className="passport-more" onClick={showAllSeals}>
            Show {otherJourneys.length - seals.length} more
          </button>
        )}
      </section>

      <MonthlyChallengeCard
        wines={wines}
        friends={friends}
        friendsState={friendsState}
        onRetryFriends={() => void loadFriends()}
        comparison={comparison}
        onShare={
          inviteCode
            ? () => {
                void shareReferralInvite(inviteCode, comparison?.share).catch((err: unknown) => {
                  showError("Couldn't share that. Please try again.", err)
                })
              }
            : undefined
        }
        onViewCellar={onViewCellar}
        viewerId={userId}
        viewerName={viewerName}
        viewerEmail={viewerEmail}
        viewerAvatarUrl={viewerAvatarUrl}
      />

      {tried > 0 && (
        <>
          <OriginsSection passport={passport} wines={wines} />
          <DrankSection passport={passport} wines={wines} />
        </>
      )}

      {openCountry && (
        <StampWinesModal
          icon={countryFlag(openCountry)}
          title={openCountry}
          hint={wineCount(winesForCountry(openCountry, wines).length)}
          wines={winesForCountry(openCountry, wines)}
          rankingPreference={rankingPreference}
          onClose={() => setOpenCountry(null)}
        />
      )}
      {openJourney && (
        <StampWinesModal
          icon={openJourney.icon}
          title={openJourney.title}
          hint={`${openJourney.description}. ${openJourney.completed ? 'Finished.' : `${progressText(openJourney)} so far.`}`}
          emptyText={
            openJourney.completed ? 'None of your wines count toward it now.' : 'None yet. The first one you log shows here.'
          }
          wines={[...openJourney.matchingWines].sort(newestTried)}
          rankingPreference={rankingPreference}
          onClose={() => setOpenJourney(null)}
          onLogWine={
            openJourney.completed
              ? undefined
              : () => {
                  setOpenJourney(null)
                  onLogWine()
                }
          }
        />
      )}
    </div>
  )
}
