// Whose scan results are kept, and for how long (#695). The app itself is walked by
// scripts/harness/checks/menu-results-kept.mjs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { withPhoto, type ScoreBasis } from '../src/lib/menuResults.ts'
import { keepMenuScan, menuScanSession, type MenuScanState } from '../src/lib/menuScanSession.ts'
import type { WineDraft } from '../src/types.ts'

const basis: ScoreBasis = { wines: [], rankingPreference: 'balanced', tastePrior: null, cellar: 'account' }
const results = (name = 'Plain Creek Pinot Noir'): MenuScanState =>
  ({ phase: 'results', source: 'menu', remaining: 2, ...withPhoto(null, [{ vintage: '2021', name, price: '$48' }], basis) })
const draft = () => ({ name: 'Plain Creek Pinot Noir' }) as WineDraft

/** Someone with results on screen, and marks on the cards. */
function scanned(account: string | null) {
  const session = menuScanSession(account)
  session.setState(results())
  session.setOpenTaste(new Set(['a']))
  session.noteSaved('a', 'wine-1')
  const form = draft()
  session.startAdding('b', form)
  session.noteAdded(form, 'wine-2')
  return session
}

test('the same account finds its results and the marks on its cards again', () => {
  const before = scanned('ann').view()
  keepMenuScan('ann', basis, false)
  assert.equal(menuScanSession('ann').view(), before)
  assert.equal(before.state.phase, 'results')
  assert.deepEqual([[...before.openTaste], before.savedAs.get('a'), before.addedAs.get('b')], [['a'], 'wine-1', 'wine-2'])
})

test('another account, and the same one after signing out, starts empty', () => {
  for (const next of ['ben', null]) {
    scanned('ann')
    keepMenuScan(next, basis, false)
    for (const account of [next, 'ann']) {
      const { state, openTaste, savedAs, addedAs, previewUrl } = menuScanSession(account).view()
      assert.deepEqual([state, openTaste.size, savedAs.size, addedAs.size, previewUrl], [{ phase: 'idle' }, 0, 0, 0, null], `${next} then ${account}`)
    }
  }
  scanned(null)
  assert.equal(menuScanSession('ann').view().state.phase, 'idle', 'nor does a sign-in find what was scanned without one')
})

test('an answer that comes after the account changed is stopped and dropped', () => {
  const old = scanned('ann')
  const request = new AbortController()
  old.abort = request
  old.setState({ phase: 'scanning', pct: 15, mode: 'ai' })
  menuScanSession('ben')
  assert.equal(request.signal.aborted, true)
  old.setState(results())
  old.setPreviewUrl('blob:photo')
  assert.deepEqual([old.view().state, old.view().previewUrl], [{ phase: 'idle' }, null], 'not even the old account’s own copy keeps it')
  menuScanSession('ann')
  assert.equal(menuScanSession('ann').view().state.phase, 'idle')
})

test('only a form opened from a card marks that card', () => {
  const session = menuScanSession('cat')
  const form = draft()
  session.startAdding('a', form)
  // Closed without saving; then wines saved from elsewhere.
  session.noteAdded(null, 'wine-1')
  session.noteAdded(draft(), 'wine-2')
  assert.equal(session.view().addedAs.size, 0)
  session.noteAdded(form, 'wine-3')
  assert.deepEqual([...session.view().addedAs], [['a', 'wine-3']])
})

test('the screen counts as showing only between its mount and its unmount', () => {
  const session = menuScanSession('dee')
  assert.equal(session.onScreen(), false)
  const first = session.showScreen()
  const second = session.showScreen()
  first()
  assert.equal(session.onScreen(), true)
  second()
  assert.equal(session.onScreen(), false)
})

test('a new scan is scrolled to, also when it finds as many wines as the last', () => {
  const session = menuScanSession('eve')
  session.setState(results())
  session.broughtTo = 1
  session.setOpenTaste(new Set(['a']))
  assert.equal(session.broughtTo, 1)
  session.setState({ phase: 'scanning', pct: 15, mode: 'ai' })
  assert.equal(session.broughtTo, null)
})

test('it is held in memory only: nothing is written to the phone', () => {
  assert.doesNotMatch(readFileSync('src/lib/menuScanSession.ts', 'utf8'), /localStorage|sessionStorage|Preferences|Filesystem|indexedDB/)
})
