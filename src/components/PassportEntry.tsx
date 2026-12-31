import { useMemo } from 'react'
import { computeJourneyProgress } from '../lib/journeys'
import { buildCountryStamps, journeyNextStep, pickActiveJourney } from '../lib/passportAtlas'
import type { Wine } from '../types'
import { IconChevron } from './icons/UiIcons'
import { MilestoneGlyph } from './icons/MilestoneGlyph'

interface Props {
  wines: Wine[]
  completedJourneys: Set<string>
  onOpen: () => void
}

/** The passport's cover on Profile: opens it as its own page. */
export function PassportEntry({ wines, completedJourneys, onOpen }: Props) {
  const stamps = useMemo(() => buildCountryStamps(wines).length, [wines])
  const next = useMemo(
    () => pickActiveJourney(computeJourneyProgress(wines, completedJourneys)),
    [wines, completedJourneys],
  )
  const started = next && next.current > 0
  return (
    <button
      type="button"
      className="passport-entry"
      aria-labelledby="passport-entry-title"
      aria-describedby="passport-entry-detail"
      onClick={onOpen}
    >
      <span className="passport-entry-cover" aria-hidden="true">
        <MilestoneGlyph icon="🌍" />
      </span>
      <span className="passport-entry-copy">
        <span id="passport-entry-title" className="passport-entry-title">
          Passport
        </span>
        <span id="passport-entry-detail" className="passport-entry-detail">
          {stamps === 0
            ? 'Your first wine with a region gets the first stamp.'
            : `${stamps} ${stamps === 1 ? 'country' : 'countries'} stamped.${started ? ` ${journeyNextStep(next)}.` : ''}`}
        </span>
      </span>
      <IconChevron className="ui-icon passport-entry-chevron" />
    </button>
  )
}
