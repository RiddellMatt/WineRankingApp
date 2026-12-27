import { useCallback, useState } from 'react'

/**
 * Below this width in rem, a menu result card has no room for the score, the
 * text and the price in one row. A 375px phone at the default text size is
 * about 21.7rem wide, so it keeps the one-row card.
 */
export const TIGHT_CARD_REM = 21.5

/** The longest label either card button can show. Cards make room for it up front, so a tap never moves anything. */
export const SAVED_LABEL = 'Saved to try'

/** The card is narrow for the text size: a large Dynamic Type size, or a very small phone. */
export function isTightCard(widthPx: number, rootPx: number): boolean {
  return widthPx > 0 && rootPx > 0 && widthPx / rootPx < TIGHT_CARD_REM
}

/**
 * How far "Saved to try" may pass the inside of each button edge before a card
 * changes layout: the 1px border and a quarter pixel more. A label that far
 * over looks like one that just fits, and $, £ and € prices up to two digits
 * then all keep the one-row card on a 375 wide phone, instead of differing by
 * their digits. Only the longest label, after a tap, gets this close.
 */
const LABEL_SPILL_PX = 1.25

/** Words get no such room: only what measuring can be off by. */
const ROUNDING_PX = 1

/** Widths in px. None of them depends on how the card is arranged, so the answer can't flip back and forth. */
export interface CardRow {
  /** Inside the card's padding. */
  inner: number
  gap: number
  /** The match circle; 0 on results with no ranking. */
  score: number
  /** The price on one line; 0 without a price. */
  price: number
  /** Buttons on the card: none once the details are locked. */
  buttons: number
  buttonGap: number
  /** One button with its longest label, border included. */
  button: number
  /** The longest word in the wine's name or description. */
  word: number
}

/** A wide price (#405) leaves the one-row card's text column too narrow for its buttons, or for a word. */
export function isCrowdedCard(row: CardRow): boolean {
  const text = row.inner - (row.score > 0 ? row.score + row.gap : 0) - (row.price > 0 ? row.price + row.gap : 0)
  const buttons = row.buttons * row.button + Math.max(0, row.buttons - 1) * row.buttonGap
  // A button that is short by some width spills half of it at each edge.
  const short = buttons - text > row.buttons * 2 * LABEL_SPILL_PX
  return row.inner > 0 && (short || row.word - text > ROUNDING_PX)
}

const px = (value: string) => parseFloat(value) || 0
const widthOf = (el: Element | null) => el?.getBoundingClientRect().width ?? 0

let canvas: CanvasRenderingContext2D | null = null
function textWidth(style: CSSStyleDeclaration, text: string): number {
  canvas ??= document.createElement('canvas').getContext('2d')
  if (!canvas) return 0
  canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  return canvas.measureText(text).width
}

/** A name or description without the "Top pick" badge, which would join the first word and widen it. */
export function wineText(line: { childNodes: Iterable<Node> | ArrayLike<Node> }): string {
  return Array.from(line.childNodes)
    .filter((node) => !(node as Partial<Element>).classList?.contains('best-pick'))
    .map((node) => node.textContent ?? '')
    .join('')
}

function readCard(card: Element): CardRow {
  const style = getComputedStyle(card)
  const buttons = card.querySelectorAll('.menu-save-btn')
  let button = 0
  if (buttons.length > 0) {
    const save = getComputedStyle(buttons[buttons.length - 1])
    const icon = buttons[buttons.length - 1].querySelector('svg')
    button =
      textWidth(save, SAVED_LABEL) + px(save.columnGap) + (icon ? px(getComputedStyle(icon).width) : 0) +
      px(save.borderLeftWidth) + px(save.borderRightWidth)
  }
  let word = 0
  for (const text of card.querySelectorAll('.menu-line, .menu-desc')) {
    const font = getComputedStyle(text)
    // A line may break after a hyphen, so "Châteauneuf-du-Pape" counts as three.
    for (const part of wineText(text).match(/[^\s-]+-?/g) ?? []) word = Math.max(word, textWidth(font, part))
  }
  const actions = card.querySelector('.menu-result-actions')
  return {
    inner:
      widthOf(card) - px(style.paddingLeft) - px(style.paddingRight) - px(style.borderLeftWidth) - px(style.borderRightWidth),
    gap: px(style.columnGap),
    score: widthOf(card.querySelector('.menu-score')),
    price: widthOf(card.querySelector('.menu-price')),
    buttons: buttons.length,
    buttonGap: actions ? px(getComputedStyle(actions).columnGap) : 0,
    button,
    word,
  }
}

/** The layout each list was last drawn in. A list shown again starts in it: a page put back at its place must not change height (#695). */
const lastDrawn = new WeakMap<object, ReadonlySet<number>>()

/**
 * Which cards in a list are tight (by position), and the ref to put on the list.
 * A new `cards` value, such as the same wines in another order, measures again:
 * all of them when the text is large for the screen, else those with a wide price.
 * Measured here rather than with a container query: WebKit has made a query
 * container the containing block for fixed children, which would trap the
 * 21+ dialog that opens from a card, and iOS 15 has no container queries.
 */
export function useTightCards(cards: object | null): [(list: HTMLElement | null) => (() => void) | undefined, ReadonlySet<number>] {
  const [tight, setTight] = useState<ReadonlySet<number>>(() => (cards && lastDrawn.get(cards)) ?? new Set())
  const ref = useCallback((list: HTMLElement | null) => {
    if (!list) return
    let measured = ''
    const measure = () => {
      const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
      const width = list.getBoundingClientRect().width
      // Opening a card's taste sliders resizes the list on every frame: only
      // these three can change the answer (the buttons go when details lock).
      const key = `${width}|${rootPx}|${list.querySelectorAll('.menu-save-btn').length}`
      if (key === measured) return
      measured = key
      const all = isTightCard(width, rootPx)
      const next = new Set<number>()
      Array.from(list.children).forEach((card, i) => {
        if (all || isCrowdedCard(readCard(card))) next.add(i)
      })
      if (cards) lastDrawn.set(cards, next)
      setTight(next)
    }
    measure()
    // A new text size changes the list's height, so this also catches Dynamic Type.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(list)
    return () => observer?.disconnect()
  }, [cards])
  return [ref, tight]
}
