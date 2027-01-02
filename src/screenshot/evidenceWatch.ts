import { IOS_ALTERNATE_RED } from '../lib/nativeAppIcon'
import { loadStoredAppIcon } from '../lib/appIcon'
import { applyOutbox, loadCellarCache, loadOutbox } from '../lib/cellarSync'
import { nativePlatform } from '../lib/platform'
import { logEvidence, logTextSize } from '../lib/screenshotEvidence'
import { getSavedAccount } from '../lib/supabase'
import { testServer } from '../lib/testServer'
import { SAVED_LABEL } from '../lib/menuCardText'
import { loadWines } from '../storage'
import { scanProblems } from './scannedMenu'
import { isFirstRun, launchNumber, SAVING_KEY } from './startCellar'

/**
 * Screenshot builds only, like sampleScreens.ts. Watches the screens the
 * waiting native checks ask about and logs what it measures, because a tap
 * flow calls text visible even when a scrolling box or the tab bar hides it:
 *
 *   DECANTI_LAYOUT PASS|FAIL check=<name> root=<px> bar=<top of the tab bar> ...
 *   DECANTI_NATIVE PASS|FAIL check=<name> ...
 *   DECANTI_DATA PASS|FAIL check=<name> ...      (a first run only)
 *
 * A check is logged once its screen holds still and the tab bar is there, and
 * again only if the answer changes. scripts/sim-screenshots.sh fails on any FAIL, and on a PASS it was
 * told to expect and didn't get. Every check: mobile/CODEMAGIC_SETUP.md, section 7.
 */

interface Reading {
  check: string
  problems: (string | false | null | undefined)[]
  facts?: string
}

const all = (selector: string, within: ParentNode = document) => [...within.querySelectorAll<HTMLElement>(selector)]
const one = (selector: string, within: ParentNode = document) => within.querySelector<HTMLElement>(selector)
const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize)

let probe: HTMLElement | null = null
/**
 * The part of the screen nothing of the phone's covers. The tab bar plugin adds
 * the real bar's own height to the bottom safe area, so its top edge is known here.
 */
function clearArea(): { top: number; bottom: number } {
  if (!probe) {
    probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)'
    document.body.append(probe)
  }
  const { paddingTop, paddingBottom } = getComputedStyle(probe)
  return { top: parseFloat(paddingTop), bottom: innerHeight - parseFloat(paddingBottom) }
}

/**
 * Apple's bar arrives after the first screen does. Until then nothing can be
 * measured, so nothing is logged: a bar that never comes leaves the PASS out.
 */
const barIsThere = () => innerHeight - clearArea().bottom >= 44

// Each settled screen is read twice: as a finger finds it, then with every
// element open to touch, so a cover that lets touches through is found too.
let seeing = false
const seeThrough = document.createElement('style')
seeThrough.textContent = '*,*::before,*::after{pointer-events:auto!important}'

const isClear = (color: string) => color === 'transparent' || /^rgba\(.*, ?0\)$|\/ ?0\)$/.test(color)
const paints = (style: CSSStyleDeclaration) =>
  style.visibility === 'visible' && Number(style.opacity) > 0.05 && (!isClear(style.backgroundColor) || style.backgroundImage !== 'none')

function opacityOf(el: Element | null): number {
  let all = 1
  for (; el; el = el.parentElement) all *= Number(getComputedStyle(el).opacity)
  return all
}

/** What is painted over the control at this point, or null. */
function coverOf(el: HTMLElement, x: number, y: number): string | null {
  for (const hit of document.elementsFromPoint(x, y)) {
    if (el.contains(hit)) return null
    if (opacityOf(hit) <= 0.05) continue
    const box = hit.getBoundingClientRect()
    const around = hit.contains(el)
    const inside = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    // Something around the control, or a neighbour that ends before this point, is only here through its ::before or ::after.
    const painted = around || !inside
      ? ['::before', '::after'].some((part) => { const style = getComputedStyle(hit, part); return style.content !== 'none' && paints(style) })
      : paints(getComputedStyle(hit)) || Boolean(hit.closest('svg, img, canvas, video'))
    if (painted) return hit.getAttribute('class')?.split(' ')[0] ?? hit.tagName.toLowerCase()
  }
  return null
}

/**
 * Whether the person has left this page, titled `title`, for one that is still
 * loading. React keeps the old page until then, hidden and with no size, and shows
 * .view-loading: for about 0.3 s even when the code is there already. That is no
 * fault of the page's. The title changes in the same moment, so a page that
 * vanishes under its own title still fails, whatever shows in its place.
 */
function leaving(page: HTMLElement, title: string): boolean {
  const now = one('.header-page-title')?.textContent
  return page.getClientRects().length === 0 && one('.content .view-loading') !== null && Boolean(now) && now !== title
}

/** Why the control can't be seen and tapped, at its middle and near each edge, or null. */
function unreachable(el: HTMLElement | null, name: string, drawn = el): string | null {
  if (!el) return `no ${name}`
  const box = el.getBoundingClientRect()
  const area = clearArea()
  if (box.bottom > area.bottom + 0.5) return `${name} is ${(box.bottom - area.bottom).toFixed(1)}px under the tab bar`
  if (box.top < area.top - 0.5) return `${name} is ${(area.top - box.top).toFixed(1)}px under the status bar`
  if (box.left < -0.5 || box.right > innerWidth + 0.5) return `${name} runs off the side`
  if (opacityOf(el) < 0.1) return `${name} is invisible`
  // Paint is looked for on what is `drawn`, where a control's tap area is larger than that.
  const shown = seeing && drawn ? drawn.getBoundingClientRect() : box
  const [x0, y0] = [(shown.left + shown.right) / 2, (shown.top + shown.bottom) / 2]
  const points = [[x0, y0], [x0, shown.top + 3], [x0, shown.bottom - 3], [shown.left + 3, y0], [shown.right - 3, y0]]
  // A grabber's tap area may reach over the top of the title under it.
  if (el.matches('h2')) points.splice(1, 1)
  for (const [x, y] of points) {
    if (seeing) {
      const cover = coverOf(el, x, y)
      if (cover) return `${name} has "${cover}" painted over it at ${x.toFixed(0)},${y.toFixed(0)}`
      continue
    }
    const hit = document.elementFromPoint(x, y)
    if (hit && el.contains(hit)) continue
    // A small control next to it may reach over its edge with an invisible, larger tap area.
    const other = hit?.getBoundingClientRect()
    if (other && (y < other.top || y > other.bottom)) continue
    return `${name} is covered or cut off at y=${y.toFixed(0)}`
  }
  return null
}

/** Where a measurement left a box it had scrolled, so that the scroll event that follows isn't taken for movement. */
const putBack = new WeakMap<EventTarget, number>()

/** The same, once the box it scrolls in is at its end. Scrolls and puts it back before anything is drawn. */
function unreachableAtEnd(el: HTMLElement | undefined, name: string): string | null {
  const box = scrollerOf(el ?? null)
  if (!el || !box) return unreachable(el ?? null, name)
  const was = box.scrollTop
  box.scrollTop = box.scrollHeight
  const said = unreachable(el, name)
  box.scrollTop = was
  putBack.set(box, box.scrollTop)
  return said
}

/** The same, once the box it scrolls in has brought it just above the tab bar. */
function unreachableInView(el: HTMLElement, name: string): string | null {
  const box = scrollerOf(el)
  if (!box) return unreachable(el, name)
  const was = box.scrollTop
  box.scrollTop += Math.max(0, el.getBoundingClientRect().bottom + 8 - clearArea().bottom)
  const said = unreachable(el, name)
  box.scrollTop = was
  putBack.set(box, box.scrollTop)
  return said
}

function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let box = el?.parentElement ?? null; box; box = box.parentElement) {
    if (box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY)) return box
  }
  return null
}
const atEnd = (box: HTMLElement) => box.scrollTop + box.clientHeight >= box.scrollHeight - 1

// ---------------------------------------------------------------- #381

/**
 * Where the fade is really drawn. It is a sticky ::after, which has no box a
 * page can read, so an element with its computed style takes its place for a moment.
 */
function fadeOf(body: HTMLElement): DOMRect | null {
  const fade = getComputedStyle(body, '::after')
  if (fade.content === 'none' || fade.display === 'none' || !fade.backgroundImage.includes('gradient')) return null
  const stand = document.createElement('div')
  for (const key of ['display', 'position', 'bottom', 'height', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft'] as const) stand.style[key] = fade[key]
  body.classList.remove('has-more-below')
  body.append(stand)
  const box = stand.getBoundingClientRect()
  stand.remove()
  body.classList.add('has-more-below')
  return box
}

/** Why the fade can't be seen over the choices, or null. */
function fadeHidden(body: HTMLElement, fade: DOMRect): string | null {
  const style = getComputedStyle(body, '::after')
  if (style.visibility !== 'visible' || Number(style.opacity) * opacityOf(body) < 0.9) return 'the fade is invisible'
  // It has to end in a solid colour: "linear-gradient(rgba(0, 0, 0, 0), rgb(255, 255, 255))".
  const end = style.backgroundImage.match(/[a-z]+\([^()]*\)|transparent/g)?.pop()
  if (!end || isClear(end)) return 'the fade ends in no colour'
  if (!seeing) return null
  // A hit on the fade is a hit on the box it belongs to. On a choice, the fade is behind it.
  const x = (fade.left + fade.right) / 2
  for (let y = fade.top + 2; y < fade.bottom - 1; y += 4) {
    if (document.elementFromPoint(x, y) !== body) return 'the fade is behind the choices'
  }
  return null
}

/** One finger, from where it touched the list to where it left it. */
let finger: { y: number; top: number } | null = null
/** After the finger left: where the list would stand had it only followed the finger. */
let lifted: { top: number; firstScroll: number; lastScroll: number } | null = null

function ranking(): Reading[] {
  const body = one('.ranking-onboarding-body')
  if (!body || body.scrollHeight <= body.clientHeight + 1) return []
  const box = body.getBoundingClientRect()
  const cards = all('.ranking-preference-card', body)
  const [first, last] = [cards[0], cards[cards.length - 1]]
  const fade = fadeOf(body)
  const skip = unreachable(one('.ranking-onboarding-skip'), '"Not now"')
  // The box keeps 4px under the last card for its focus ring.
  if (atEnd(body) || last.getBoundingClientRect().bottom <= box.bottom - 3) {
    const problems = [skip, fade && 'the fade is still there with the last choice in view', unreachable(last, 'the last choice')]
    const readings: Reading[] = [{ check: 'ranking-end', problems }]
    const glide = lifted ? body.scrollTop - lifted.top : 0
    // The list went on by itself, further than the finger had moved, and that took it to the end.
    // A jump there takes no time, so it isn't a glide.
    const took = lifted ? lifted.lastScroll - lifted.firstScroll : 0
    if (glide >= 20 && took >= 50) {
      readings.push({ check: 'ranking-momentum', problems, facts: `glide=${glide.toFixed(0)}px for=${took.toFixed(0)}ms` })
    }
    return readings
  }
  const faded = !fade ? 'no fade with more choices below' : Math.abs(fade.bottom - box.bottom) > 1.5 ? `the fade is ${(fade.bottom - box.bottom).toFixed(1)}px off the bottom edge` : fade.height < 16 ? 'the fade has no height' : fadeHidden(body, fade)
  if (body.scrollTop > 1) return [{ check: 'ranking-middle', problems: [skip, faded] }]
  const card = first.getBoundingClientRect()
  return [{
    check: 'ranking-open',
    problems: [skip, faded, fade && card.bottom > fade.top + 0.5 && `the fade covers ${(card.bottom - fade.top).toFixed(1)}px of the first choice`, unreachable(first, 'the first choice')],
    facts: `room=${(body.scrollHeight - body.clientHeight).toFixed(0)}px`,
  }]
}

// ---------------------------------------------------------- #388, #405

/** What is wrong with a button's label: past the border, or a word broken over two lines. */
function labelProblems(button: HTMLElement): string[] {
  const label = button.textContent?.trim() ?? ''
  const box = button.getBoundingClientRect()
  const slack = 0.5
  const spill = (r: DOMRect) => Math.max(box.left + 1 - r.left, r.right - box.right + 1, box.top + 1 - r.top, r.bottom - box.bottom + 1)
  const problems: string[] = []
  const icon = button.querySelector('svg')
  if (icon && spill(icon.getBoundingClientRect()) > slack) problems.push(`"${label}": the icon is outside the button`)
  const words = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
  for (let node = words.nextNode() as Text | null; node; node = words.nextNode() as Text | null) {
    const range = document.createRange()
    range.selectNodeContents(node)
    const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
    if (lines.size > 1) problems.push(`"${label}" takes ${lines.size} lines`)
    const over = spill(range.getBoundingClientRect())
    if (over > slack) problems.push(`"${label}" spills ${over.toFixed(1)}px`)
  }
  return problems
}

const priceOf = (card: Element) => (card.querySelector('.menu-price-value')?.textContent ?? 'none').replace(/\s/g, '')

/** Each wine as it last was, open, with "Save to try", to compare once it says "Saved to try". */
const beforeSave = new Map<string, { size: string; boxes: number[][]; page: number; top: number; drags: number }>()
/** Counts finger movements: between two looks with none, nothing on the screen may move. */
let drags = 0

function boxesOf(card: HTMLElement): number[][] {
  const from = card.getBoundingClientRect()
  return [card, ...all('*', card).filter((el) => !el.closest('svg') && !el.parentElement?.closest('.menu-save-btn'))].map((el) => {
    const r = el.getBoundingClientRect()
    return [r.left - from.left, r.top - from.top, r.width, r.height]
  })
}

function menu(): Reading[] {
  const list = one('.menu-results')
  if (!list || leaving(list, 'Add') || one('.wine-form-modal')) return []
  if (isFirstRun()) return scanned(list)
  const cards = all('.menu-result', list)
  const problems: string[] = []
  const facts: string[] = []
  const saved: Reading[] = []
  const scroller = scrollerOf(list)
  let scored = 0
  if (list.scrollWidth > list.clientWidth || document.documentElement.scrollWidth > innerWidth) problems.push('it scrolls sideways')
  // Where each price ends, and how the buttons of each open wine stand.
  const ends = new Set<number>()
  const shapes = new Set<string>()
  let openOnes = 0
  let openWithPrice = 0
  for (const card of cards) {
    const price = priceOf(card)
    const bad = (text: string) => problems.push(`${price}: ${text}`)
    const box = card.getBoundingClientRect()
    const line = one('.menu-line', card)!.getBoundingClientRect()
    const [score, cost, value, why] = ['.menu-score', '.menu-price', '.menu-price-value', '.menu-why'].map((s) => one(s, card)?.getBoundingClientRect())
    if (!card.matches('.is-unranked')) {
      scored += 1
      if (!score?.width) bad('no score')
      if (!cost?.width || !value?.width) bad('no price')
    }
    const overlap = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
    if (score && overlap(score, line)) bad('the score is over the name')
    if (cost && value) {
      if (overlap(cost, line) || (score && overlap(cost, score)) || (why && overlap(cost, why))) bad('the price is over other words')
      const text = one('.menu-price-value', card)!
      if (value.left < box.left || value.right > box.right || text.scrollWidth > text.clientWidth + 1) bad('the price is cut off')
      const range = document.createRange()
      range.selectNodeContents(text)
      const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
      // The top pick is a card, with room of its own around it.
      if (!card.matches('.is-pick')) ends.add(Math.round(value.right))
      facts.push(`${price}=${lines === 1 ? 'one-line' : `${lines}-lines`}`)
    }
    // The buttons are in the part a tap opens, both or neither (#1017).
    const isOpen = one('.menu-detail', card) !== null
    const buttons = all('.menu-save-btn', card)
    if (!isOpen && buttons.length > 0) bad('a closed wine has buttons')
    if (isOpen) {
      openOnes += 1
      if (cost) openWithPrice += 1
      for (const button of buttons) labelProblems(button).forEach(bad)
      const [a, b] = buttons.map((button) => button.getBoundingClientRect())
      if (!a || !b) bad('a button is missing')
      else {
        const gap = Math.max(b.left - a.right, b.top - a.bottom)
        if (gap < 4) bad(`the buttons are ${gap.toFixed(1)}px apart`)
        if ([a, b].some((r) => r.left < box.left || r.right > box.right)) bad('a button leaves the card')
        shapes.add(Math.abs(a.top - b.top) < 1 ? 'beside' : 'under')
      }
    }

    const name = one('.menu-line', card)!.textContent ?? ''
    const size = `${rootPx()} ${box.width}`
    // How far down the list's page the card is, wherever that is scrolled to.
    const page = box.top + (scroller?.scrollTop ?? 0)
    if (!isOpen) continue
    if (buttons[1]?.textContent !== SAVED_LABEL) beforeSave.set(name, { size, boxes: boxesOf(card), page, top: box.top, drags })
    else {
      const before = beforeSave.get(name)
      if (before?.size !== size) continue
      const after = boxesOf(card)
      const moved = after.length !== before.boxes.length ? Infinity : Math.max(...after.flatMap((r, i) => r.map((n, j) => Math.abs(n - before.boxes[i][j]))))
      saved.push({ check: `menu-saved:${price}`, problems: [
        ...labelProblems(buttons[1]),
        moved > 0.5 && `the card moved ${moved.toFixed(1)}px on Save`,
        Math.abs(page - before.page) > 0.5 && `the page moved the card ${(page - before.page).toFixed(1)}px on Save`,
        drags === before.drags && Math.abs(box.top - before.top) > 0.5 && `the card is ${(box.top - before.top).toFixed(1)}px from where it was on the screen`,
      ] })
    }
  }
  // The sample menu: four wines with a score and a price, and one with neither.
  if (scored !== 4 || cards.length !== 5) problems.push(`${scored} of ${cards.length} wines have a score, not 4 of 5`)
  const readings: Reading[] = [{ check: 'menu-cards', problems, facts: `open=${openOnes} ${facts.join(' ')}` }, ...saved]
  if (openOnes === cards.length) readings.push({ check: 'menu-buttons', problems, facts: `buttons=${[...shapes].join('+')}` })
  // Every price on one line, its end under the others', and every wine's buttons side by side, whatever it
  // costs (#405). Only settled for a 375 wide phone at the default text size, once the priced wines are open.
  if (rootPx() === 16 && innerWidth === 375 && openWithPrice === 4) {
    const want = ['$18/$72', '$48', '$64', '$185'].map((price) => `${price}=one-line`)
    readings.push({ check: 'menu-prices', problems: [
      ...want.map((fact) => !facts.includes(fact) && `not ${fact}`),
      ends.size > 1 && `the prices end at ${[...ends].join(', ')}`,
      [...shapes].join() !== 'beside' && `the buttons are ${[...shapes].join(' and ')}`,
    ], facts: facts.join(' ') })
  }
  const last = cards[cards.length - 1]
  if (scroller && atEnd(scroller) && one('.menu-detail', last)) {
    readings.push({ check: 'menu-last', problems: all('.menu-save-btn', last).map((button) => unreachable(button, `the last "${button.textContent}"`)) })
  }
  return readings
}

// --------------------------------------------------------------- #519

/** A new person's cellar, before their first wine. */
function emptyCellar(): Reading[] {
  const example = one('.cellar-example')
  if (!isFirstRun() || !example || leaving(example, 'Cellar') || one('[role="dialog"]')) return []
  // Someone who signed in to a cellar with wines to try is no new person.
  if (localStorage.getItem(BY_EMAIL_KEY) && (!guest || loadCellarCache(guest)?.length !== 0)) return []
  const counts = all('.cellar-segment-btn').map((button) => button.textContent?.trim())
  // Only the default text size has room for them without a scroll.
  const buttonAt = rootPx() > 16 ? unreachableInView : unreachable
  return [{
    check: 'empty-cellar',
    problems: [
      counts.join() !== 'Tried (0),Want to try (0)' && `the lists say ${counts.join(', ')}`,
      unreachable(one('#cellar-example-title', example), 'the example'),
      ...all('.cellar-example-actions .btn, .cellar-way', example).map((button) => buttonAt(button, `"${button.textContent}"`)),
    ],
  }]
}

/** Whether a wine's card isn't drawn at all, wherever the list is scrolled to. */
function undrawn(line: HTMLElement): boolean {
  const boxes = [line, line.closest('.menu-result') ?? line].map((el) => el.getBoundingClientRect())
  return boxes.some((box) => box.width < 1 || box.height < 1) || opacityOf(line) < 0.1 || getComputedStyle(line).visibility !== 'visible'
}

/** The results of a photo really scanned, against what is printed on it. */
function scanned(list: HTMLElement): Reading[] {
  const lines = all('.menu-line', list)
  const named = lines.map((line) => line.textContent?.trim() ?? '')
  const problems = [...scanProblems(named), unreachable(lines[0], 'the first wine'), ...lines.map((line, i) => undrawn(line) && `"${named[i]}" is hidden`)]
  return [{ check: 'menu-read', problems, facts: `wines=${named.join('|')}` }]
}

/** The cellar on the screen, by name (A to Z), once it holds a wine. What the phone has saved has to match. */
function cellarList(): Reading[] {
  const shown = all('.wine-list .wine-name').map((name) => name.textContent?.trim() ?? '')
  if (shown.length === 0) return []
  // A guest's wines are kept as their account's copy. What hasn't reached it waits beside that: nothing to say yet.
  if (guest && loadOutbox(guest).length > 0) return []
  const wines = guest ? loadCellarCache(guest) ?? [] : loadWines()
  const saved = wines.map((wine) => wine.name)
  return [{
    check: `cellar:${shown.length}:${[...shown].sort().join('+').replace(/\s+/g, '-')}`,
    problems: [[...saved].sort().join('|') !== [...shown].sort().join('|') && `the phone has saved ${saved.join(', ') || 'nothing'}`],
  }]
}

/** With a stand-in server: the welcome screen, with every way in clear to tap. There is no tab bar yet, so this isn't one of `read`'s. */
function welcome(): Reading[] {
  // Not the step after "Continue with email", which has other ways in.
  const screen = one('.auth-welcome:not(.auth-email-step)')
  if (!screen || !testServer() || one('.app-launch-overlay') || moving() || opacityOf(screen) < 1) return []
  const ways = [...all('.btn.oauth', screen), ...all('.auth-guest', screen)]
  const said = ways.map((button) => button.textContent?.trim())
  if (!ways.every((button) => button.matches(':enabled'))) return []
  return [{ check: 'welcome', problems: [ways.length !== 4 && `${ways.length} ways in, not 4`, ...ways.map((button, i) => unreachable(button, `"${said[i]}"`))], facts: `ways=${said.join('|')}` }]
}

/** Set once the person signs in with an email on this install, so that it still counts after the app is opened again. */
const BY_EMAIL_KEY = 'decanti.stand-in-by-email'

/** Whose cellar this is, with a stand-in server. */
let guest: string | null = null
async function lookForGuest(): Promise<void> {
  if (guest || !testServer() || !one('.content')) return
  // As saved on the phone: asking for the session would renew one that ran out, and wait for that.
  const account = await getSavedAccount()
  if (!account?.id || guest) return
  guest = account.id
  // An account that is no guest's is only right where an email was used to sign in. Anywhere else it is a FAIL, at
  // whichever launch it turns up: a PASS for `guest` from an earlier one would otherwise still count.
  const byEmail = !account.guest && localStorage.getItem(BY_EMAIL_KEY) !== null
  log('DATA', { check: byEmail ? 'email-account' : 'guest', problems: [!account.guest && !byEmail && 'the account is not a guest’s'], facts: `id=${account.id}` })
}

// ------------------------------- a server that is out of reach (#648)

let hiddenSince = 0
/**
 * The cellar on the screen while changes wait on the phone, or after the app was
 * closed and opened again: all the wines, as `kept:<launch>:<changes waiting>:<names, A to Z>`.
 */
function keptCellar(): Reading[] {
  // A wine on its way is on the phone before it is on the list behind the form.
  if (!guest || one('.wine-form-modal')) return []
  const waiting = loadOutbox(guest)
  const shown = all('.wine-list .wine-name').map((name) => name.textContent?.trim() ?? '').sort()
  if (shown.length === 0 || (waiting.length === 0 && launchNumber() === 1)) return []
  const saved = applyOutbox(loadCellarCache(guest) ?? [], waiting).map((wine) => wine.name).sort()
  const hidden = all('.wine-list .wine-name').filter(undrawn).map((name) => `"${name.textContent?.trim()}" is hidden`)
  // The list fades in when the app opens: only a wine that stays hidden is wrong.
  hiddenSince = hidden.length === 0 ? 0 : hiddenSince || performance.now()
  if (hiddenSince && performance.now() - hiddenSince < 2000) return []
  return [{
    check: `kept:${launchNumber()}:${waiting.length}:${shown.join('+').replace(/\s+/g, '-')}`,
    problems: [saved.join('|') !== shown.join('|') && `the phone has saved ${saved.join(', ') || 'nothing'}`, ...hidden],
  }]
}

let lineShown = false
/** The app was left with a change still unsent, and is in front again. */
let cameBack = false
/** Leaving the app (#524): what waited on the phone, and that the person had been told, when it went to the background. */
function watchBackground(): void {
  let left: { at: number; waiting: number; told: boolean } | null = null
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      left = { at: Date.now(), waiting: guest ? loadOutbox(guest).length : 0, told: one('.cellar-load-error .load-error-message') !== null }
      return
    }
    if (!left) return
    const { at, waiting, told } = left
    left = null
    cameBack = waiting > 0
    // With nothing unsent there is nothing to have told: any flow may be left and returned to.
    if (!cameBack) return
    log('DATA', { check: `background:${waiting}`, problems: [!told && 'no line above the cellar said so'], facts: `away=${((Date.now() - at) / 1000).toFixed(1)}s` })
  })
}

/** The line above the cellar that says what is wrong, and that it went again once nothing waits. */
function cellarLine(): Reading[] {
  if (!guest || !one('.cellar-segment-btn')) return []
  const said = one('.cellar-load-error .load-error-message')?.textContent ?? ''
  if (said) {
    lineShown = true
    const unsent = /^(\d+) changes? ha(?:sn't|ven't) reached your account yet/.exec(said)?.[1]
    const what = unsent ? `unsent:${unsent}` : /^Couldn't reach your account/.test(said) ? 'unreachable' : /^You're offline/.test(said) ? 'offline' : ''
    return [{ check: `line:${launchNumber()}:${what || 'unknown'}`, problems: [!what && `it says "${said}"`] }]
  }
  return lineShown && loadOutbox(guest).length === 0 ? [{ check: `line-gone:${launchNumber()}${cameBack ? ':after-background' : ''}`, problems: [] }] : []
}

/** What a form may take to close when nobody answers: SAVE_WAIT_MS, and a second for the phone. */
const FORM_LIMIT_MS = 13_000
let saving: { name: string; at: number; closed?: number } | null = null
/** A save that got no answer: when the form closed, and that the person was told where the wine is (#525). */
function savedHere(): void {
  if (!saving) return
  if (!saving.closed) {
    if (one('.wine-form-modal')) return
    saving.closed = performance.now()
    localStorage.removeItem(SAVING_KEY)
    return
  }
  const told = all('.toast').some((toast) => /^Saved on this phone\./.test(toast.textContent ?? ''))
  const took = saving.closed - saving.at
  // A save that worked says nothing of the kind, and closes at once.
  if (!told && performance.now() - saving.closed < 2000) return
  const late = took > FORM_LIMIT_MS
  if (told || late) {
    log('DATA', {
      check: `saved-here:${saving.name.replace(/\s+/g, '-')}`,
      problems: [late && 'the form closed too late', !told && 'nothing said that the wine is on this phone'],
      facts: `form-closed-after=${(took / 1000).toFixed(1)}s`,
    })
  }
  saving = null
}

/** What the taps of a first run did. Not measurements, so they don't wait for the screen to hold still. */
function watchFirstRun(): void {
  // Before the app's own handler, which empties the field.
  window.addEventListener('change', (event) => {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (!file) return
    photoAsked = performance.now()
    void createImageBitmap(file).then((image) => `${image.width}x${image.height}`, () => 'unreadable')
      .then((pixels) => log('DATA', { check: 'photo-picked', problems: [pixels === 'unreadable' && 'it is not a picture'], facts: `type=${file.type} bytes=${file.size} pixels=${pixels}` }))
  }, { capture: true })
  if (testServer()) {
    watchBackground()
    watchPlans()
    // The forms on the welcome screen are the email ones.
    window.addEventListener('submit', (event) => {
      if ((event.target as Element).closest('.auth-welcome')) localStorage.setItem(BY_EMAIL_KEY, '1')
    }, { capture: true })
    window.addEventListener('click', (event) => {
      if (one('.account-hero') && (event.target as Element).closest('.confirm-sheet')) photoAsked = performance.now()
      const form = (event.target as Element).closest('.wine-form-submit') && one('.wine-form-modal')
      if (!form) return
      saving = { name: form.querySelector<HTMLInputElement>('input[placeholder^="e.g. Barolo"]')?.value ?? '', at: performance.now() }
      localStorage.setItem(SAVING_KEY, saving.name)
    }, { capture: true })
  }
  let was = ''
  let saidWas = ''
  window.setInterval(() => {
    savedHere()
    // Only the on-device reader says this; the AI scan has a screen of its own.
    if (/^Reading menu… \d+%$/.test(one('.finder-words h2')?.textContent ?? '')) log('DATA', { check: 'basic-scan', problems: [] })
    void lookForGuest()
    timePhotoWords()
    const readings = [...welcome(), ...cellarList(), ...keptCellar(), ...cellarLine()]
    // Twice in a row, so a save caught halfway isn't taken for a fault.
    if (JSON.stringify(readings) === was) readings.forEach((reading) => log('DATA', reading))
    was = JSON.stringify(readings)
    // Measured here and not by `look`, which waits for a tab bar: the welcome screen has none.
    const said = moving() ? [] : [...wayInSaid(), ...offlinePages()]
    if (JSON.stringify(said) === saidWas) said.forEach((reading) => log('LAYOUT', reading))
    saidWas = JSON.stringify(said)
  }, 100)
}

// ------------------------------------------- #406, #414, #419 and #537

/** What the last touch began on, to tell what closed the share sheet. */
type SharePart = 'title' | 'grabber' | 'middle'
let touched: SharePart | null = null
let shareOpen = false
let closedBy: SharePart | null = null

function sheets(): Reading[] {
  const readings: Reading[] = []
  const share = one('.share-sheet-panel')
  if (share) {
    shareOpen = true
    closedBy = null
    const problems = [
      unreachable(one('.share-sheet-title', share), 'the title'),
      ...all('.share-sheet-secondary button', share).map((b) => unreachable(b, `"${b.textContent}"`)),
    ]
    const scrolled = (one('.share-sheet-body', share)?.scrollTop ?? 0) > 1
    if (!scrolled) readings.push({ check: 'share-open', problems })
    else if (touched === 'middle') readings.push({ check: 'share-scrolled', problems })
  } else if (shareOpen) {
    shareOpen = false
    closedBy = touched
  }
  // Cancel is none of the three, so closing with it says nothing here.
  if (closedBy) readings.push({ check: `share-closed-by-${closedBy}`, problems: [closedBy === 'middle' && 'scrolling the middle closed the sheet'] })

  // The import borrows the panel's looks and isn't what follows a save.
  const reveal = one('.rank-reveal-panel:not(.import-sheet)')
  if (reveal && !share) {
    const buttons = all('.rank-reveal-footer button', reveal)
    readings.push({ check: 'saved-buttons', problems: [buttons.length < 3 && 'a button is missing', ...buttons.map((b) => unreachable(b, `"${b.textContent?.trim()}"`))], facts: buttons.map((b) => b.textContent?.trim()).join('/') })
  }

  const shop = one('.shop-age-gate')
  if (shop) {
    const buttons = all('.modal-actions button', shop)
    readings.push({ check: 'shop-age', problems: [buttons.length < 2 && 'a button is missing', unreachable(one('h2', shop), 'the title'), ...[...buttons, one('.sheet-close', shop)].map((b) => unreachable(b, `"${b?.textContent || 'Close'}"`))] })
  }

  const wine = one('.wine-detail-sheet')
  // A badge or a level comes down over the top of the sheet, and goes again.
  if (wine && !share && !shop && !one('.confirm-sheet') && !passing('.badge-toast, .xp-toast')) {
    // Close's tap area reaches under the fade below the header; its disc doesn't.
    const close = one('.sheet-close', wine)
    readings.push({ check: 'wine-details', problems: [unreachable(one('.wine-detail-name', wine), 'the name'), unreachable(close, 'Close', (close && one('.sheet-close-disc', close)) ?? close), ...all('.wine-detail-footer button', wine).map((b) => unreachable(b, `"${b.getAttribute('aria-label') ?? b.textContent}"`))] })
  }

  const tiers = one('.badge-tiers-modal')
  if (tiers) {
    readings.push({ check: 'badge-tiers', problems: [unreachable(one('h2', tiers), 'the title'), unreachable(one('.sheet-close', tiers), 'Close'), unreachableAtEnd(all('.badge-tiers-goal', tiers).pop(), 'the last goal')] })
  }

  const quiz = one('.taste-quiz')
  const grapes = quiz ? all('.taste-quiz-grapes li', quiz) : []
  if (quiz && grapes.length > 0) {
    readings.push({ check: 'quiz-grapes', problems: [...['.nav-back span', '.sheet-close', '.taste-quiz-footer .btn', '.taste-quiz-skip'].map((s) => unreachable(one(s, quiz), s)), unreachableAtEnd(grapes[grapes.length - 1], 'the last grape')] })
  }

  const form = one('.wine-form-modal')
  const chips = form ? all('.type-chip', form) : []
  const save = form && one('.modal-actions .btn.primary', form)
  // Only the form that asks for the type starts at the types.
  if (save && /ask the staff/.test(one('#wine-type-hint', form)?.textContent ?? '') && !chips.some((chip) => chip.getAttribute('aria-checked') === 'true')) {
    const line = one('#wine-type-hint', form)
    const top = save.getBoundingClientRect().top
    const wanted: [HTMLElement | null, string][] = [...chips.map((chip): [HTMLElement, string] => [chip, chip.textContent ?? '']), [line, 'the line under the types']]
    readings.push({
      check: `type-form:${/wishlist/i.test(save.textContent ?? '') ? 'wishlist' : 'cellar'}:${line?.classList.contains('field-error') ? 'asked' : 'opened'}`,
      problems: [chips.length !== 7 && `${chips.length} types`, unreachable(save, 'the button'), ...wanted.map(([el, name]) => unreachable(el, name) ?? (el!.getBoundingClientRect().bottom > top && `${name} is under the button`))],
    })
  }
  return readings
}

// --------------------------------------------------------- #593, #614

/**
 * The least that counts as the software keyboard. With a hardware keyboard iOS shows only a thin bar, and on an
 * iPhone the plugin reports its real height, about 55px. The keyboard itself is over 200px.
 */
const KEYBOARD_UP_PX = 150
/** How much of the screen iOS says its keyboard takes, from the bottom. 0 when it is away, or only that thin bar is up. */
let keyboardHeight = 0
async function watchKeyboard(): Promise<void> {
  const { Keyboard } = await import('@capacitor/keyboard')
  await Keyboard.addListener('keyboardDidShow', (info) => void (keyboardHeight = info.keyboardHeight >= KEYBOARD_UP_PX ? info.keyboardHeight : 0))
  await Keyboard.addListener('keyboardDidHide', () => void (keyboardHeight = 0))
}

/** Why the message can't be read whole, or null: also when it ends behind the keyboard, which nothing in the page can find. */
function underKeyboard(el: HTMLElement, name: string): string | false {
  const past = el.getBoundingClientRect().bottom - (screen.height - keyboardHeight)
  return past > 0.5 && `${name} is ${past.toFixed(1)}px under the keyboard`
}
/** Why the message's own box doesn't hold all of it, or false: `textContent` and the box's edges can't tell. */
const cutShort = (el: HTMLElement, name: string): string | false =>
  el.scrollHeight > el.clientHeight + 1 && `${name} is cut off inside its box, by ${el.scrollHeight - el.clientHeight}px`
const placeOf = (el: HTMLElement, name: string) => `${name}=${el.getBoundingClientRect().top.toFixed(0)}-${el.getBoundingClientRect().bottom.toFixed(0)} keyboard=${(screen.height - keyboardHeight).toFixed(0)}`
const keyboardIs = () => (keyboardHeight > 0 ? 'keyboard-up' : 'keyboard-away')

/** What the line under "Send request" may say, whole, and the check each is. */
const FRIEND_REPLIES: Record<string, string> = {
  'No account found with that email.': 'friend-reply',
  "Couldn't send the request. Please try again.": 'friend-refused',
  "Couldn't send the request. You're offline or the connection dropped. Try again when you're back online.": 'friend-dropped',
}
/** The line under "Send request": above the tab bar, and above the keyboard while that is up. */
function friendReply(): Reading[] {
  const reply = one('.friends-add .form-error')
  if (!reply) return []
  const said = reply.textContent?.trim() ?? ''
  return [{
    check: `${FRIEND_REPLIES[said] ?? 'friend-reply'}:${keyboardIs()}`,
    problems: [!FRIEND_REPLIES[said] && `it says "${said}"`, unreachable(reply, 'the reply'), cutShort(reply, 'the reply'), underKeyboard(reply, 'the reply')],
    facts: placeOf(reply, 'reply'),
  }]
}

// ------------------------------------------------------------- #452 A

/**
 * Why a way in didn't work, with the text size in the check's name: only the largest settles it.
 * `way-in-said` is the welcome screen's message, `email-said` the email form's.
 */
function wayInSaid(): Reading[] {
  const page = one('.auth-welcome')
  if (!page || !testServer() || one('.app-launch-overlay')) return []
  const form = page.matches('.auth-email-step')
  const message = one(form ? '.form-error, .auth-notice p' : '.auth-notice p', page)
  if (!message) return []
  const said = message.textContent?.trim() ?? ''
  const wanted = form ? "Couldn't reach Decanti. Check your connection and try again." : 'You need a connection to sign in or try Decanti. Try again when you have signal.'
  return [{
    check: form ? `email-said:${keyboardIs()}:${rootPx()}` : `way-in-said:${rootPx()}`,
    problems: [said !== wanted && `it says "${said}"`, unreachable(message, 'the message'), cutShort(message, 'the message'), underKeyboard(message, 'the message')],
    facts: `${placeOf(message, 'message')} clock=${clearArea().top.toFixed(0)}`,
  }]
}

// --------------------------------------------------------------- #447

/** What Edit profile says after a photo change, word for word, and the check each is. */
const PHOTO_WORDS: Record<string, string> = {
  "Couldn't remove your profile photo. You're offline or the connection dropped. Try again when you're back online.": 'remove-failed',
  "Couldn't update your profile photo. You're offline or the connection dropped. Try again when you're back online.": 'change-failed',
  'Profile photo updated.': 'changed',
  'Profile photo removed.': 'removed',
}
/** "At once", with a moment for a slow simulator. */
const PHOTO_LIMIT_MS = 5000
/** When the photo picked, or the removal confirmed, set the app to work. */
let photoAsked = 0
let photoWords = ''
let photoTook = 0
/** Times each message as it comes; `photoSaid` measures it once the page holds still. */
function timePhotoWords(): void {
  const said = one('.account-hero') ? one('.account-flash p')?.textContent?.trim() ?? '' : ''
  if (said !== photoWords) photoTook = performance.now() - photoAsked
  photoWords = said
}
function photoSaid(): Reading[] {
  const line = one('.account-flash p')
  if (!line || !photoWords || line.textContent?.trim() !== photoWords || one('.confirm-sheet')) return []
  return [{
    check: `photo-said:${PHOTO_WORDS[photoWords] ?? 'unknown'}`,
    problems: [!PHOTO_WORDS[photoWords] && `it says "${photoWords}"`, photoTook > PHOTO_LIMIT_MS && 'it came too late', unreachable(line, 'the message'), cutShort(line, 'the message')],
    facts: `after=${(photoTook / 1000).toFixed(1)}s`,
  }]
}

// ------------------------------------------- #412, #800: believing there is no connection

/** The offline pill: whole, clear of the phone's own bars and of `others`. */
function pillProblems(pill: HTMLElement, others: [HTMLElement | null, string][]): (string | false | null)[] {
  const [box, area] = [pill.getBoundingClientRect(), clearArea()]
  return [
    box.top < area.top - 0.5 && `the pill is ${(area.top - box.top).toFixed(1)}px under the status bar`,
    box.bottom > area.bottom + 0.5 && `the pill is ${(box.bottom - area.bottom).toFixed(1)}px under the tab bar`,
    (box.left < -0.5 || box.right > innerWidth + 0.5) && 'the pill runs off the side',
    opacityOf(pill) < 0.9 && 'the pill is see-through',
    cutShort(pill, 'the pill'),
    ...others.map(([el, name]) => {
      const other = el?.getBoundingClientRect()
      return Boolean(other && other.top < box.bottom - 0.5 && other.bottom > box.top + 0.5 && other.left < box.right && other.right > box.left) && `the pill meets ${name}`
    }),
  ]
}
const pillAt = (pill: HTMLElement) => `pill=${pill.getBoundingClientRect().top.toFixed(0)}-${pill.getBoundingClientRect().bottom.toFixed(0)} clock=${clearArea().top.toFixed(0)}`

/**
 * #412, with the pill up: every way in and both legal links on the welcome screen, as `welcome-offline:<launch>`,
 * and every button of the guide, as `guide-offline:<step>`. No tab bar stands on the first, so `look` can't measure it.
 */
function offlinePages(): Reading[] {
  const pill = one('.offline-banner')
  if (!pill || !testServer() || one('.app-launch-overlay')) return []
  const named = (elements: HTMLElement[]) => elements.map((el): [HTMLElement, string] => [el, `"${el.textContent?.trim()}"`])
  const screen = one('.auth-choices')
  if (screen) {
    const ways = [...all('.btn.oauth', screen), ...all('.auth-guest', screen)]
    const parts = named([...ways, ...all('.auth-legal a', screen)])
    return [{
      check: `welcome-offline:${launchNumber()}`,
      problems: [(ways.length !== 4 || parts.length !== 6) && `${ways.length} ways in and ${parts.length - ways.length} legal links, not 4 and 2`, ...parts.map(([el, name]) => unreachable(el, name)), ...pillProblems(pill, parts)],
      facts: pillAt(pill),
    }]
  }
  const card = one('.user-guide-card')
  if (!card || !barIsThere()) return []
  const step = /^(\d) of (\d)$/.exec(one('.user-guide-kicker', card)?.textContent?.trim() ?? '')
  const buttons = named(all('button', card))
  return [{
    check: `guide-offline:${step?.[1] ?? 'unknown'}`,
    problems: [step?.[2] !== '6' && 'not a guide of 6 steps', buttons.length < 2 && 'a button is missing', ...buttons.map(([el, name]) => unreachable(el, name)), ...pillProblems(pill, [[card, 'the card'], ...buttons])],
    facts: `${pillAt(pill)} buttons=${buttons.map(([el]) => el.textContent?.trim().replace(/\s+/g, '-')).join('/')}`,
  }]
}

/** Where the badge toast stood with the pill under it, to tell that it came down after that. */
let badgeOverPill = 0
/**
 * #800: "Curator unlocked" over what else is at the bottom of the screen, named in the check:
 * `badge-toast:over-both`, and `badge-toast:came-down` once the pill has gone and left the message.
 * Another badge is another flow's, such as a guest's "First Pour", and isn't measured; in offline-badge
 * it leaves the needed lines unlogged, so that flow fails.
 */
function badgeToast(): Reading[] {
  const badge = one('.badge-toast:not(.is-leaving)')
  // Over an open form it isn't raised, on purpose (#843).
  if (!badge || !testServer() || one('.wine-form-modal, .wine-detail-sheet, .is-leaving')) return []
  if (one('.badge-toast-title', badge)?.textContent?.trim() !== 'Curator unlocked') return []
  const [message, pill] = [one('.toast-region .toast'), one('.offline-banner')]
  if (!message) return []
  const stack = [badge, message, ...(pill ? [pill] : [])]
  const names = ['the badge toast', 'the message', 'the pill']
  const box = badge.getBoundingClientRect()
  const cameDown = !pill && badgeOverPill > 0
  if (pill) badgeOverPill = box.bottom
  return [{
    check: `badge-toast:${pill ? 'over-both' : cameDown ? 'came-down' : 'over-message'}`,
    problems: [
      unreachable(badge, names[0]),
      ...stack.slice(1).map((el, i) => el.getBoundingClientRect().top < stack[i].getBoundingClientRect().bottom && `${names[i]} meets ${names[i + 1]}`),
      ...(pill ? pillProblems(pill, []) : []),
      cameDown && box.bottom <= badgeOverPill + 1 && 'the badge toast did not come down',
    ],
    facts: stack.map((el, i) => `${['badge', 'message', 'pill'][i]}=${el.getBoundingClientRect().top.toFixed(0)}-${el.getBoundingClientRect().bottom.toFixed(0)}`).join(' '),
  }]
}

// ------------------------------------------------------- #416, #390

const PRO_PARTS: [string, string, number][] = [
  // What it is, where it is, and how many there have to be with the yearly plan and its trial chosen.
  ['a benefit', '.pro-paywall-benefits li', 3], ['a trial step', '.pro-paywall-timeline li', 3], ['a plan', '.pro-paywall-plan', 2], ['the button', '.pro-paywall-cta', 1],
  ['the terms', '.pro-paywall-terms > span', 1], ['Restore', '.pro-paywall-restore', 1], ['a link', '.pro-paywall-links > *', 3],
]
/** The plans before the plan was changed, and how far the change moved them. */
let plansBefore = 0
let plansMoved: { plan: string; by: number } | null = null
let proWasOffline = false
/** Said already: measuring them scrolls the sheet, which would stop the scroll a tap on the arrow began. */
const partsSaid = new Set<string>()

/** Every part, each scrolled to where a finger could take it: clear there of the bars, the header and the pill. */
function proParts(sheet: HTMLElement): string[] {
  const close = one('.sheet-close', sheet)
  const header = one('.modal-header', sheet)!
  const pill = one('.offline-banner')
  const low = pill ? Math.min(clearArea().bottom, pill.getBoundingClientRect().top) : clearArea().bottom
  const problems: string[] = []
  // The app's own listener hears of it at once, so the arrow comes and goes as under a finger.
  const scrollTo = (box: HTMLElement, top: number) => {
    box.scrollTop = top
    putBack.set(box, box.scrollTop)
    box.dispatchEvent(new Event('scroll'))
  }
  for (const [name, selector, wanted] of PRO_PARTS) {
    const parts = all(selector, sheet)
    if (parts.length !== wanted) problems.push(`${parts.length} of ${name}, not ${wanted}`)
    for (const part of parts) {
      const said = `${name} ("${part.textContent?.trim().slice(0, 24)}")`
      const box = scrollerOf(part)
      const was = box?.scrollTop ?? 0
      // Its start just under the header, or as near as the end of the sheet lets it.
      if (box) scrollTo(box, was + part.getBoundingClientRect().top - header.getBoundingClientRect().bottom - 4)
      const at = part.getBoundingClientRect()
      const wrong = unreachable(part, said) ?? (at.top < header.getBoundingClientRect().bottom - 0.5 ? `${said} is under the header` : at.bottom > low + 0.5 ? `${said} ends ${(at.bottom - low).toFixed(1)}px too low` : cutShort(part, said) || null)
      if (wrong) problems.push(wrong)
      const shut = unreachable(close, 'Close')
      if (shut) problems.push(`with ${said} in view, ${shut}`)
      if (box) scrollTo(box, was)
    }
  }
  return problems
}

/** The price on each plan, whole and on one line. */
const priceProblems = (sheet: HTMLElement): string[] => all('.pro-paywall-plan', sheet).flatMap((card) => {
  const price = one('.pro-paywall-plan-price', card)
  if (!price) return ['a plan has no price']
  const range = document.createRange()
  range.selectNodeContents(price)
  const [words, box] = [range.getBoundingClientRect(), card.getBoundingClientRect()]
  const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
  return [
    lines > 1 && `"${price.textContent}" takes ${lines} lines`,
    (words.left < box.left || words.right > box.right || words.bottom > box.bottom) && `"${price.textContent}" leaves its card`,
    price.scrollWidth > price.clientWidth + 1 && `"${price.textContent}" is cut off`,
  ].filter((problem) => problem !== false)
})

/**
 * The Pro sheet with its real footer, whose prices come from the stand-in store. `<how>` is `online`, `offline`
 * or, once the pill has gone again under an open sheet, `back`; `<root>` the text size, as only the largest settles it.
 * `pro-close` is Close alone after that, `pro-top` the sheet as it opens, `pro-plans` with the plans in view, `pro-parts` all of it, `pro-chose` a plan chosen.
 */
function proSheet(): Reading[] {
  const sheet = one('.pro-paywall')
  if (!sheet) {
    proWasOffline = false
    plansMoved = null
    return []
  }
  if (!testServer() || !one('.pro-paywall-restore', sheet)) return []
  const pill = one('.offline-banner')
  if (pill) proWasOffline = true
  const how = `${pill ? 'offline' : proWasOffline ? 'back' : 'online'}:${rootPx()}`
  const close = one('.sheet-close', sheet)
  const plans = one('.pro-paywall-plans', sheet)!
  const prices = all('.pro-paywall-plan-price', sheet).map((price) => price.textContent?.trim())
  const wrongPrices = prices.join() !== '$59.99/year,$6.99/month' && `the prices are ${prices.join(' and ')}`
  const always = [unreachable(close, 'Close'), ...(pill ? pillProblems(pill, [[one('.modal-header', sheet), 'the header']]) : [])]
  const facts = `footer=${sheet.classList.contains('footer-unpinned') ? 'scrolls' : 'pinned'}${pill ? ` ${pillAt(pill)}` : ''}`
  const readings: Reading[] = []
  // Wherever the sheet stands by then: coming back online can move it.
  if (how.startsWith('back')) readings.push({ check: `pro-close:${how}`, problems: always, facts: `${facts} scrolled=${sheet.scrollTop.toFixed(0)}` })
  // The sheet scrolls to keep the plans where they were, and WebKit scrolls by whole pixels: up to 1px is left over (0.7 on iOS 16.4).
  if (plansMoved) readings.push({ check: `pro-chose:${plansMoved.plan}:${how}`, problems: [Math.abs(plansMoved.by) > 1 && `the plans moved ${plansMoved.by.toFixed(1)}px`, ...always], facts })
  const parts = `pro-parts:${how}`
  if (!partsSaid.has(parts) && all('.pro-paywall-timeline li', sheet).length > 0) {
    readings.push({ check: parts, problems: [wrongPrices, ...priceProblems(sheet), ...proParts(sheet)], facts })
    // The rest comes with the next reading: right after that scroll and back, iOS 16.4 doesn't find the sticky arrow where it stands.
    return readings
  }
  const seen = plans.getBoundingClientRect()
  if (sheet.scrollTop < 1) {
    // Somebody has to see that there is more: the arrow, unless the prices are there already.
    const cue = one('.pro-paywall-cue.is-below button', sheet)
    const shown = all('.pro-paywall-plan-price', sheet).every((price) => !unreachable(price, 'a price'))
    readings.push({ check: `pro-top:${how}`, problems: [unreachable(one('#pro-paywall-title', sheet), 'the title'), !shown && unreachable(cue, 'the way to the plans'), ...always], facts: `${facts} plans=${shown ? 'in-view' : 'below'}` })
  } else if (seen.top >= one('.modal-header', sheet)!.getBoundingClientRect().bottom - 0.5) {
    const cards = all('.pro-paywall-plan', sheet)
    // The pill may lie over the end of a card here (#390): `pro-parts` says whether that scrolls clear of it.
    const priced = pill ? all('.pro-paywall-plan-price', sheet) : cards
    if (cards.some((card) => card.getBoundingClientRect().top < clearArea().bottom)) readings.push({ check: `pro-plans:${how}`, problems: [wrongPrices, ...priceProblems(sheet), ...priced.map((el) => unreachable(el, 'a plan')), ...always, ...(pill ? pillProblems(pill, priced.map((el) => [el, 'a price'])) : [])], facts })
  }
  return readings
}
/** How far choosing a plan moved the cards under the finger. */
function watchPlans(): void {
  window.addEventListener('click', (event) => {
    const card = (event.target as Element).closest('.pro-paywall-plan')
    if (!card) return
    plansBefore = card.parentElement!.getBoundingClientRect().top
    window.setTimeout(() => {
      const plans = one('.pro-paywall-plans')
      if (plans) plansMoved = { plan: one('.pro-paywall-plan-name', card as HTMLElement)?.firstChild?.textContent?.trim().toLowerCase() ?? '', by: plans.getBoundingClientRect().top - plansBefore }
    }, 500)
  }, { capture: true })
}

// -------------------------------------------------------- #348, #640

let pendingIds: string[] = []

/**
 * When a reminder set now should come, worked out here and not by the app's own
 * code: the next 10:00, but never within 5 hours, so an evening's wine saved
 * after midnight is asked about that morning, and a morning's the day after.
 */
function nextTen(now: Date): Date {
  const days = [0, 1].map((day) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, 10))
  return days.find((day) => day.getTime() - now.getTime() > 5 * 3_600_000) ?? days[1]
}

/** The "How was it?" reminders iOS lists as pending, with the time the app sent for each, against the wishlist. */
async function reminders(): Promise<Reading[]> {
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const { notifications } = await LocalNotifications.getPending()
  const ids = notifications.map((n) => String((n.extra as { wineId?: string } | undefined)?.wineId)).sort()
  const [had, now] = [pendingIds, new Date()]
  if (ids.join() === had.join()) return []
  pendingIds = ids
  const wishlist = new Map(loadWines().filter((wine) => wine.status === 'wishlist').map((wine) => [wine.id, wine.name]))
  const next = nextTen(now)
  const problems = notifications.flatMap((n) => {
    const at = new Date(n.schedule?.at ?? 0)
    return [
      n.title !== 'How was it?' && `titled "${n.title}"`,
      at.getTime() !== next.getTime() && `set for ${at.toString()}, not the next 10:00`,
    ]
  })
  problems.push(...ids.map((id) => !wishlist.has(id) && 'one is for a wine that is not on Want to try'))
  return [{
    check: `reminders-${ids.length > had.length ? 'set' : 'cancelled'}:${ids.length}`,
    problems,
    facts: `next=${next.toString().slice(0, 21).replace(/ /g, '_')} wines=${ids.map((id) => wishlist.get(id)).join('|') || 'none'}`,
  }]
}

/** The icon iOS says the app has, at each launch since the app was installed. */
async function icon(): Promise<Reading[]> {
  const launch = Number(localStorage.getItem('decanti.screenshot-launch') ?? 0) + 1
  localStorage.setItem('decanti.screenshot-launch', String(launch))
  const { AppIcon } = await import('@capacitor-community/app-icon')
  const { value } = await AppIcon.getName()
  const found = !value ? 'white' : value === IOS_ALTERNATE_RED ? 'red' : value
  return [{ check: `icon:${launch}:${found}`, problems: [found !== loadStoredAppIcon() && `${loadStoredAppIcon()} was picked`] }]
}

// --------------------------------------------------------------------

const logged = new Map<string, string>()
function log(tag: 'LAYOUT' | 'NATIVE' | 'DATA', { check, problems, facts }: Reading): void {
  const wrong = problems.filter(Boolean)
  const where = tag === 'LAYOUT' ? ` root=${rootPx()} bar=${clearArea().bottom.toFixed(0)}` : ''
  const line = `DECANTI_${tag} ${wrong.length ? 'FAIL' : 'PASS'} check=${check}${where}${facts ? ` ${facts}` : ''}${wrong.length ? `: ${wrong.join('; ')}` : ''}`
  if (logged.get(check) === line) return
  logged.set(check, line)
  void logEvidence(line).then(() => { if (!wrong.length) tellServer(check) })
}

/**
 * A flow sees the cellar through the launch screen, seconds before anything is measured here. So before it changes
 * what the server does, it can have the server wait for a PASS (`after-seen`, scripts/harness/standIn.mjs).
 */
function tellServer(check: string): void {
  const server = testServer()
  if (server) fetch(`${server.url}/stand-in/seen?check=${encodeURIComponent(check)}`).catch(() => {})
}

/** Still sliding or fading: what is measured now isn't where it ends up. */
const moving = () =>
  document.getAnimations().some((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime as number))

// ---------------------------------------------------------------- #940

let importSheets = 0
/** Counts each time the import comes up, so a file that opens it a second time changes the next check's number. */
function countImportSheets(): void {
  let up = false
  const look = () => {
    const now = one('.import-sheet') !== null
    if (now && !up) importSheets += 1
    up = now
  }
  look()
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true })
}

/** The import that first showed each type, counted from the launch. */
const openedAt = new Map<string, number>()

/** A file another app shared, in the preview. Its two wines name its type (scripts/fixtures/share/). */
function sharedImport(): Reading[] {
  const sheet = one('.import-sheet')
  if (!sheet) return []
  const names = all('.import-top-name', sheet).map((name) => name.textContent?.trim() ?? '')
  const type = /^Shared (Csv|Tsv|Xlsx|Zip) /.exec(names[0] ?? '')?.[1]
  if (!type) return []
  const listed = [...names].sort().join()
  if (!openedAt.has(type)) openedAt.set(type, importSheets)
  return [{
    check: `shared-${type.toLowerCase()}:sheet-${importSheets}`,
    problems: [
      openedAt.get(type) !== importSheets && 'the import opened for this file a second time',
      listed !== `Shared ${type} One,Shared ${type} Two` && `the preview lists "${listed}"`,
      unreachable(one('.rank-reveal-footer .btn.primary', sheet), 'the add button'),
    ],
  }]
}

// ---------------------------------------------------------------- #1016, #939

/** A notice at this selector is up. These go by themselves after a few seconds, so what lies under one is measured then. */
const passing = (notices: string) => one(notices) !== null

/** The Add tab as it opens: all of it, without scrolling. */
function addTab(): Reading[] {
  const frame = one('.finder:not(.is-compact)')
  if (!frame || one('.modal-backdrop') || one('[role="dialog"]')) return []
  // Results or a failed scan under the frame make a longer tab, which is meant to scroll: it isn't as it opens.
  if (one('.menu-results') || one('.scan-failed-card')) return []
  // Not the offline pill or an offer that waits: those stay, so the buttons have to be clear of them.
  if (passing('.toast:not(.floating-offer .toast), .badge-toast, .xp-toast')) return []
  // Menu and Shelf have no "Type it in". With neither pressed, it is looked for.
  const typed = !['Menu', 'Shelf'].includes(one('.finder-modes [aria-pressed="true"]', frame)?.textContent?.trim() ?? '')
  const page = document.scrollingElement
  return [{
    check: 'add-tab-fits',
    problems: [
      unreachable(one('.finder-shutter', frame), 'the camera button'),
      typed && unreachable(all('.finder-side', frame).find((b) => b.textContent?.includes('Type it in')) ?? null, '"Type it in"'),
      (scrollerOf(frame) || (page && page.scrollHeight > innerHeight + 1)) && 'the Add tab scrolls',
    ],
  }]
}

/** Why the control can't be seen and touched above the keyboard, or null. */
function notAboveKeyboard(el: HTMLElement, name: string): string | false {
  const box = el.getBoundingClientRect()
  if (box.top < clearArea().top - 0.5) return `${name} is ${(clearArea().top - box.top).toFixed(1)}px under the status bar`
  const under = underKeyboard(el, name)
  if (under) return under
  const hit = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2)
  return !(hit && el.contains(hit)) && `${name} is covered at its middle`
}

/** A field of the wine form being typed in: it shows above the keyboard. The app puts the save button away meanwhile. */
function formKeyboard(): Reading[] {
  const field = document.activeElement
  if (!keyboardHeight || !(field instanceof HTMLElement) || !field.matches('input, textarea')) return []
  const form = field.closest<HTMLElement>('.wine-form-modal')
  const which = field.id === 'wine-name' ? 'name' : field.matches('textarea') ? 'note' : field.closest('.place-picker') ? 'place' : null
  if (!form || !which) return []
  return [{
    check: `form-keyboard:${which}`,
    problems: [notAboveKeyboard(field, 'the field')],
    facts: placeOf(field, which),
  }]
}

/** "Rate it" on a wine with no score: the form comes up with the whole rating in view. */
function rateIt(): Reading[] {
  const form = one('.wine-form-modal')
  const save = form && one('.wine-form-submit', form)
  const rating = form && one('.form-ratings-quick', form)
  const body = form && one('.wine-form-body', form)
  // The new wine's form has a rating too.
  if (!rating || !body || !save || save.textContent?.trim() !== 'Save changes' || keyboardHeight) return []
  const [part, room] = [rating.getBoundingClientRect(), body.getBoundingClientRect()]
  return [{
    check: 'rate-it',
    problems: [
      part.top < room.top - 0.5 && `the rating starts ${(room.top - part.top).toFixed(1)}px above the form`,
      part.bottom > room.bottom + 0.5 && `the rating ends ${(part.bottom - room.bottom).toFixed(1)}px below the form`,
      unreachable(rating, 'the rating'),
    ],
  }]
}

const read = () => [...ranking(), ...emptyCellar(), ...menu(), ...sheets(), ...friendReply(), ...photoSaid(), ...badgeToast(), ...proSheet(), ...sharedImport(), ...addTab(), ...formKeyboard(), ...rateIt()]

/** Both ways of reading the screen, as one. */
function readTwice(): Reading[] {
  const touch = read()
  document.head.append(seeThrough)
  seeing = true
  const seen = read()
  seeing = false
  seeThrough.remove()
  return touch.map((reading) => ({ ...reading, problems: [...new Set([reading, ...seen.filter((other) => other.check === reading.check)].flatMap((r) => r.problems.filter(Boolean)))] }))
}

let watching = false
export function watchEvidence(): void {
  if (watching) return
  watching = true
  if (isFirstRun()) watchFirstRun()
  countImportSheets()
  window.addEventListener('touchstart', (event) => {
    // Whatever moves from here on is this finger's doing.
    lifted = null
    const list = one('.ranking-onboarding-body')
    finger = list && { y: event.touches[0].clientY, top: list.scrollTop }
    const el = event.target as Element
    if (!el.closest('.share-sheet-panel')) return
    touched = el.closest('.share-sheet-grab') ? 'grabber' : el.closest('.share-sheet-title') ? 'title' : el.closest('.share-sheet-body') ? 'middle' : null
  }, { capture: true, passive: true })
  window.addEventListener('touchmove', () => void (drags += 1), { capture: true, passive: true })
  window.addEventListener('touchend', (event) => {
    // From the finger's own path, as the list's position can lag behind it.
    lifted = finger && { top: finger.top + Math.max(0, finger.y - event.changedTouches[0].clientY), firstScroll: 0, lastScroll: 0 }
  }, { capture: true, passive: true })
  let scrolled = 0
  window.addEventListener('scroll', (event) => {
    const box = event.target as HTMLElement
    if (putBack.get(box) === box.scrollTop) return
    putBack.delete(box)
    scrolled = performance.now()
    // Timed only once the list is past where the finger left it.
    if (!lifted || !box.matches?.('.ranking-onboarding-body') || box.scrollTop <= lifted.top + 1) return
    lifted.firstScroll ||= scrolled
    lifted.lastScroll = scrolled
  }, { capture: true, passive: true })

  let size = rootPx()
  let last = ''
  const look = () => {
    if (rootPx() !== size) {
      size = rootPx()
      void logTextSize()
    }
    const readings = !barIsThere() || moving() || performance.now() - scrolled < 200 ? [] : read()
    // Two looks in a row have to agree, positions included.
    const now = JSON.stringify([readings, all('[role="dialog"], .menu-result').map((el) => el.getBoundingClientRect().top)])
    if (now === last && readings.length > 0) readTwice().forEach((reading) => {
      log('LAYOUT', reading)
      if (reading.check.startsWith('pro-parts')) partsSaid.add(reading.check)
    })
    last = now
    window.setTimeout(look, 250)
  }
  look()

  if (nativePlatform() !== 'ios') return
  void watchKeyboard()
  void icon().then((readings) => readings.forEach((reading) => log('NATIVE', reading)))
  const ask = () => void reminders()
    .then((readings) => readings.forEach((reading) => log('NATIVE', reading)))
    .catch((err: unknown) => console.warn('screenshot evidence: could not read the reminders', err))
    .finally(() => window.setTimeout(ask, 1500))
  ask()
}
