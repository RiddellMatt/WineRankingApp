import { useLayoutEffect, useRef } from 'react'
import { askConfirm } from './feedback'

/**
 * What a tab tap does while a sheet is open (DESIGN.md, Navigation; #657). On
 * iOS the tab bar is native and stays tappable over every sheet, so each sheet
 * registers here with `useTabTap`. `scripts/tab-tap-sheets.test.ts` fails for a
 * sheet that doesn't.
 */
export interface TabTapRule {
  /** Closes it at once, as when switching tabs. Never records an answer such as "Not now". */
  close: () => void
  /** Closes it with its exit motion, for a tap on the tab already showing. */
  slideClose?: () => void
  /** Paying, restoring, saving, sending: the tap does nothing. */
  busy?: () => boolean
  /** Something typed that closing would throw away: asks first. */
  unsaved?: () => boolean
  /** The question's title, when it isn't about changes in general. */
  discardTitle?: string
  /** What the question says under it, when that isn't about something entered. */
  discardMessage?: () => string
  /** Another sheet was opened from this one and goes back to it: the tap closes only what is on top. */
  covered?: () => boolean
  /** A question waiting for an answer: the tap counts as its Cancel, which `close` gives. */
  question?: boolean
}

export const DISCARD_CHANGES = 'Discard your changes?'
export const ENTERED_NOT_SAVED = "What you've entered won't be saved."

/** The latest question about discarding, to take back if its sheet goes first. */
let question: AbortController | null = null

/** Asked before anything the person does closes a form with something entered (#696). */
export function askDiscard(title = DISCARD_CHANGES, message = ENTERED_NOT_SAVED): Promise<boolean> {
  question = new AbortController()
  return askConfirm({
    signal: question.signal,
    title,
    message,
    confirmLabel: 'Discard',
    cancelLabel: 'Keep editing',
    destructive: true,
  })
}

type Entry = { readonly current: TabTapRule | null }
/** Open sheets, the oldest first. */
const open = new Set<Entry>()

function openRules(): TabTapRule[] {
  return [...open].flatMap(({ current }) => (current ? [current] : []))
}

/** Adds an open sheet; the function it returns takes it off again. */
export function registerSheet(entry: Entry): () => void {
  open.add(entry)
  return () => {
    open.delete(entry)
    // The app closed a form by itself, such as after a late sign-in: its question goes too.
    if (entry.current?.unsaved) question?.abort()
  }
}

/** Registers this sheet for tab taps while it is on screen. Pass null while there is none. */
export function useTabTap(rule: TabTapRule | null): void {
  const latest = useRef(rule)
  latest.current = rule
  const shown = rule !== null
  useLayoutEffect(() => (shown ? registerSheet(latest) : undefined), [shown])
}

/** Holds a sheet's place while its code loads, so a tab tap closes it then too. */
export function SheetLoading({ onTabTap }: { onTabTap: () => void }) {
  useTabTap({ close: onTabTap })
  return null
}

/**
 * For a field that keeps what is typed to itself until it is chosen or left:
 * tells the form there is text it can't see yet. A native tab tap doesn't take
 * the focus away, so the field may never be left.
 */
export function useTypedDraft(typed: boolean, onDraft?: (typed: boolean) => void): void {
  const report = useRef(onDraft)
  report.current = onDraft
  useLayoutEffect(() => {
    if (!typed) return
    report.current?.(true)
    return () => report.current?.(false)
  }, [typed])
}

interface TabTap {
  /** Whether the tapped tab is the one showing. Asked again after the question. */
  isCurrent: () => boolean
  /** The plain tab tap: switch, go back or scroll to the top. */
  go: () => void
  /** Nothing switches: the native bar has already highlighted the tapped tab, so put it back. */
  stay: () => void
}

const anyBusy = () => openRules().some((rule) => rule.busy?.())

/** A tab tap: closes the open sheets, asks first if text would be lost, and does nothing during a purchase. */
export function handleTabTap({ isCurrent, go, stay }: TabTap): void {
  const rules = openRules()
  if (rules.length === 0) {
    go()
    return
  }
  if (anyBusy()) {
    stay()
    return
  }
  const question = rules.find((rule) => rule.question)
  if (question) {
    question.close()
    stay()
    return
  }

  const leave = () => {
    const rules = openRules()
    const base = rules.map((rule) => rule.covered?.() ?? false).lastIndexOf(true)
    if (base >= 0) {
      for (const rule of rules.slice(base + 1).reverse()) (rule.slideClose ?? rule.close)()
      stay()
      return
    }
    const current = isCurrent()
    // The top one first. A tap that closes something does not also scroll or go back.
    for (const rule of openRules().reverse()) (current && rule.slideClose ? rule.slideClose : rule.close)()
    if (current) stay()
    else go()
  }

  const typed = rules.filter((rule) => rule.unsaved?.())
  if (typed.length === 0) {
    leave()
    return
  }
  stay()
  const only = typed.length === 1 ? typed[0] : undefined
  void askDiscard(only?.discardTitle, only?.discardMessage?.()).then((discard) => {
    if (discard && !anyBusy()) leave()
  })
}
