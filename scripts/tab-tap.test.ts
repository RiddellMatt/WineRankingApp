import assert from 'node:assert/strict'
import test from 'node:test'
import { setFeedbackListener, type ConfirmRequest } from '../src/lib/feedback.ts'
import { handleTabTap, registerSheet, type TabTapRule } from '../src/lib/tabTap.ts'
import { hasUnsavedWine, type WineFormInput } from '../src/lib/unsavedWine.ts'

/** Opens these sheets, the first at the bottom, and taps a tab. */
async function tapOver(sheets: Record<string, Partial<TabTapRule>>, { current = false, answer = null as boolean | null, during = () => {} } = {}) {
  const log: string[] = []
  const asked: ConfirmRequest[] = []
  setFeedbackListener({ toast: () => {}, dismiss: () => {}, confirm: (request) => void asked.push(request) })
  const closers = Object.entries(sheets).map(([name, rule]) => {
    const remove = registerSheet({ current: { ...rule, close: () => { log.push(`close ${name}`); remove() }, slideClose: rule.slideClose && (() => log.push(`slide ${name}`)) } })
    return remove
  })
  try {
    handleTabTap({ isCurrent: () => current, go: () => log.push('go'), stay: () => log.push('stay') })
    const beforeAnswer = [...log]
    during()
    if (answer !== null) asked[0].resolve(answer)
    await new Promise((resolve) => setImmediate(resolve))
    return { log, beforeAnswer, asked: asked.map(({ title, message, confirmLabel, cancelLabel }) => [title, message, confirmLabel, cancelLabel]) }
  } finally {
    closers.forEach((close) => close())
    setFeedbackListener(null)
  }
}
const yes = () => true

test('a tab tap with no sheet open is a plain one (#657)', async () => {
  assert.deepEqual((await tapOver({})).log, ['go'])
})

test('it closes every open sheet, the top one first, then goes to the tab (#657)', async () => {
  const { log, asked } = await tapOver({ form: { unsaved: () => false }, pro: {} })
  assert.deepEqual([log, asked], [['close pro', 'close form', 'go'], []])
})

test('on the tab already showing it closes with the exit motion, and does not scroll or go back (#657)', async () => {
  assert.deepEqual((await tapOver({ pro: { slideClose: () => {} }, quiz: {} }, { current: true })).log, ['close quiz', 'slide pro', 'stay'])
})

test('while anything is busy it does nothing, whatever else is open (#657)', async () => {
  for (const other of [{}, { unsaved: yes }, { question: true }]) {
    const { log, asked } = await tapOver({ form: other, pro: { busy: yes } })
    assert.deepEqual([log, asked], [['stay'], []])
  }
})

test('unsaved text asks first, once for the whole stack, and nothing moves until it is answered (#657)', async () => {
  const words = ["What you've entered won't be saved.", 'Discard', 'Keep editing']
  const stack = { form: { unsaved: yes, discardTitle: 'Discard this wine?' }, pro: {} }
  const kept = await tapOver(stack, { answer: false })
  assert.deepEqual(kept.log, ['stay'])
  assert.deepEqual(kept.asked, [['Discard this wine?', ...words]])
  const gone = await tapOver(stack, { answer: true })
  assert.deepEqual([gone.beforeAnswer, gone.log], [['stay'], ['stay', 'close pro', 'close form', 'go']])
  const both = await tapOver({ ...stack, save: { unsaved: yes } }, { answer: true })
  assert.deepEqual([both.asked, both.log.at(-1)], [[['Discard your changes?', ...words]], 'go'])
})

test('a form can say something else under the question, read when it is asked; over another one it is the usual (#696)', async () => {
  let message = 'too early'
  const form = { unsaved: () => { message = "This wine isn't in your cellar yet."; return true }, discardTitle: 'Discard this wine?', discardMessage: () => message }
  assert.deepEqual((await tapOver({ form, pro: {} })).asked, [['Discard this wine?', "This wine isn't in your cellar yet.", 'Discard', 'Keep editing']])
  assert.deepEqual((await tapOver({ form, save: { unsaved: yes } })).asked, [['Discard your changes?', "What you've entered won't be saved.", 'Discard', 'Keep editing']])
})

test('a purchase that began while it asked is not cut off (#657)', async () => {
  let paying = false
  const { log } = await tapOver({ form: { unsaved: yes }, pro: { busy: () => paying } }, { answer: true, during: () => (paying = true) })
  assert.deepEqual(log, ['stay'])
})

test('a waiting question takes the tap as its Cancel, and the tab stays (#657)', async () => {
  const { log, asked } = await tapOver({ form: { unsaved: yes }, confirm: { question: true } })
  assert.deepEqual([log, asked], [['close confirm', 'stay'], []])
})

test('any change to the wine form since it opened counts as unsaved (#657)', () => {
  const opened: WineFormInput = {
    name: 'Barolo', winery: 'Vietti', vintage: '2019', type: 'Red', varietal: 'Nebbiolo', region: 'Piedmont', glassPrice: '18', bottlePrice: '60',
    purchasedAt: 'FIG', notes: 'Tar', tastingTags: ['oak', 'cherry'], ratingEnjoyment: 8, ratingValue: 7,
    triedOn: '2026-06-15', pours: [{ triedOn: '2026-07-01' }], photos: ['one', 'two'], withFriendIds: ['a', 'b'], taste: null, comparedWithIds: [],
  }
  const changes: { [Field in keyof WineFormInput]: WineFormInput[Field][] } = {
    name: ['a'], winery: ['a'], vintage: ['2020'], type: ['White', null], varietal: ['a'], region: ['a'], glassPrice: ['1'], bottlePrice: ['1'],
    purchasedAt: ['a'], notes: ['a'], tastingTags: [['oak']], ratingEnjoyment: [1], ratingValue: [1],
    triedOn: ['2026-06-16', null], pours: [[], [{ triedOn: '2026-07-02' }], [{ triedOn: '2026-07-01' }, { triedOn: null }]],
    photos: [['one'], ['one', 'two', 'three']], withFriendIds: [['a']], taste: [{ body: 3 }], comparedWithIds: [['a']],
  }
  assert.equal(hasUnsavedWine(opened, { ...opened }), false, 'untouched')
  for (const [field, values] of Object.entries(changes)) {
    for (const value of values) assert.equal(hasUnsavedWine(opened, { ...opened, [field]: value }), true, `${field}: ${JSON.stringify(value)}`)
  }
  assert.equal(hasUnsavedWine(opened, { ...opened, tastingTags: ['cherry', 'oak'], withFriendIds: ['b', 'a'] }), false, 'tapped off and on')
})

test('a sheet that opened another comes back: the tap closes only what is over it (#877)', async () => {
  const sheets = (covered: boolean) => ({ import: { covered: () => covered }, pro: { slideClose: () => {} }, save: {} })
  for (const current of [false, true]) assert.deepEqual((await tapOver(sheets(true), { current })).log, ['close save', 'slide pro', 'stay'])
  assert.deepEqual((await tapOver(sheets(false))).log, ['close save', 'close pro', 'close import', 'go'])
  // Still nothing while money moves.
  assert.deepEqual((await tapOver({ import: { covered: yes }, pro: { busy: yes } })).log, ['stay'])
})
