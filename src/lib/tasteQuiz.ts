import { STORAGE_PREFIX } from '../brand'
import { VARIETALS } from '../scanner'
import { lookupTaste, REFERENCE_VARIETALS } from '../tasteData'
import { findPhrase } from '../textMatch'
import { TASTE_AXES, type TasteProfile, type WineType } from '../types'
import { snapScore } from './scoreScale'

/**
 * The onboarding taste quiz. A few short questions become a starting taste
 * profile, so predictions and menu scans work before someone has rated
 * anything. Real ratings outweigh it as they arrive.
 *
 * Sweetness and acidity are asked about directly, in plain words, rather than
 * guessed from coffee, chocolate or fruit: those guesses gave dry-white
 * drinkers a sweet profile. Coffee stays, but only as a hint of how much
 * bitterness and grip (tannin) someone enjoys. Design notes: docs/TASTE_QUIZ.md.
 */

export type TasteAxis = keyof TasteProfile
export type GrapeAnswer = 'love' | 'fine' | 'no'

export interface TasteQuizAnswers {
  /**
   * Why they use Decanti (`UserIntent`). Not part of the taste profile: it
   * goes to analytics as the `user_intent` person property, to compare
   * engagement and retention by kind of user.
   */
  intent?: string
  types?: string[]
  sweetness?: string
  coffee?: string
  zest?: string
  texture?: string
  bubbles?: string
  grapes?: Record<string, GrapeAnswer>
  explore?: string
  spend?: string
  /** No longer asked; kept so answers saved by older versions still parse. */
  chocolate?: string
  /** No longer asked; read only when there's no `zest` answer. */
  fruit?: string
}

/** Answers no longer asked: the quiz never shows a step for them. */
type RetiredAnswer = 'chocolate' | 'fruit'

export interface TastePrior {
  version: 1
  /** Preferred point on each axis, 0–100. A missing axis was answered "Not sure". */
  target: TasteProfile
  /** Liking by type, 0–10. Missing means no preference. */
  types: Partial<Record<WineType, number>>
  /** Liking by grape, 0–10, keyed by the grape's canonical name. */
  grapes: Record<string, number>
  /** 0 sticks to favourites, 1 always explores. */
  adventure: number
  /** Usual bottle price range in dollars, when answered. */
  spend?: [number, number]
  answers: TasteQuizAnswers
  completedAt: number
}

export interface QuizOption {
  id: string
  label: string
  hint?: string
}

export interface QuizChoiceStep {
  kind: 'single' | 'multi'
  id: Exclude<keyof TasteQuizAnswers, 'grapes' | RetiredAnswer>
  title: string
  lead?: string
  options: QuizOption[]
  optional?: boolean
  /** Show the options in a random order, fixed for the quiz session, so position doesn't bias the answer. */
  shuffle?: boolean
}

export interface QuizGrapeStep {
  kind: 'grapes'
  id: 'grapes'
  title: string
  lead: string
  optional: true
}

export type QuizStep = QuizChoiceStep | QuizGrapeStep

const NOT_SURE: QuizOption = { id: 'unsure', label: 'Not sure' }

/** Answers to the first question, sent to analytics as `user_intent`. */
export const USER_INTENTS = ['remember', 'collection', 'learn', 'social'] as const
export type UserIntent = (typeof USER_INTENTS)[number]

/** A shuffled copy (Fisher–Yates). `random` is injectable for tests. */
export function shuffledOptions<T>(options: readonly T[], random: () => number = Math.random): T[] {
  const out = [...options]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function isUserIntent(value: unknown): value is UserIntent {
  return typeof value === 'string' && (USER_INTENTS as readonly string[]).includes(value)
}

export const TASTE_QUIZ_STEPS: QuizStep[] = [
  {
    kind: 'single',
    id: 'intent',
    title: 'What brings you to Decanti?',
    lead: 'Pick the one that fits best.',
    shuffle: true,
    options: [
      { id: 'remember', label: "Remember wines I've liked", hint: 'So I can order them again' },
      { id: 'collection', label: 'Keep track of my collection', hint: 'The bottles I have at home' },
      { id: 'learn', label: 'Learn more about wine', hint: 'Find out what I like and why' },
      { id: 'social', label: 'Share wines with friends', hint: "And see what they're drinking" },
    ] satisfies (QuizOption & { id: UserIntent })[],
  },
  {
    kind: 'multi',
    id: 'types',
    title: 'What do you usually reach for?',
    lead: 'Pick as many as you like.',
    options: [
      { id: 'Red', label: 'Red' },
      { id: 'White', label: 'White' },
      { id: 'Rosé', label: 'Rosé' },
      { id: 'Sparkling', label: 'Sparkling' },
      { id: 'Dessert', label: 'Sweet or dessert' },
      { id: 'Orange', label: 'Orange' },
      { id: 'new', label: "I'm just starting out" },
    ],
  },
  {
    kind: 'single',
    id: 'sweetness',
    title: 'How sweet do you like your wine?',
    lead: "Fruity isn't the same as sweet: a dry wine can still taste of fruit.",
    options: [
      { id: 'dry', label: 'Dry', hint: 'Not sweet at all' },
      { id: 'fruity', label: 'Dry but fruity', hint: 'Juicy fruit, no sugar' },
      { id: 'touch', label: 'A touch sweet', hint: 'Like many Rieslings' },
      { id: 'sweet', label: 'Sweet', hint: 'Like Moscato or dessert wine' },
      NOT_SURE,
    ],
  },
  {
    kind: 'single',
    id: 'zest',
    title: 'How should it feel when you sip?',
    options: [
      { id: 'zesty', label: 'Zesty', hint: 'Bright and mouth-watering' },
      { id: 'fresh', label: 'Fresh', hint: 'Lively but balanced' },
      { id: 'smooth', label: 'Smooth', hint: 'Soft and mellow, not tart' },
      NOT_SURE,
    ],
  },
  {
    kind: 'single',
    id: 'coffee',
    title: 'How do you take your coffee or tea?',
    options: [
      { id: 'black', label: 'Strong and black' },
      { id: 'splash', label: 'With a splash of milk' },
      { id: 'sweet', label: 'Sweet and milky' },
      { id: 'none', label: "I don't drink either" },
    ],
  },
  {
    kind: 'single',
    id: 'texture',
    title: "If wine were milk, you'd want…",
    options: [
      { id: 'skim', label: 'Skim', hint: 'Light and easy' },
      { id: 'whole', label: 'Whole', hint: 'In the middle' },
      { id: 'cream', label: 'Cream', hint: 'Rich and full' },
      NOT_SURE,
    ],
  },
  {
    kind: 'single',
    id: 'bubbles',
    title: 'How do you feel about bubbles?',
    options: [
      { id: 'love', label: 'Love them' },
      { id: 'sometimes', label: 'Now and then' },
      { id: 'rarely', label: 'Rarely' },
    ],
  },
  {
    kind: 'grapes',
    id: 'grapes',
    title: 'Any grapes you already know?',
    lead: "Skip any you're not sure about.",
    optional: true,
  },
  {
    kind: 'single',
    id: 'explore',
    title: 'Looking at a wine list, you…',
    options: [
      { id: 'stick', label: 'Stick to what I know' },
      { id: 'mix', label: 'Mix it up' },
      { id: 'new', label: 'Always try something new' },
    ],
  },
  {
    kind: 'single',
    id: 'spend',
    title: 'What do you usually spend on a bottle?',
    optional: true,
    options: [
      { id: 'under15', label: 'Under $15' },
      { id: '15to30', label: '$15–30' },
      { id: '30to60', label: '$30–60' },
      { id: '60plus', label: '$60+' },
    ],
  },
]

/** Grapes in the grid, by the name used in the varietal list. */
export const QUIZ_GRAPES: { key: string; label: string; type: WineType }[] = [
  { key: 'cabernet sauvignon', label: 'Cabernet Sauvignon', type: 'Red' },
  { key: 'merlot', label: 'Merlot', type: 'Red' },
  { key: 'pinot noir', label: 'Pinot Noir', type: 'Red' },
  { key: 'syrah', label: 'Syrah / Shiraz', type: 'Red' },
  { key: 'malbec', label: 'Malbec', type: 'Red' },
  { key: 'tempranillo', label: 'Tempranillo', type: 'Red' },
  { key: 'zinfandel', label: 'Zinfandel', type: 'Red' },
  { key: 'chardonnay', label: 'Chardonnay', type: 'White' },
  { key: 'sauvignon blanc', label: 'Sauvignon Blanc', type: 'White' },
  { key: 'pinot grigio', label: 'Pinot Grigio', type: 'White' },
  { key: 'riesling', label: 'Riesling', type: 'White' },
  { key: 'prosecco', label: 'Prosecco', type: 'Sparkling' },
]

/** Other names that mean the same grape. */
const GRAPE_ALIASES: Record<string, string> = {
  shiraz: 'syrah',
  'pinot gris': 'pinot grigio',
  glera: 'prosecco',
  primitivo: 'zinfandel',
  garnacha: 'grenache',
}

export function canonicalGrape(name: string): string {
  const key = name.trim().toLowerCase()
  return GRAPE_ALIASES[key] ?? key
}

/** The grapes worth showing for the types someone picked; all of them if none. */
export function quizGrapesFor(types: readonly string[] | undefined): typeof QUIZ_GRAPES {
  const picked = new Set((types ?? []).filter((t) => t !== 'new'))
  if (picked.size === 0) return QUIZ_GRAPES
  const shown = QUIZ_GRAPES.filter((g) => picked.has(g.type))
  return shown.length > 0 ? shown : QUIZ_GRAPES
}

const GRAPE_SCORES: Record<GrapeAnswer, number> = { love: 8.5, fine: 6.5, no: 3.5 }

const SPEND_RANGES: Record<string, [number, number]> = {
  under15: [0, 15],
  '15to30': [15, 30],
  '30to60': [30, 60],
  '60plus': [60, 200],
}

/** Turn quiz answers into a taste profile. */
export function buildTastePrior(answers: TasteQuizAnswers, now = Date.now()): TastePrior {
  const target: TasteProfile = {}

  // Asked directly. The old chocolate answer is ignored: it said more about
  // dessert than about wine.
  const sweetness = { dry: 5, fruity: 15, touch: 40, sweet: 70 }[answers.sweetness ?? '']
  if (sweetness != null) target.sweetness = sweetness

  // Bitterness in coffee or tea is a fair guide to how much tannin someone
  // enjoys. It says nothing about sweetness.
  const tannin = { black: 75, splash: 55, sweet: 35 }[answers.coffee ?? '']
  if (tannin != null) target.tannin = tannin

  const acidity =
    answers.zest != null
      ? { zesty: 85, fresh: 62, smooth: 40 }[answers.zest]
      : { citrus: 85, apple: 65, ripe: 40 }[answers.fruit ?? '']
  if (acidity != null) target.acidity = acidity

  const body = { skim: 30, whole: 55, cream: 80 }[answers.texture ?? '']
  if (body != null) target.body = body

  const fizz = { love: 85, sometimes: 60, rarely: 20 }[answers.bubbles ?? '']
  if (fizz != null) target.fizz = fizz

  const types: Partial<Record<WineType, number>> = {}
  const picked = (answers.types ?? []).filter((t) => t !== 'new')
  if (picked.length > 0) {
    const all: WineType[] = ['Red', 'White', 'Rosé', 'Sparkling', 'Dessert', 'Fortified', 'Orange']
    for (const type of all) types[type] = 5.5
    for (const id of picked) {
      if (id === 'Dessert') {
        types.Dessert = 7.5
        types.Fortified = 7.5
      } else if ((all as string[]).includes(id)) {
        types[id as WineType] = 7.5
      }
    }
  }
  const sparkling = { love: 8, sometimes: 6.5, rarely: 4.5 }[answers.bubbles ?? '']
  if (sparkling != null) {
    // "Rarely" outranks ticking Sparkling; the other answers only raise it.
    types.Sparkling = answers.bubbles === 'rarely' ? sparkling : Math.max(types.Sparkling ?? 0, sparkling)
  }

  const grapes: Record<string, number> = {}
  for (const [grape, answer] of Object.entries(answers.grapes ?? {})) {
    if (answer in GRAPE_SCORES) grapes[canonicalGrape(grape)] = GRAPE_SCORES[answer]
  }

  const adventure = { stick: 0.15, mix: 0.5, new: 0.9 }[answers.explore ?? ''] ?? 0.5

  return {
    version: 1,
    target,
    types,
    grapes,
    adventure,
    spend: SPEND_RANGES[answers.spend ?? ''],
    answers,
    completedAt: now,
  }
}

/** Accept only a prior this version of the app can read. */
export function parseTastePrior(raw: unknown): TastePrior | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<TastePrior>
  if (value.version !== 1 || !value.target || typeof value.target !== 'object') return null
  const completedAt = typeof value.completedAt === 'number' ? value.completedAt : 0
  // Rebuild from the raw answers so changes to the mapping reach everyone
  // who took the quiz, without asking them to take it again.
  if (value.answers && typeof value.answers === 'object' && Object.keys(value.answers).length > 0) {
    return buildTastePrior(value.answers, completedAt)
  }
  return {
    version: 1,
    target: value.target,
    types: value.types ?? {},
    grapes: value.grapes ?? {},
    adventure: typeof value.adventure === 'number' ? value.adventure : 0.5,
    spend: value.spend,
    answers: value.answers ?? {},
    completedAt,
  }
}

export interface QuizFit {
  /** Out of 10. */
  score: number
  /** Plain words for menu reasons, e.g. "You said you love Malbec". */
  reason: string
  /** True when it rests on a grape they named, not only on the everyday questions. */
  fromGrape: boolean
}

export interface WineDescriptor {
  name: string
  varietal?: string
  type?: WineType | null
  extraText?: string
  /**
   * The grape, style or place that names this wine's taste profile, when the caller
   * has worked it out; empty for its type's own profile. Left out, the name is searched.
   */
  basis?: string
  /**
   * Menu wines only: a grape counts only for a wine of this type, so one the answers
   * say they love as a red doesn't speak for a Champagne. Null: no grape counts.
   */
  grapeType?: WineType | null
}

/** How far from the target before a wine stops fitting. */
const TOLERANCE = 22

const MISMATCH_WORDS: Record<TasteAxis, [string, string]> = {
  body: ['Lighter', 'Bolder'],
  tannin: ['Softer', 'More tannic'],
  sweetness: ['Drier', 'Sweeter'],
  acidity: ['Rounder', 'Crisper'],
  fizz: ['Less fizzy', 'Fizzier'],
}

function titleCase(s: string): string {
  return s.replace(/(^|[\s/-])\p{L}/gu, (c) => c.toUpperCase())
}

/**
 * How well a wine fits the quiz answers, out of 10. Null when there is
 * nothing to go on: no grape or type, or no answers that bear on it.
 */
export function quizFit(prior: TastePrior, wine: WineDescriptor): QuizFit | null {
  const text = `${wine.varietal ?? ''} ${wine.name} ${wine.extraText ?? ''}`.toLowerCase()
  const grapeHit = wine.grapeType === null ? undefined : findPhrase(text, VARIETALS)
  const type = wine.type ?? grapeHit?.[1] ?? null
  if (!grapeHit && !type) return null

  const parts: { value: number; weight: number }[] = []
  let reason = ''

  // The taste of the wine against the taste they described.
  const profile = (
    wine.basis != null
      ? lookupTaste(wine.basis, '', type ?? 'Red')
      : lookupTaste(grapeHit?.[0] ?? wine.varietal ?? '', wine.name, type ?? 'Red')
  ).taste
  let closeness = 0
  let axes = 0
  let worst: { axis: TasteAxis; gap: number } | null = null
  for (const { key } of TASTE_AXES) {
    const want = prior.target[key]
    const have = profile[key]
    if (want == null || have == null) continue
    // Fizz only matters for sparkling wine.
    if (key === 'fizz' && type !== 'Sparkling') continue
    const gap = (have - want) / TOLERANCE
    closeness += Math.exp(-(gap * gap) / 2)
    axes++
    if (!worst || Math.abs(gap) > Math.abs(worst.gap)) worst = { axis: key, gap }
  }
  if (axes > 0) {
    const fit = closeness / axes
    parts.push({ value: 3 + 6 * fit, weight: 0.6 })
    if (fit >= 0.7) reason = 'Fits the taste you described'
    else if (worst && Math.abs(worst.gap) >= 1) {
      const [lower, higher] = MISMATCH_WORDS[worst.axis]
      reason = `${worst.gap > 0 ? higher : lower} than you usually like`
    } else reason = 'Close to the taste you described'
  }

  const typeLike = type ? prior.types[type] : undefined
  if (typeLike != null) {
    parts.push({ value: typeLike, weight: 0.4 })
    if (!reason) reason = typeLike >= 7 ? `You said you like ${type!.toLowerCase()} wine` : 'Not your usual pick'
  }

  let score: number | null =
    parts.length > 0 ? parts.reduce((s, p) => s + p.value * p.weight, 0) / parts.reduce((s, p) => s + p.weight, 0) : null

  let fromGrape = false
  const ownType = !wine.grapeType || grapeHit?.[1] === wine.grapeType
  const grape = grapeHit && ownType ? canonicalGrape(grapeHit[0]) : null
  const grapeLike = grape ? prior.grapes[grape] : undefined
  if (grape && grapeLike != null) {
    fromGrape = true
    score = score == null ? grapeLike : 0.75 * grapeLike + 0.25 * score
    const name = titleCase(grape)
    reason =
      grapeLike >= 8
        ? `You said you love ${name}`
        : grapeLike >= 6
          ? `You said ${name} is fine`
          : `You said ${name} isn't for you`
  }

  if (score == null) return null
  return { score: snapScore(score), reason, fromGrape }
}

const TYPE_NOUNS: Partial<Record<WineType, string>> = {
  Red: 'reds',
  White: 'whites',
  'Rosé': 'rosé',
  Sparkling: 'bubbles',
  Dessert: 'dessert wines',
  Orange: 'orange wines',
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? ''
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

/** One line, e.g. "Bold, dry reds with structure". */
export function tasteSummary(prior: TastePrior): string {
  const { body, sweetness, acidity, tannin } = prior.target
  // The most telling words first: body, then dry or sweet, then crisp or
  // soft, and "off-dry" only when nothing sharper is left.
  const adjectives: string[] = []
  if (body != null) adjectives.push(body >= 65 ? 'bold' : body <= 40 ? 'light' : 'medium-bodied')
  if (sweetness != null && sweetness <= 25) adjectives.push('dry')
  else if (sweetness != null && sweetness >= 45) adjectives.push('sweet')
  if (acidity != null && acidity >= 75) adjectives.push('crisp')
  else if (acidity != null && acidity <= 45) adjectives.push('soft')
  if (sweetness != null && sweetness > 25 && sweetness < 45) adjectives.push('off-dry')

  const liked = (Object.entries(prior.types) as [WineType, number][])
    .filter(([type, like]) => like >= 7 && TYPE_NOUNS[type])
    .sort((a, b) => b[1] - a[1])
    .map(([type]) => TYPE_NOUNS[type]!)
  const nouns = liked.length > 0 ? joinWords(liked.slice(0, 2)) : 'wines'

  let tail = ''
  if (tannin != null && (liked.length === 0 || liked.includes('reds'))) {
    if (tannin >= 65) tail = ' with structure'
    else if (tannin <= 35) tail = ', smooth and easy'
  }

  if (adjectives.length === 0) {
    return liked.length > 0 ? `${nouns[0].toUpperCase()}${nouns.slice(1)}${tail}` : 'Open to everything'
  }
  const lead = adjectives.slice(0, 2).join(', ')
  return `${lead[0].toUpperCase()}${lead.slice(1)} ${nouns}${tail}`
}

/** Grapes they haven't named that fit their answers best. */
export function suggestGrapes(prior: TastePrior, count = 3): string[] {
  const typeOf = new Map(VARIETALS.map(([name, type]) => [name, type]))
  const answered = new Set(Object.keys(prior.grapes))
  return REFERENCE_VARIETALS
    .map((name) => {
      const canonical = canonicalGrape(name)
      if (answered.has(canonical)) return null
      const type = typeOf.get(name)
      if (!type || type === 'Fortified' || type === 'Dessert') return null
      const fit = quizFit(prior, { name, varietal: name, type })
      return fit ? { name: titleCase(name), score: fit.score } : null
    })
    .filter((g): g is { name: string; score: number } => g != null && g.score >= 6)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map((g) => g.name)
}

// --- Saved on this device -------------------------------------------------

function priorKey(userId: string | null | undefined): string {
  return `${STORAGE_PREFIX}.taste-prior.v1.${userId ?? 'local'}`
}

function skippedKey(userId: string | null | undefined): string {
  return `${STORAGE_PREFIX}.taste-quiz-skipped.v1.${userId ?? 'local'}`
}

export function loadLocalTastePrior(userId: string | null | undefined): TastePrior | null {
  try {
    const raw = localStorage.getItem(priorKey(userId))
    return raw ? parseTastePrior(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function saveLocalTastePrior(userId: string | null | undefined, prior: TastePrior | null): void {
  try {
    if (prior) localStorage.setItem(priorKey(userId), JSON.stringify(prior))
    else localStorage.removeItem(priorKey(userId))
  } catch {
    // Storage blocked: the quiz still applies for this session.
  }
}

export function hasSkippedTasteQuiz(userId: string | null | undefined): boolean {
  try {
    return localStorage.getItem(skippedKey(userId)) === '1'
  } catch {
    return false
  }
}

export function markTasteQuizSkipped(userId: string | null | undefined): void {
  try {
    localStorage.setItem(skippedKey(userId), '1')
  } catch {
    // Storage blocked: the quiz may be offered again next launch.
  }
}

/** Pick the newer of the copy on this device and the one on the account. */
export function newerTastePrior(a: TastePrior | null, b: TastePrior | null): TastePrior | null {
  if (!a) return b
  if (!b) return a
  return b.completedAt > a.completedAt ? b : a
}
