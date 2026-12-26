import { useEffect, useMemo, useRef, useState } from 'react'
import { SITE_URL } from '../brand'
import { setUserProperties, track } from '../lib/analytics'
import { isNativeApp } from '../lib/platform'
import { RANKING_PREFERENCE_OPTIONS } from '../lib/ranking'
import {
  buildTastePrior,
  isUserIntent,
  quizGrapesFor,
  shuffledOptions,
  suggestGrapes,
  TASTE_QUIZ_STEPS,
  tasteSummary,
  type GrapeAnswer,
  type QuizChoiceStep,
  type QuizOption,
  type QuizStep,
  type TastePrior,
  type TasteQuizAnswers,
} from '../lib/tasteQuiz'
import { useTabTap } from '../lib/tabTap'
import type { RankingPreference } from '../types'
import { CloseButton } from './CloseButton'
import { IconChevron } from './icons/UiIcons'
import { TasteDisplay } from './TasteProfile'

interface Props {
  /** Answers from last time, when retaking. */
  initialAnswers?: TasteQuizAnswers
  retake?: boolean
  /** Called once, when the last question is answered. */
  onComplete: (prior: TastePrior) => void | Promise<void>
  /** Closed before the end. */
  onSkip: () => void
  /** Closed from the result screen, or by a tab tap: nothing is marked as skipped. */
  onClose: () => void
  onScanMenu?: () => void
  onAddWine?: () => void
  /** Opened from scan results: the last screen leads back to them, not to a new scan. */
  onSeeMatches?: () => void
  /**
   * Ends the quiz with the ranking question, so new users get one setup flow.
   * Left out once a preference is set; the old prompt still covers skippers.
   */
  onRankingPreference?: (preference: RankingPreference) => Promise<void>
}

/** Asked last, after the value questions; it is saved as a setting, not in the prior. */
interface RankingStep {
  kind: 'ranking'
  id: 'ranking'
  title: string
  lead: string
}

const RANKING_STEP: RankingStep = {
  kind: 'ranking',
  id: 'ranking',
  title: 'When you rank wines, what matters most?',
  lead: 'You can change this anytime in Settings → Ranking preference.',
}

const GRAPE_CHOICES: { id: GrapeAnswer; label: string }[] = [
  { id: 'love', label: 'Love' },
  { id: 'fine', label: 'Fine' },
  { id: 'no', label: 'Not for me' },
]

async function shareTaste(summary: string): Promise<void> {
  const text = `My wine taste on Decanti: ${summary}. What's yours?`
  track({ name: 'taste_quiz_shared' })
  if (isNativeApp()) {
    const { Share } = await import('@capacitor/share')
    await Share.share({ title: 'My wine taste', text, url: SITE_URL, dialogTitle: 'Share your taste' })
    return
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'My wine taste', text, url: SITE_URL })
    } catch {
      // Closed the share sheet.
    }
    return
  }
  await navigator.clipboard?.writeText(`${text} ${SITE_URL}`)
}

export function TasteQuiz({
  initialAnswers,
  retake = false,
  onComplete,
  onSkip,
  onClose,
  onScanMenu,
  onAddWine,
  onSeeMatches,
  onRankingPreference,
}: Props) {
  // The Cellar card is the intro, so the sheet opens on the first question.
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<TasteQuizAnswers>(initialAnswers ?? {})
  const [ranking, setRanking] = useState<RankingPreference | null>(null)
  const [result, setResult] = useState<TastePrior | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const advanceTimer = useRef<number | null>(null)
  // Not `skip`: the quiz is still offered afterwards.
  useTabTap({ close: onClose, busy: () => saving })

  useEffect(() => {
    track({ name: 'taste_quiz_started', props: { retake } })
    return () => {
      if (advanceTimer.current != null) window.clearTimeout(advanceTimer.current)
    }
  }, [retake])

  // Fixed at open, so saving the answer can't drop the step mid-quiz.
  const [steps] = useState<(QuizStep | RankingStep)[]>(() =>
    onRankingPreference ? [...TASTE_QUIZ_STEPS, RANKING_STEP] : TASTE_QUIZ_STEPS,
  )
  // Shuffled once per opening, so Back shows the same order.
  const [optionOrder] = useState<Record<string, QuizOption[]>>(() =>
    Object.fromEntries(
      steps.flatMap((s) => (s.kind !== 'grapes' && s.kind !== 'ranking' && s.shuffle ? [[s.id, shuffledOptions(s.options)]] : [])),
    ),
  )
  const total = steps.length
  const step = index >= 0 && index < total ? steps[index] : null
  const grapes = useMemo(() => quizGrapesFor(answers.types), [answers.types])

  async function finish(final: TasteQuizAnswers, rankingChoice: RankingPreference | null = ranking) {
    // Grapes hidden by the type filter don't count.
    const shown = new Set(quizGrapesFor(final.types).map((g) => g.key))
    const kept = Object.fromEntries(Object.entries(final.grapes ?? {}).filter(([k]) => shown.has(k)))
    const prior = buildTastePrior({ ...final, grapes: kept })
    setSaving(true)
    setError('')
    try {
      if (rankingChoice && onRankingPreference) {
        await onRankingPreference(rankingChoice)
        track({ name: 'taste_quiz_step', props: { step: 'ranking' } })
      }
      await onComplete(prior)
      track({
        name: 'taste_quiz_completed',
        props: { retake, grapes_rated: Object.keys(prior.grapes).length },
      })
      setResult(prior)
    } catch {
      setError("Couldn't save your taste profile. Check your connection and try again.")
    } finally {
      setSaving(false)
    }
  }

  function next(updated: TasteQuizAnswers = answers) {
    if (step) track({ name: 'taste_quiz_step', props: { step: step.id } })
    if (index + 1 >= total) void finish(updated)
    else setIndex(index + 1)
  }

  function chooseRanking(preference: RankingPreference) {
    setRanking(preference)
    if (advanceTimer.current != null) window.clearTimeout(advanceTimer.current)
    // The last step: finish rather than next(), which would log the step twice.
    advanceTimer.current = window.setTimeout(() => void finish(answers, preference), 180)
  }

  function choose(s: QuizChoiceStep, optionId: string) {
    if (s.kind === 'multi') {
      const current = (answers[s.id] as string[] | undefined) ?? []
      let picked = current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId]
      // "Just starting out" stands alone.
      if (optionId === 'new' && picked.includes('new')) picked = ['new']
      else picked = picked.filter((id) => id !== 'new' || optionId === 'new')
      setAnswers({ ...answers, [s.id]: picked })
      return
    }
    const updated = { ...answers, [s.id]: optionId }
    setAnswers(updated)
    // Sent on the tap, so people who leave after the first question still count.
    if (s.id === 'intent' && isUserIntent(optionId) && optionId !== answers.intent) {
      setUserProperties({ user_intent: optionId })
      const shown = optionOrder[s.id] ?? s.options
      const position = shown.findIndex((o) => o.id === optionId) + 1
      track({ name: 'user_intent_set', props: { intent: optionId, retake, position } })
    }
    if (advanceTimer.current != null) window.clearTimeout(advanceTimer.current)
    advanceTimer.current = window.setTimeout(() => next(updated), 180)
  }

  function setGrape(key: string, answer: GrapeAnswer) {
    const current = { ...(answers.grapes ?? {}) }
    if (current[key] === answer) delete current[key]
    else current[key] = answer
    setAnswers({ ...answers, grapes: current })
  }

  function skip() {
    track({ name: 'taste_quiz_skipped', props: { step: step?.id ?? 'result' } })
    onSkip()
  }

  if (result) {
    const summary = tasteSummary(result)
    const suggestions = suggestGrapes(result)
    return (
      <div className="taste-quiz" role="dialog" aria-modal="true" aria-labelledby="taste-quiz-title">
        <header className="taste-quiz-bar">
          <span />
          <span className="taste-quiz-count">Your taste</span>
          <CloseButton onClick={onClose} label="Done" />
        </header>
        <div className="taste-quiz-body">
          <h2 id="taste-quiz-title" className="taste-quiz-summary">{summary}</h2>
          <TasteDisplay taste={result.target} />
          {suggestions.length > 0 && (
            <p className="taste-quiz-suggest">
              Worth trying: <strong>{suggestions.join(', ')}</strong>
            </p>
          )}
          <p className="taste-quiz-note">
            Menu scans and predicted scores use this until you&apos;ve rated a few wines. Your ratings
            take over from there. Friends see your taste on your profile.
          </p>
        </div>
        <footer className="taste-quiz-footer">
          {onSeeMatches && (
            <button type="button" className="btn primary" onClick={onSeeMatches}>
              See your matches
            </button>
          )}
          {onScanMenu && (
            <button type="button" className="btn primary" onClick={onScanMenu}>
              Scan a wine list
            </button>
          )}
          {onAddWine && (
            <button type="button" className="btn ghost" onClick={onAddWine}>
              Add a wine you&apos;ve tried
            </button>
          )}
          <div className="taste-quiz-links">
            <button type="button" className="link-btn" onClick={() => void shareTaste(summary)}>
              Share my taste
            </button>
            <button type="button" className="link-btn" onClick={onClose}>
              Done
            </button>
          </div>
        </footer>
      </div>
    )
  }

  if (!step) return null
  const picked =
    step.kind === 'multi'
      ? ((answers[step.id] as string[] | undefined) ?? []).length > 0
      : step.kind === 'grapes'
        ? Object.keys(answers.grapes ?? {}).length > 0
        : step.kind === 'ranking'
          ? ranking != null
          : answers[step.id] != null
  // Single choices and the ranking question move on when tapped.
  const needsContinue = step.kind === 'multi' || step.kind === 'grapes' || (step.kind === 'single' && step.optional)
  const last = index + 1 >= total

  return (
    <div className="taste-quiz" role="dialog" aria-modal="true" aria-labelledby="taste-quiz-title">
      <header className="taste-quiz-bar">
        {index > 0 ? (
          <button type="button" className="nav-back" onClick={() => setIndex(index - 1)}>
            <IconChevron className="ui-icon nav-back-chevron" size={22} />
            <span>Back</span>
          </button>
        ) : (
          <span />
        )}
        <span className="taste-quiz-count">
          {index + 1} of {total}
        </span>
        <CloseButton onClick={skip} label={retake ? 'Cancel quiz' : 'Close quiz'} />
      </header>
      <div
        className="taste-quiz-progress"
        role="progressbar"
        aria-label="Quiz progress"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={index + 1}
      >
        <div style={{ width: `${((index + 1) / total) * 100}%` }} />
      </div>

      <div className="taste-quiz-body" key={step.id}>
        {index === 0 && !retake && (
          <p className="taste-quiz-intro">About a minute, no wine knowledge needed.</p>
        )}
        <h2 id="taste-quiz-title">{step.title}</h2>
        {'lead' in step && step.lead && <p className="taste-quiz-lead">{step.lead}</p>}

        {step.kind === 'ranking' ? (
          <div className="taste-quiz-options">
            {RANKING_PREFERENCE_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                className={`taste-quiz-option ${ranking === o.value ? 'active' : ''}`}
                aria-pressed={ranking === o.value}
                disabled={saving}
                onClick={() => chooseRanking(o.value)}
              >
                <span>{o.title}</span>
                <span className="taste-quiz-option-hint">{o.description}</span>
              </button>
            ))}
          </div>
        ) : step.kind === 'grapes' ? (
          <ul className="taste-quiz-grapes">
            {grapes.map((g) => (
              <li key={g.key}>
                <span className="taste-quiz-grape-name">{g.label}</span>
                <span className="taste-quiz-grape-choices">
                  {GRAPE_CHOICES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`chip chip-compact ${answers.grapes?.[g.key] === c.id ? 'active' : ''}`}
                      aria-pressed={answers.grapes?.[g.key] === c.id}
                      onClick={() => setGrape(g.key, c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className={`taste-quiz-options ${step.kind === 'multi' ? 'is-multi' : ''}`}>
            {(optionOrder[step.id] ?? step.options).map((o) => {
              const value = answers[step.id]
              const active = Array.isArray(value) ? value.includes(o.id) : value === o.id
              return (
                <button
                  key={o.id}
                  type="button"
                  className={`taste-quiz-option ${active ? 'active' : ''}`}
                  aria-pressed={active}
                  onClick={() => choose(step, o.id)}
                >
                  <span>{o.label}</span>
                  {o.hint && <span className="taste-quiz-option-hint">{o.hint}</span>}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {(needsContinue || error || saving) && (
        <footer className="taste-quiz-footer">
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {(needsContinue || error) && (
            <button
              type="button"
              className="btn primary"
              disabled={saving || (!picked && !error)}
              onClick={() => (step.kind === 'ranking' ? void finish(answers) : next())}
            >
              {saving ? 'Saving…' : error ? 'Try again' : last ? 'See my taste' : 'Continue'}
            </button>
          )}
          {needsContinue && !error && (
            <button
              type="button"
              className="link-btn taste-quiz-skip"
              disabled={saving}
              style={{ visibility: picked ? 'hidden' : undefined }}
              onClick={() => next()}
            >
              Skip this question
            </button>
          )}
          {saving && !needsContinue && <p className="taste-quiz-saving">Saving…</p>}
        </footer>
      )}
    </div>
  )
}
