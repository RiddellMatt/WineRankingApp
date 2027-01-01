/**
 * A stand-in for `posthog-js`, only in a harness build asked for with
 * `openApp({ events: true })`. Nothing is sent: `window.harnessEvents` lists
 * each event the app captured since the page loaded, as `{ name, props }`.
 */
const events: { name: string; props: Record<string, unknown> }[] = []
;(globalThis as { harnessEvents?: typeof events }).harnessEvents = events

const ignore = () => {}

export default {
  capture: (name: string, props: Record<string, unknown> = {}) => void events.push({ name, props }),
  init: ignore,
  register: ignore,
  identify: ignore,
  setPersonProperties: ignore,
  reset: ignore,
  captureException: ignore,
  opt_in_capturing: ignore,
  opt_out_capturing: ignore,
}
