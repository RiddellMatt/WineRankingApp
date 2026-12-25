import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { mock } from 'node:test'
import { showInScrollBox, showWhileOpening } from '../src/lib/showInScrollBox'

/** The wine form at the largest text on an iPhone SE: the types start 115px down a box 274px high (#628). */
function form({ fieldTop = 115, fieldHeight = 259, boxHeight = 274 } = {}) {
  const at = { fieldTop, boxHeight, scrolls: 0 }
  const resized: (() => void)[] = []
  const page = new EventTarget()
  const rect = (top: number, height: number) => ({ top, bottom: top + height, height })
  const box = Object.assign(new EventTarget(), {
    scrollTop: 0,
    children: [],
    getBoundingClientRect: () => rect(140, at.boxHeight),
    scrollTo({ top }: { top: number }) {
      this.scrollTop = top
      at.scrolls += 1
    },
    // Where run 1 ended up on iOS 26.5: as if a distance set while the sheet opens is applied twice.
    scrollBy({ top }: { top: number }) {
      this.scrollTop += top * 2
    },
  })
  const field = { getBoundingClientRect: () => rect(140 + at.fieldTop - box.scrollTop, fieldHeight) }
  Object.assign(globalThis, {
    window: Object.assign(page, { setTimeout: (...a: Parameters<typeof setTimeout>) => setTimeout(...a), clearTimeout: (t: NodeJS.Timeout) => clearTimeout(t) }),
    ResizeObserver: class {
      constructor(run: () => void) { resized.push(run) }
      observe() {}
      disconnect() { resized.length = 0 }
    },
  })
  return {
    at,
    box,
    field: field as unknown as HTMLElement,
    el: box as unknown as HTMLElement,
    resize: () => resized.forEach((run) => run()),
    person: (type: string) => page.dispatchEvent(new Event(type)),
    /** Something other than the person, or a person with nothing we can hear, moves the box. */
    move: (top: number) => { box.scrollTop = top; box.dispatchEvent(new Event('scroll')) },
  }
}

test('the box goes to a position, so iOS cannot apply the distance twice', () => {
  const f = form()
  showInScrollBox(f.el, f.field, 'auto')
  assert.equal(f.box.scrollTop, 100, 'the last line ends at the bottom of the box')
  showInScrollBox(f.el, f.field, 'auto')
  assert.equal(f.at.scrolls, 1, 'nothing moves once it is all in view')
})

test('scrolled past, the box comes back; with too little room, the first choices stay', () => {
  const past = form()
  past.box.scrollTop = 200
  showInScrollBox(past.el, past.field, 'auto')
  assert.equal(past.box.scrollTop, 115)
  const small = form({ boxHeight: 150 })
  showInScrollBox(small.el, small.field, 'auto')
  assert.equal(small.box.scrollTop, 115)
})

test('while the sheet opens, the choices come back whatever moves them', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const f = form({ boxHeight: 372 })
    showWhileOpening(f.el, f.field)
    assert.equal(f.box.scrollTop, 2)
    f.at.boxHeight = 274
    f.resize()
    assert.equal(f.box.scrollTop, 100, 'the box got shorter')
    f.move(200)
    assert.equal(f.box.scrollTop, 115, 'the box was scrolled past them')
    mock.timers.tick(1000)
    f.move(0)
    assert.equal(f.box.scrollTop, 0, 'open: nothing moves it any more')
  } finally {
    mock.timers.reset()
  }
})

test('the first touch, key or wheel ends it, and so does closing the form', () => {
  for (const type of ['pointerdown', 'keydown', 'wheel', null]) {
    const f = form()
    const stop = showWhileOpening(f.el, f.field)
    if (type) f.person(type)
    else stop()
    f.move(0)
    f.resize()
    assert.equal(f.box.scrollTop, 0, String(type))
    stop()
  }
})

test('the wine form shows the types this way, and never by a distance', () => {
  const src = readFileSync(new URL('../src/components/WineForm.tsx', import.meta.url), 'utf8')
  assert.match(src, /if \(askType && .*\) return showWhileOpening\(formBodyRef\.current, typeFieldRef\.current\)/)
  assert.doesNotMatch(src, /scrollBy\(/)
})
