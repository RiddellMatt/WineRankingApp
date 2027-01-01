import type { ReactNode } from 'react'
import { compareByRank, compositeScore } from '../lib/ranking'
import { triedWines } from '../lib/wishlist'
import type { RankingPreference, Wine } from '../types'
import { IconChevron } from './icons/UiIcons'
import { ScoreLineExample, ScoreLineWaiting, type ScorePerson } from './ScoreLine'

interface Props {
  wines: Wine[]
  viewer: ScorePerson
  rankingPreference: RankingPreference
  actions: ReactNode
  onAddByEmail: () => void
}

/** The feed with no friends: your own best bottle, waiting for a second score. With none scored, an example. */
export function FeedInvite({ wines, viewer, rankingPreference, actions, onAddByEmail }: Props) {
  const [best] = triedWines(wines)
    .filter((wine) => compositeScore(wine, rankingPreference) > 0)
    .sort((a, b) => compareByRank(a, b, rankingPreference))

  return (
    <section className="feed-invite" aria-labelledby="feed-invite-title">
      <h2 id="feed-invite-title" className="feed-invite-title">
        {best ? 'What would your friends give it?' : 'One wine, two scores'}
      </h2>
      <div className={`feed-invite-wine${best ? '' : ' is-example'}`}>
        <p className="feed-invite-kicker">{best ? 'Your number one' : 'An example, not real scores'}</p>
        <p className="feed-invite-name">
          {best ? best.name : 'Chianti Classico'}
          {best?.vintage && <span className="wine-vintage"> {best.vintage}</span>}
        </p>
        {best?.winery.trim() && <p className="feed-invite-winery">{best.winery}</p>}
        {best ? (
          <ScoreLineWaiting viewer={viewer} yours={compositeScore(best, rankingPreference)} />
        ) : (
          <ScoreLineExample scores={[9, 6.5]} />
        )}
      </div>
      <p className="feed-invite-lead">
        When a friend rates a wine you&apos;ve had, you see both scores together. The rest of their cellar is there to
        save from.
      </p>
      {actions}
      <p className="feed-invite-reward">
        After they rate a wine, they get extra menu scans. You get a month of Pro when they subscribe.
      </p>
      <button type="button" className="post-action feed-invite-email" onClick={onAddByEmail}>
        Add someone by email
        <IconChevron size={16} />
      </button>
    </section>
  )
}
