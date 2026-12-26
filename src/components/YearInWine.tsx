import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { formatScoreOutOf, scoreColor } from '../lib/scoreScale'
import { isYearSoFar, type YearInWine as Recap } from '../lib/yearInWine'
import { hasYearProgress, type YearProgress } from '../lib/yearProgress'
import { useTabTap } from '../lib/tabTap'
import { tierLabel } from '../lib/badges'
import { preloadYearInWineCard, shareYearInWine, yearCardStats, type YearCardFormat } from '../lib/yearInWineCard'
import { IconClose } from './icons/UiIcons'

interface Props {
  recap: Recap
  /** Levels, badges, journeys and challenges from the year. */
  progress?: YearProgress | null
  onClose: () => void
}

interface Slide {
  id: string
  kicker: string
  body: ReactNode
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

function listWords(words: string[], max = 3): string {
  const shown = words.slice(0, max)
  const rest = words.length - shown.length
  if (rest > 0) return `${shown.join(', ')} and ${plural(rest, 'more', 'more')}`
  if (shown.length <= 1) return shown[0] ?? ''
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

function progressSlide(progress: YearProgress, soFar: boolean): Slide {
  const gained = progress.endLevel - progress.startLevel
  const since = soFar ? 'since January' : 'this year'
  const tiers = progress.badges.reduce((n, b) => n + b.steps, 0)
  return {
    id: 'progress',
    kicker: 'Your year in progress',
    body: (
      <>
        <p className="year-big">{progress.endLevel}</p>
        <p className="year-line">level reached</p>
        <p className="year-sub">
          {progress.endTitle}.{' '}
          {gained > 0
            ? `Up ${plural(gained, 'level')} ${since}, from level ${progress.startLevel}.`
            : 'The same level as at the start of the year.'}
        </p>
        <ul className="year-feats">
          {progress.badges.length > 0 && (
            <li>
              <strong>{plural(tiers, 'badge tier')}</strong>:{' '}
              {listWords(progress.badges.map((b) => `${b.title} ${tierLabel(b.tier)}`))}
            </li>
          )}
          {progress.journeys.length > 0 && (
            <li>
              <strong>{progress.journeys.length === 1 ? 'Journey finished' : `${progress.journeys.length} journeys finished`}</strong>:{' '}
              {listWords(progress.journeys)}
            </li>
          )}
          {progress.challenges.length > 0 && (
            <li>
              <strong>
                {progress.challenges.length === 1
                  ? 'Monthly challenge done'
                  : `${progress.challenges.length} monthly challenges done`}
              </strong>
              : {listWords(progress.challenges)}
            </li>
          )}
        </ul>
      </>
    ),
  }
}

function buildSlides(recap: Recap, progress?: YearProgress | null): Slide[] {
  const slides: Slide[] = []
  const soFar = isYearSoFar(recap.year)

  slides.push({
    id: 'intro',
    kicker: soFar ? `Your ${recap.year} so far` : `Your ${recap.year} in wine`,
    body: (
      <>
        <p className="year-big">{recap.tastings}</p>
        <p className="year-line">{recap.tastings === 1 ? 'tasting' : 'tastings'}</p>
        <p className="year-sub">
          {plural(recap.wines, 'different wine')}, {recap.newWines} of them new to you.
        </p>
      </>
    ),
  })

  if (recap.topWines.length > 0) {
    const [first, ...rest] = recap.topWines
    slides.push({
      id: 'top',
      kicker: 'Your favorite bottle',
      body: (
        <>
          <p className="year-wine">
            {first!.wine.name}
            {first!.wine.vintage ? <span className="wine-vintage"> {first!.wine.vintage}</span> : null}
          </p>
          {first!.wine.winery.trim() && <p className="year-sub">{first!.wine.winery}</p>}
          <p className="year-score" style={{ color: scoreColor(first!.score) }}>
            {formatScoreOutOf(first!.score)}
          </p>
          {rest.length > 0 && (
            <ol className="year-runners" start={2}>
              {rest.map((r) => (
                <li key={r.wine.id}>
                  <span>{r.wine.name}</span>
                  <span style={{ color: scoreColor(r.score) }}>{formatScoreOutOf(r.score)}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      ),
    })
  }

  if (recap.topGrape) {
    slides.push({
      id: 'grapes',
      kicker: 'Most poured',
      body: (
        <>
          <p className="year-wine">{recap.topGrape.label}</p>
          <p className="year-sub">{plural(recap.topGrape.count, 'wine')} this year</p>
          <p className="year-line-small">
            {plural(recap.grapes, 'grape')} in all.
            {recap.newGrapes.length > 0 && <> New to you: {listWords(recap.newGrapes)}.</>}
          </p>
        </>
      ),
    })
  }

  if (recap.countries.length > 0 || recap.places.length > 0) {
    slides.push({
      id: 'places',
      kicker: 'Where it took you',
      body: (
        <>
          {recap.countries.length > 0 && (
            <>
              <p className="year-big">{recap.countries.length}</p>
              <p className="year-line">{recap.countries.length === 1 ? 'country in your glass' : 'countries in your glass'}</p>
              <p className="year-sub">{listWords(recap.countries.map((c) => c.label), 4)}</p>
            </>
          )}
          {recap.places[0] && (
            <p className="year-line-small">
              Most of your drinking happened in <strong>{recap.places[0].label}</strong>.
            </p>
          )}
        </>
      ),
    })
  }

  if (recap.topFriend) {
    slides.push({
      id: 'friend',
      kicker: 'Your drinking buddy',
      body: (
        <>
          <p className="year-wine">{recap.topFriend.name}</p>
          <p className="year-sub">{plural(recap.topFriend.count, 'bottle')} shared this year</p>
        </>
      ),
    })
  }

  if (recap.bestFind) {
    const { wine, score, price } = recap.bestFind
    slides.push({
      id: 'find',
      kicker: 'Best find',
      body: (
        <>
          <p className="year-wine">{wine.name}</p>
          <p className="year-sub">
            ${Math.round(price)}, and you gave it {formatScoreOutOf(score)}.
          </p>
        </>
      ),
    })
  }

  if (recap.busiestMonth && recap.tastings >= 6) {
    slides.push({
      id: 'month',
      kicker: 'Busiest month',
      body: (
        <>
          <p className="year-wine">{recap.busiestMonth.label}</p>
          <p className="year-sub">{plural(recap.busiestMonth.count, 'tasting')}</p>
        </>
      ),
    })
  }

  if (hasYearProgress(progress)) slides.push(progressSlide(progress, soFar))

  if (recap.tasteLine) {
    slides.push({
      id: 'taste',
      kicker: 'Your taste this year',
      body: <p className="year-wine year-taste">{recap.tasteLine}</p>,
    })
  }

  return slides
}

export function YearInWine({ recap, progress, onClose }: Props) {
  const slides = useMemo(() => buildSlides(recap, progress), [recap, progress])
  // The last index is the summary and share screen.
  const last = slides.length
  const [index, setIndex] = useState(0)
  const [sharing, setSharing] = useState<YearCardFormat | null>(null)
  const [error, setError] = useState('')
  useTabTap({ close: onClose, busy: () => sharing !== null })

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(last, i + 1))
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last, onClose])

  // The share buttons are on the summary: have the card's wordmark and fonts ready by the tap.
  const onSummary = index === last
  useEffect(() => {
    if (onSummary) void preloadYearInWineCard(recap)
  }, [onSummary, recap])

  async function share(format: YearCardFormat) {
    setSharing(format)
    setError('')
    try {
      await shareYearInWine(recap, format)
    } catch {
      setError("Couldn't share right now. Try again.")
    } finally {
      setSharing(null)
    }
  }

  const slide = index < last ? slides[index] : null
  const stats = yearCardStats(recap)

  return (
    <div className="year-recap" role="dialog" aria-label={`Your ${recap.year} in wine`}>
      <div className="year-progress" aria-hidden="true">
        {[...slides, null].map((_, i) => (
          <span key={i} className={i <= index ? 'done' : ''} />
        ))}
      </div>
      <button type="button" className="year-close" aria-label="Close" onClick={onClose}>
        <IconClose size={16} />
      </button>

      {slide ? (
        <div className="year-slide" key={slide.id}>
          <p className="year-kicker">{slide.kicker}</p>
          {slide.body}
          <button
            type="button"
            className="year-tap year-tap-back"
            aria-label="Back"
            onClick={() => setIndex(Math.max(0, index - 1))}
          />
          <button
            type="button"
            className="year-tap year-tap-next"
            aria-label="Next"
            onClick={() => setIndex(index + 1)}
          />
        </div>
      ) : (
        <div className="year-slide year-summary" key="summary">
          <p className="year-kicker">{isYearSoFar(recap.year) ? `${recap.year} so far` : `Your ${recap.year}`}</p>
          <div className="year-stats">
            {stats.map((s) => (
              <div className="year-stat" key={s.label}>
                <span className="year-stat-value">{s.value}</span>
                <span className="year-stat-label">{s.label}</span>
              </div>
            ))}
          </div>
          {recap.topWines[0] && (
            <p className="year-line-small">
              Favorite: <strong>{recap.topWines[0].wine.name}</strong>
            </p>
          )}
          <div className="year-share">
            <button
              type="button"
              className="btn primary"
              disabled={sharing != null}
              onClick={() => void share('story')}
            >
              {sharing === 'story' ? 'Making your card…' : 'Share to Stories'}
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={sharing != null}
              onClick={() => void share('post')}
            >
              {sharing === 'post' ? 'Making your card…' : 'Share as a post'}
            </button>
            {error && <p className="form-error">{error}</p>}
            <button type="button" className="link-btn" onClick={() => setIndex(0)}>
              Watch again
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
