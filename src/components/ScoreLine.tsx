import type { ReactNode } from 'react'
import { formatScore, SCORE_MAX, scoreTextStyle } from '../lib/scoreScale'
import { Avatar } from './Avatar'

export interface ScorePerson {
  id?: string
  name: string
  avatarUrl?: string
}

/** One person's score, standing where it falls: their picture on the line, the words on the side with more room. */
function Mark({ score, who, face, made = false }: { score: number | null; who: string; face: ReactNode; made?: boolean }) {
  const share = (score ?? 0) / SCORE_MAX
  const before = share >= 0.5
  return (
    <span
      className={`score-line-mark${before ? ' is-before' : ''}`}
      style={before ? { paddingRight: `${(1 - share) * 100}%` } : { paddingLeft: `${share * 100}%` }}
    >
      <span className={`score-line-face${score === null ? ' is-off' : ''}`}>{face}</span>
      {score !== null && (
        <b className={`score-line-score${made ? '' : ' score-text'}`} style={made ? undefined : scoreTextStyle(score)}>
          {formatScore(score)}
        </b>
      )}
      <span className="score-line-who">{who}</span>
    </span>
  )
}

const Face = ({ person }: { person: ScorePerson }) => (
  <Avatar displayName={person.name} avatarUrl={person.avatarUrl} seed={person.id} size="sm" />
)
/** Nobody in particular: a dashed ring, as a likely score is a hollow dot. */
const Nobody = () => <span className="score-line-nobody">?</span>

function Line({ said, above, below, from, to }: { said: string; above: ReactNode; below: ReactNode; from: number; to: number }) {
  const [low, high] = [Math.min(from, to), Math.max(from, to)]
  return (
    <div className="score-line" role="img" aria-label={said}>
      {above}
      <span className="score-line-rule">
        {Array.from({ length: SCORE_MAX + 1 }, (_, tick) => (
          <span className="score-line-tick" style={{ left: `${tick * 10}%` }} key={tick} />
        ))}
        <span className="score-line-gap" style={{ left: `${low * 10}%`, width: `${(high - low) * 10}%` }} />
      </span>
      {below}
    </div>
  )
}

interface Props {
  friend: ScorePerson
  theirs: number
  viewer: ScorePerson
  yours: number
}

/**
 * One bottle, two people, on one line from 0 to 10: a friend above it, you below.
 * The thick part is how far apart they are.
 */
export function ScoreLine({ friend, theirs, viewer, yours }: Props) {
  return (
    <Line
      said={`${friend.name} gave it ${formatScore(theirs)} out of 10, you gave it ${formatScore(yours)}.`}
      above={<Mark score={theirs} who={friend.name} face={<Face person={friend} />} />}
      below={<Mark score={yours} who="You" face={<Face person={viewer} />} />}
      from={theirs}
      to={yours}
    />
  )
}

/** Your score, with a friend's still to come. */
export function ScoreLineWaiting({ viewer, yours }: Pick<Props, 'viewer' | 'yours'>) {
  return (
    <Line
      said={`You gave it ${formatScore(yours)} out of 10. No friend has scored it yet.`}
      above={<Mark score={null} who="A friend" face={<Nobody />} />}
      below={<Mark score={yours} who="You" face={<Face person={viewer} />} />}
      from={yours}
      to={yours}
    />
  )
}

/** Made-up scores. Neither belongs to the person looking: no picture, no "You", and no score colour. */
export function ScoreLineExample({ scores: [one, other] }: { scores: [number, number] }) {
  return (
    <Line
      said={`Example: one friend gives it ${formatScore(one)} out of 10, another ${formatScore(other)}.`}
      above={<Mark made score={one} who="One friend" face={<Nobody />} />}
      below={<Mark made score={other} who="Another friend" face={<Nobody />} />}
      from={one}
      to={other}
    />
  )
}
