import { howWasItFireAt } from '../lib/howWasIt'
import { IOS_ALTERNATE_RED } from '../lib/nativeAppIcon'
import { loadStoredAppIcon } from '../lib/appIcon'
import { nativePlatform } from '../lib/platform'
import { logEvidence, logTextSize } from '../lib/screenshotEvidence'
import { SAVED_LABEL } from '../lib/tightCards'
import { loadWines } from '../storage'

/**
 * Screenshot builds only, like sampleScreens.ts. Watches the screens the
 * waiting native checks ask about and logs what it measures, because a tap
 * flow calls text visible even when a scrolling box or the tab bar hides it:
 *
 *   DECANTI_LAYOUT PASS|FAIL check=<name> root=<px> bar=<top of the tab bar> ...
 *   DECANTI_NATIVE PASS|FAIL check=<name> ...
 *
 * A check is logged once its screen holds still, and again only if the answer
 * changes. scripts/sim-screenshots.sh fails on any FAIL, and on a PASS it was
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

/** Why the control can't be seen and tapped from its top edge to its bottom one, or null. */
function unreachable(el: HTMLElement | null, name: string): string | null {
  if (!el) return `no ${name}`
  const box = el.getBoundingClientRect()
  const area = clearArea()
  if (innerHeight - area.bottom < 44) return 'the tab bar left no inset, so nothing can be measured against it'
  if (box.bottom > area.bottom + 0.5) return `${name} is ${(box.bottom - area.bottom).toFixed(1)}px under the tab bar`
  if (box.top < area.top - 0.5) return `${name} is ${(area.top - box.top).toFixed(1)}px under the status bar`
  if (box.left < -0.5 || box.right > innerWidth + 0.5) return `${name} runs off the side`
  // A grabber's tap area may reach over the top of the title under it.
  const top = el.matches('h2') ? [] : [box.top + 3]
  for (const y of [...top, (box.top + box.bottom) / 2, box.bottom - 3]) {
    const hit = document.elementFromPoint((box.left + box.right) / 2, y)
    if (hit && el.contains(hit)) continue
    // A small control next to it may reach over its edge with an invisible, larger tap area.
    const other = hit?.getBoundingClientRect()
    if (other && (y < other.top || y > other.bottom)) continue
    return `${name} is covered or cut off at y=${y.toFixed(0)}`
  }
  return null
}

/** The same, once the box it scrolls in is at its end. Scrolls and puts it back before anything is drawn. */
function unreachableAtEnd(el: HTMLElement | undefined, name: string): string | null {
  const box = scrollerOf(el ?? null)
  if (!el || !box) return unreachable(el ?? null, name)
  const was = box.scrollTop
  box.scrollTop = box.scrollHeight
  const said = unreachable(el, name)
  box.scrollTop = was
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

let lifted: { top: number; atEnd: boolean; at: number; lastScroll: number } | null = null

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
    // The list went on by itself after the finger left it, and that took it to the end.
    if (lifted && !lifted.atEnd && glide >= 20 && lifted.lastScroll - lifted.at >= 100) {
      readings.push({ check: 'ranking-momentum', problems, facts: `glide=${glide.toFixed(0)}px for=${(lifted.lastScroll - lifted.at).toFixed(0)}ms` })
    }
    return readings
  }
  const faded = !fade ? 'no fade with more choices below' : Math.abs(fade.bottom - box.bottom) > 1.5 ? `the fade is ${(fade.bottom - box.bottom).toFixed(1)}px off the bottom edge` : fade.height < 16 ? 'the fade has no height' : null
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
  // tightCards.ts lets the longest label reach 1.25px past the inside of the border.
  const slack = label === SAVED_LABEL ? 1.3 : 0.5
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

/** Each card as it last was with "Save to try", to compare once it says "Saved to try". */
const beforeSave = new Map<string, { size: string; boxes: number[][] }>()

function boxesOf(card: HTMLElement): number[][] {
  const from = card.getBoundingClientRect()
  return [card, ...all('*', card).filter((el) => !el.closest('svg') && !el.parentElement?.closest('.menu-save-btn'))].map((el) => {
    const r = el.getBoundingClientRect()
    return [r.left - from.left, r.top - from.top, r.width, r.height]
  })
}

function menu(): Reading[] {
  const list = one('.menu-results')
  if (!list || one('.wine-form-modal')) return []
  const cards = all('.menu-result', list)
  const problems: string[] = []
  const facts: string[] = []
  const saved: Reading[] = []
  if (list.scrollWidth > list.clientWidth || document.documentElement.scrollWidth > innerWidth) problems.push('it scrolls sideways')
  for (const card of cards) {
    const price = priceOf(card)
    const bad = (text: string) => problems.push(`${price}: ${text}`)
    const box = card.getBoundingClientRect()
    const line = one('.menu-line', card)!.getBoundingClientRect()
    const [score, cost, value] = ['.menu-score', '.menu-price', '.menu-price-value'].map((s) => one(s, card)?.getBoundingClientRect())
    if (score && cost && value) {
      const shared = Math.min(score.bottom, cost.bottom) - Math.max(score.top, cost.top)
      if (shared < Math.min(score.height, cost.height) / 2 || score.right > cost.left) bad('the score and price are not side by side')
      if (Math.max(score.top, cost.top) > line.top + 4) bad('the score and price are not on the top row')
      const text = one('.menu-price-value', card)!
      if (value.left < box.left || value.right > box.right || text.scrollWidth > text.clientWidth + 1) bad('the price is cut off')
    }
    const buttons = all('.menu-save-btn', card)
    for (const button of buttons) labelProblems(button).forEach(bad)
    const [a, b] = buttons.map((button) => button.getBoundingClientRect())
    if (!a || !b) bad('a button is missing')
    else {
      const gap = Math.max(b.left - a.right, b.top - a.bottom)
      if (gap < 4) bad(`the buttons are ${gap.toFixed(1)}px apart`)
      if ([a, b].some((r) => r.left < box.left || r.right > box.right)) bad('a button leaves the card')
    }
    const beside = a && b && Math.abs(a.top - b.top) < 1
    facts.push(`${price}=${card.classList.contains('is-tight') ? 'stacked' : 'one-row'}/${beside ? 'beside' : 'under'}`)

    const name = one('.menu-line', card)!.textContent ?? ''
    const size = `${rootPx()} ${box.width}`
    if (buttons[1]?.textContent !== SAVED_LABEL) beforeSave.set(name, { size, boxes: boxesOf(card) })
    else {
      const before = beforeSave.get(name)
      if (before?.size !== size) continue
      const after = boxesOf(card)
      const moved = after.length !== before.boxes.length ? Infinity : Math.max(...after.flatMap((r, i) => r.map((n, j) => Math.abs(n - before.boxes[i][j]))))
      saved.push({ check: `menu-saved:${price}`, problems: [...labelProblems(buttons[1]), moved > 0.5 && `the card moved ${moved.toFixed(1)}px on Save`] })
    }
  }
  const readings: Reading[] = [{ check: 'menu-cards', problems, facts: facts.join(' ') }, ...saved]
  // Which prices stack is only settled for a 375 wide phone at the default text size.
  if (rootPx() === 16 && innerWidth === 375) {
    const want: Record<string, string> = { '$18/$72': 'stacked/beside', $48: 'one-row/beside', $64: 'one-row/beside', $185: 'stacked/beside' }
    readings.push({ check: 'menu-prices', problems: Object.entries(want).map(([price, how]) => !facts.includes(`${price}=${how}`) && `${price} is not ${how}`), facts: facts.join(' ') })
  }
  const box = scrollerOf(list)
  if (box && atEnd(box)) {
    readings.push({ check: 'menu-last', problems: all('.menu-save-btn', cards[cards.length - 1]).map((button) => unreachable(button, `the last "${button.textContent}"`)) })
  }
  return readings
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

  const reveal = one('.rank-reveal-panel')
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
  if (wine && !share && !shop && !one('.confirm-sheet')) {
    readings.push({ check: 'wine-details', problems: [unreachable(one('.wine-detail-name', wine), 'the name'), unreachable(one('.sheet-close', wine), 'Close'), ...all('.wine-detail-footer button', wine).map((b) => unreachable(b, `"${b.getAttribute('aria-label') ?? b.textContent}"`))] })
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

// -------------------------------------------------------- #348, #640

let pendingIds: string[] = []

/** The "How was it?" reminders iOS itself holds, against the wishlist. */
async function reminders(): Promise<Reading[]> {
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const { notifications } = await LocalNotifications.getPending()
  const ids = notifications.map((n) => String((n.extra as { wineId?: string } | undefined)?.wineId)).sort()
  const [had, now] = [pendingIds, new Date()]
  if (ids.join() === had.join()) return []
  pendingIds = ids
  const wishlist = new Map(loadWines().filter((wine) => wine.status === 'wishlist').map((wine) => [wine.id, wine.name]))
  const next = howWasItFireAt(now)
  const problems = notifications.flatMap((n) => {
    const at = new Date(n.schedule?.at ?? 0)
    return [
      n.title !== 'How was it?' && `titled "${n.title}"`,
      (at.getTime() !== next.getTime() || at.getHours() !== 10 || at.getMinutes() !== 0 || at <= now) && `set for ${at.toString()}, not the next 10:00`,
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
function log(tag: 'LAYOUT' | 'NATIVE', { check, problems, facts }: Reading): void {
  const wrong = problems.filter(Boolean)
  const where = tag === 'LAYOUT' ? ` root=${rootPx()} bar=${clearArea().bottom.toFixed(0)}` : ''
  const line = `DECANTI_${tag} ${wrong.length ? 'FAIL' : 'PASS'} check=${check}${where}${facts ? ` ${facts}` : ''}${wrong.length ? `: ${wrong.join('; ')}` : ''}`
  if (logged.get(check) === line) return
  logged.set(check, line)
  void logEvidence(line)
}

/** Still sliding or fading: what is measured now isn't where it ends up. */
const moving = () =>
  document.getAnimations().some((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime as number))

let watching = false
export function watchEvidence(): void {
  if (watching) return
  watching = true
  window.addEventListener('touchstart', (event) => {
    const el = event.target as Element
    if (!el.closest('.share-sheet-panel')) return
    touched = el.closest('.share-sheet-grab') ? 'grabber' : el.closest('.share-sheet-title') ? 'title' : el.closest('.share-sheet-body') ? 'middle' : null
  }, { capture: true, passive: true })
  window.addEventListener('touchend', () => {
    const body = one('.ranking-onboarding-body')
    lifted = body && { top: body.scrollTop, atEnd: atEnd(body), at: performance.now(), lastScroll: 0 }
  }, { capture: true, passive: true })
  window.addEventListener('scroll', () => {
    if (lifted) lifted.lastScroll = performance.now()
  }, { capture: true, passive: true })

  let size = rootPx()
  let last = ''
  const look = () => {
    if (rootPx() !== size) {
      size = rootPx()
      void logTextSize()
    }
    const readings = moving() ? [] : [...ranking(), ...menu(), ...sheets()]
    // Two looks in a row have to agree, positions included.
    const now = JSON.stringify([readings, all('[role="dialog"], .menu-result').map((el) => el.getBoundingClientRect().top)])
    if (now === last) readings.forEach((reading) => log('LAYOUT', reading))
    last = now
    window.setTimeout(look, 250)
  }
  look()

  if (nativePlatform() !== 'ios') return
  void icon().then((readings) => readings.forEach((reading) => log('NATIVE', reading)))
  const ask = () => void reminders()
    .then((readings) => readings.forEach((reading) => log('NATIVE', reading)))
    .catch((err: unknown) => console.warn('screenshot evidence: could not read the reminders', err))
    .finally(() => window.setTimeout(ask, 1500))
  ask()
}
