import { STORAGE_PREFIX } from '../brand'
import { applyOutbox, loadCellarCache, loadOutbox } from './cellarSync'
import { saveGuestCarryOver } from './guestCarryOver'
import { loadHeldBackWines } from './heldBackWines'

/**
 * The server ended a session that was open here, so the person is on the
 * welcome screen without having asked (#452). Kept until the next sign-in.
 */
export interface EndedAccount {
  guest: boolean
  /** A guest's wines are waiting to be brought over. */
  wines: boolean
  /** Changes that never reached the account are still on the phone. */
  queued: boolean
}

const KEY = `${STORAGE_PREFIX}.session-ended.v1`

/** Sets aside everything a guest saved, with their unsent changes, for the next account to be offered. */
export function keepGuestWines(userId: string): boolean {
  const wines = applyOutbox(loadCellarCache(userId) ?? [], loadOutbox(userId))
  if (wines.length === 0 && !loadHeldBackWines(userId)) return false
  saveGuestCarryOver(userId, wines)
  return true
}

export function noteEndedAccount(account: { id: string; guest: boolean }): EndedAccount {
  const ended = {
    guest: account.guest,
    wines: account.guest && keepGuestWines(account.id),
    queued: loadOutbox(account.id).length > 0,
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(ended))
  } catch {
    // Storage blocked: said once, not after a relaunch.
  }
  return ended
}

export function loadEndedAccount(): EndedAccount | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as EndedAccount) : null
  } catch {
    return null
  }
}

export function forgetEndedAccount(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Ignore storage failures.
  }
}

export function endedAccountText({ guest, wines, queued }: EndedAccount): string {
  if (guest) {
    return wines
      ? "We couldn't reopen your guest account. Your wines are still on this phone. Sign in or try Decanti and we'll offer to bring them over."
      : "We couldn't reopen your guest account. Sign in or try Decanti."
  }
  return queued
    ? 'Your sign-in ran out. Sign in again. Changes you made offline are saved on this phone and are sent when you sign back in to this account.'
    : 'Your sign-in ran out. Sign in again.'
}

/** What happens to changes that haven't been sent when the person signs out. */
export const unsentChangesText = (count: number): string =>
  count === 1
    ? "1 change hasn't reached your account. It stays on this phone until you sign in to it again."
    : `${count} changes haven't reached your account. They stay on this phone until you sign in to it again.`

/** What signing out asks first when changes haven't been sent. */
export function unsentChangesQuestion(count: number) {
  return {
    title: 'Sign out?',
    message: unsentChangesText(count),
    confirmLabel: 'Sign out',
    focusCancel: true,
  }
}
