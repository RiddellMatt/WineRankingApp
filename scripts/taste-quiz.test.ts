import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const quiz = await server.ssrLoadModule('/src/lib/tasteQuiz.ts')
const { predictScore } = await server.ssrLoadModule('/src/lib/predictScore.ts')
const { matchParsedMenuWines } = await server.ssrLoadModule('/src/menuMatch.ts')

test.after(async () => {
  await server.close()
})

const boldRedLover = quiz.buildTastePrior({
  types: ['Red'],
  sweetness: 'dry',
  coffee: 'black',
  zest: 'fresh',
  texture: 'cream',
  bubbles: 'rarely',
  grapes: { malbec: 'love', merlot: 'no' },
  explore: 'stick',
})

const crispWhiteLover = quiz.buildTastePrior({
  types: ['White', 'Sparkling'],
  sweetness: 'fruity',
  coffee: 'splash',
  zest: 'zesty',
  texture: 'skim',
  bubbles: 'love',
  explore: 'new',
})

let id = 0
const wine = (name: string, score: number, extra: Record<string, unknown> = {}) => ({
  id: String(++id), name, winery: '', varietal: '', region: '', type: 'Red', status: 'tried',
  ratingEnjoyment: score, ratingValue: null, rating: score, addedAt: id, ...extra,
})

test('answers become a taste profile', () => {
  assert.deepEqual(boldRedLover.target, { sweetness: 5, tannin: 75, acidity: 62, body: 80, fizz: 20 })
  assert.equal(boldRedLover.types.Red, 7.5)
  assert.equal(boldRedLover.types.White, 5.5)
  assert.equal(boldRedLover.grapes.malbec, 8.5)
  assert.equal(boldRedLover.adventure, 0.15)
})

test('"Not sure" leaves an axis out', () => {
  const prior = quiz.buildTastePrior({ sweetness: 'unsure', zest: 'unsure', texture: 'unsure' })
  assert.equal(prior.target.sweetness, undefined)
  assert.equal(prior.target.acidity, undefined)
  assert.equal(prior.target.body, undefined)
})

test('a dry-white drinker who takes sweet, milky coffee still gets a dry profile', () => {
  const prior = quiz.buildTastePrior({
    types: ['White'],
    sweetness: 'dry',
    coffee: 'sweet',
    zest: 'zesty',
    texture: 'skim',
    bubbles: 'sometimes',
    grapes: { 'sauvignon blanc': 'love' },
  })
  assert.equal(prior.target.sweetness, 5)
  assert.equal(quiz.tasteSummary(prior), 'Light, dry whites')
  const sancerre = quiz.quizFit(prior, { name: 'Sancerre Sauvignon Blanc', type: 'White' })
  const moscato = quiz.quizFit(prior, { name: 'Moscato d’Asti', type: 'White' })
  assert.ok(sancerre.score > moscato.score, `${sancerre.score} vs ${moscato.score}`)
})

test('coffee and chocolate never set sweetness', () => {
  const prior = quiz.buildTastePrior({ coffee: 'sweet', chocolate: 'white' })
  assert.equal(prior.target.sweetness, undefined)
  assert.equal(prior.target.tannin, 35)
})

test('a prior saved by the old quiz is rebuilt without the coffee and chocolate guess', () => {
  const old = {
    version: 1,
    target: { tannin: 30, sweetness: 50, acidity: 85 },
    types: { White: 7.5 },
    grapes: {},
    adventure: 0.5,
    answers: { types: ['White'], coffee: 'sweet', chocolate: 'milk', fruit: 'citrus' },
    completedAt: 5,
  }
  const parsed = quiz.parseTastePrior(old)
  assert.equal(parsed.target.sweetness, undefined)
  assert.equal(parsed.target.acidity, 85)
  assert.equal(parsed.completedAt, 5)
  assert.ok(!quiz.tasteSummary(parsed).toLowerCase().includes('sweet'))
})

test('"Rarely" on bubbles wins over ticking sparkling', () => {
  const prior = quiz.buildTastePrior({ types: ['Sparkling'], bubbles: 'rarely' })
  assert.equal(prior.types.Sparkling, 4.5)
})

test('the summary reads like a person would say it', () => {
  assert.equal(quiz.tasteSummary(boldRedLover), 'Bold, dry reds with structure')
  assert.equal(quiz.tasteSummary(crispWhiteLover), 'Light, dry bubbles and whites')
  assert.equal(quiz.tasteSummary(quiz.buildTastePrior({})), 'Open to everything')
})

test('a bold red fits a bold-red drinker better than a sweet white', () => {
  const cab = quiz.quizFit(boldRedLover, { name: 'Napa Cabernet Sauvignon' })
  const moscato = quiz.quizFit(boldRedLover, { name: 'Moscato d’Asti' })
  assert.ok(cab.score > moscato.score, `${cab.score} vs ${moscato.score}`)
  assert.ok(cab.score >= 7, `expected a good fit, got ${cab.score}`)
})

test('a grape named in the quiz decides the reason', () => {
  const malbec = quiz.quizFit(boldRedLover, { name: 'Catena Malbec' })
  assert.equal(malbec.fromGrape, true)
  assert.equal(malbec.reason, 'You said you love Malbec')
  const merlot = quiz.quizFit(boldRedLover, { name: 'Duckhorn Merlot' })
  assert.ok(merlot.score < 5, `expected a low score, got ${merlot.score}`)
})

test('aliases count as the same grape', () => {
  const prior = quiz.buildTastePrior({ grapes: { syrah: 'love' } })
  assert.equal(quiz.quizFit(prior, { name: 'Barossa Shiraz' }).fromGrape, true)
})

test('nothing to go on gives no fit', () => {
  assert.equal(quiz.quizFit(boldRedLover, { name: 'House special' }), null)
})

test('suggested grapes skip ones already named', () => {
  const picks = quiz.suggestGrapes(boldRedLover)
  assert.ok(picks.length > 0)
  assert.ok(!picks.includes('Malbec'))
  assert.ok(!picks.includes('Merlot'))
})

test('the quiz predicts before any wine is rated, and stays open to free accounts', () => {
  const p = predictScore({ name: 'Achaval Ferrer Malbec', type: 'Red' }, [], 'taste_first', boldRedLover)
  assert.ok(p)
  assert.equal(p.fromQuiz, true)
  assert.equal(p.basis, 'your taste quiz')
  assert.equal(p.confidence, 'low')
  assert.ok(p.score >= 7, `expected at least 7, got ${p.score}`)
})

test('without the quiz an empty cellar still predicts nothing', () => {
  assert.equal(predictScore({ name: 'Malbec' }, [], 'taste_first', null), null)
})

test('ratings take over from the quiz', () => {
  // They said they love Malbec, then rated three Malbecs low.
  const cellar = [
    wine('Malbec A', 3, { varietal: 'Malbec' }),
    wine('Malbec B', 3, { varietal: 'Malbec' }),
    wine('Malbec C', 3, { varietal: 'Malbec' }),
    wine('Pinot', 8, { varietal: 'Pinot Noir' }),
  ]
  const p = predictScore({ name: 'Another Malbec', type: 'Red' }, cellar, 'taste_first', boldRedLover)
  assert.equal(p.fromQuiz, false)
  assert.equal(p.basis, 'your 3 Malbecs')
  assert.ok(p.score < 5.5, `expected the ratings to win, got ${p.score}`)
})

test('menu scan ranks by the quiz instead of scoring everything 50', () => {
  const menu = [
    { vintage: '2021', name: 'Moscato d’Asti', price: '12' },
    { vintage: '2019', name: 'Catena Malbec', price: '14' },
    { vintage: '2020', name: 'Napa Cabernet Sauvignon', price: '18' },
  ]
  const plain = matchParsedMenuWines(menu, [], 'balanced')
  assert.ok(plain.every((m: { score: number }) => m.score === 50))

  const ranked = matchParsedMenuWines(menu, [], 'balanced', boldRedLover)
  assert.equal(ranked[0].line.includes('Malbec'), true)
  assert.equal(ranked[ranked.length - 1].line.includes('Moscato'), true)
  assert.ok(ranked[0].reasons.includes('You said you love Malbec'))
})

test('a saved prior survives a round trip, and a bad one is rejected', () => {
  assert.deepEqual(quiz.parseTastePrior(JSON.parse(JSON.stringify(boldRedLover))), boldRedLover)
  assert.equal(quiz.parseTastePrior({ version: 2, target: {} }), null)
  assert.equal(quiz.parseTastePrior('nope'), null)
})

test('the newer of two priors wins', () => {
  const older = { ...boldRedLover, completedAt: 1 }
  const newer = { ...crispWhiteLover, completedAt: 2 }
  assert.equal(quiz.newerTastePrior(older, newer), newer)
  assert.equal(quiz.newerTastePrior(newer, older), newer)
  assert.equal(quiz.newerTastePrior(null, older), older)
})

test('the quiz opens on why they use Decanti, and that answer leaves the taste alone', () => {
  const first = quiz.TASTE_QUIZ_STEPS[0]
  assert.equal(first.id, 'intent')
  assert.equal(first.kind, 'single')
  assert.deepEqual(first.options.map((o: { id: string }) => o.id), [...quiz.USER_INTENTS])
  const answers = { types: ['Red'], sweetness: 'dry', zest: 'fresh' }
  const without = quiz.buildTastePrior(answers, 1)
  const withIntent = quiz.buildTastePrior({ ...answers, intent: 'collection' }, 1)
  assert.deepEqual(withIntent.target, without.target)
  assert.deepEqual(withIntent.types, without.types)
  assert.equal(withIntent.answers.intent, 'collection')
  assert.equal(quiz.parseTastePrior(JSON.parse(JSON.stringify(withIntent)))?.answers.intent, 'collection')
  assert.equal(quiz.isUserIntent('learn'), true)
  assert.equal(quiz.isUserIntent('new'), false)
})

test('the intent answers are shuffled, and every order keeps all four', () => {
  const first = quiz.TASTE_QUIZ_STEPS[0]
  assert.equal(first.shuffle, true)
  assert.ok(quiz.TASTE_QUIZ_STEPS.slice(1).every((s: { shuffle?: boolean }) => !s.shuffle))
  const ids = first.options.map((o: { id: string }) => o.id)
  // random() = 0 always swaps with the front: a full rotation of the list.
  assert.deepEqual(quiz.shuffledOptions(ids, () => 0), ['collection', 'learn', 'social', 'remember'])
  // Just under 1 never swaps.
  assert.deepEqual(quiz.shuffledOptions(ids, () => 0.999), ids)
  const firsts = new Set<string>()
  for (let i = 0; i < 200; i++) {
    const order = quiz.shuffledOptions(ids)
    assert.deepEqual([...order].sort(), [...ids].sort())
    firsts.add(order[0])
  }
  assert.equal(firsts.size, 4)
  assert.deepEqual(ids, [...quiz.USER_INTENTS])
})
