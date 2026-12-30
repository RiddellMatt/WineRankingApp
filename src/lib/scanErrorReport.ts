import { captureError } from './analytics'

const ERROR_NAMES = new Set(['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError'])

/** One line of a stack trace that points into a script: "at rank (https://…/index.js:1:20)", or "rank@capacitor://…/index.js:1:20" on an iPhone. */
const FRAME =
  /^\s*(?:at (?:async )?(?:[\w$.<>[\] ]+ \()?|[\w$.<> ]*@)?(?:https?|capacitor|file):\/\/[^\s()]+\.[cm]?[jt]sx?(?:\?[\w=&.-]*)?:\d+:\d+\)?$/

/**
 * An error that is safe to send: its kind and where it was thrown, under a
 * message of ours. The original message can quote what was being read (a menu's
 * words), and so can the head of the stack, the cause and any extra field, so
 * none of them is copied (#936).
 */
export function withoutInput(error: unknown, message: string): Error {
  const safe = new Error(message)
  let frames: string[] = []
  if (error instanceof Error) {
    if (ERROR_NAMES.has(error.name)) safe.name = error.name
    const stack = String(error.stack ?? '')
    const head = `${error.name}: ${error.message}`
    frames = (stack.startsWith(head) ? stack.slice(head.length) : stack).split('\n').filter((line) => FRAME.test(line))
  }
  safe.stack = [`${safe.name}: ${message}`, ...frames].join('\n')
  return safe
}

/** Tells error tracking that the app failed on a scan's answer. `counts` is numbers only: no words from the menu. Never throws. */
export function reportScanError(error: unknown, message: string, counts: Record<string, number> = {}): void {
  try {
    captureError(withoutInput(error, message), { source: 'scan_results', ...counts })
  } catch (err) {
    console.warn('Could not report a scan error', err)
  }
}
