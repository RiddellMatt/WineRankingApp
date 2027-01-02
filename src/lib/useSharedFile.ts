import { useEffect, useState, useSyncExternalStore } from 'react'
import { dismissToast, LONG_TOAST_MS, showToast } from './feedback'
import { isTextField } from './keyboardInset'
import { onSharedFile, SHARED_FILE_WORDS, waitingSharedFile, type AppMoment, type SharedFile } from './sharedFile'

/** The file another app shared, until something shows it (#940). */
export const useSharedFile = () => useSyncExternalStore(onSharedFile, waitingSharedFile)

/**
 * Anything a shared file must not open over: sheets, dialogs, the guide, a scan being
 * read, and a form on a page with something not saved yet (`data-unsaved`).
 */
const OPEN = [
  '[role="dialog"]:not(.import-sheet)',
  '[role="alertdialog"]',
  '.modal-backdrop',
  '.scan-pour-overlay',
  '[data-unsaved]',
].join(', ')
/** One sheet often makes way for the next, such as the form for the rank reveal: wait this long for it. */
const QUIET_MS = 500

/** Right now. `useScreenClear` says it a moment later. */
export const somethingOpen = () => document.querySelector(OPEN) !== null || isTextField(document.activeElement)

/** What is on screen besides the import, looked at only while a file waits. */
export function useScreenClear(watching: boolean): AppMoment['screen'] {
  const [screen, setScreen] = useState<AppMoment['screen']>('settling')
  useEffect(() => {
    if (!watching) return
    let timer = 0
    const look = () => {
      if (somethingOpen()) {
        window.clearTimeout(timer)
        timer = 0
        setScreen('covered')
      } else if (!timer) {
        setScreen('settling')
        timer = window.setTimeout(() => setScreen('clear'), QUIET_MS)
      }
    }
    look()
    const observer = new MutationObserver(look)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-unsaved', 'role'] })
    // While a field loses the focus nothing has it, even if the next one is about to.
    const later = () => window.setTimeout(look, 0)
    document.addEventListener('focusin', look)
    document.addEventListener('focusout', later)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      document.removeEventListener('focusin', look)
      document.removeEventListener('focusout', later)
      setScreen('settling')
    }
  }, [watching])
  return screen
}

let said: { file: number; toast: number } | null = null

/** Tells the person the file waits, once for each file. */
export function saySharedFileWaits(shared: SharedFile): void {
  if (said?.file === shared.id) return
  // The welcome screen, or a sign-in form with "Try it first" under it.
  const toast = document.querySelector('.auth-guest')
    ? showToast(SHARED_FILE_WORDS.signedOut, 'info', LONG_TOAST_MS)
    : showToast(SHARED_FILE_WORDS.busy)
  said = { file: shared.id, toast }
}

/** It is open now, or gone: what was said about it isn't true any more. */
export function unsaySharedFileWaits(): void {
  if (said) dismissToast(said.toast)
}
