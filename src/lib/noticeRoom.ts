/**
 * Fits a connection message into the welcome screen without moving the button
 * that was tapped, so a second tap can't land on something else (#452). In the
 * email forms the message goes under that button, or above it when there isn't
 * room below. On the choices it goes above them all. Whatever the page gains
 * above the button is scrolled away in the same frame.
 */

/** Room "Use another account" needs, which can join the message later. */
const LEAVE_ROOM_PX = 48

export interface NoticeRoom {
  /** The scrolling welcome screen. */
  screen: HTMLElement
  /** The button that must not move. */
  button: HTMLElement
  /** The message, or null once it has gone. */
  notice: HTMLElement | null
  /** "Use another account", when it shows with the message. */
  leave: HTMLElement | null
  /** Whether that may still join the message. */
  mayGrow: boolean
  /** The button's top before the message changed. */
  wasAt: number
}

export function fitNotice({ screen, button, notice, leave, mayGrow, wasAt }: NoticeRoom): void {
  const form = button.closest<HTMLElement>('.auth-form')
  const choices = form ? null : button.closest<HTMLElement>('.auth-commit')
  const top = () => button.getBoundingClientRect().top
  const bottomOf = (element: HTMLElement) => element.getBoundingClientRect().bottom

  /** Puts the button back where it was, adding page to scroll if there isn't enough. */
  function hold() {
    screen.style.removeProperty('--notice-room')
    screen.scrollTop += top() - wasAt
    let room = 0
    // More than once: the first of it can go into slack above the buttons.
    for (let i = 0; notice && i < 4 && top() - wasAt > 0.5; i++) {
      room += Math.ceil(top() - wasAt)
      screen.style.setProperty('--notice-room', `${room}px`)
      screen.scrollTop += top() - wasAt
    }
  }

  form?.classList.remove('notice-above')
  choices?.classList.remove('leave-below')
  // Above the keyboard, or the offline banner, which the keyboard covers.
  const keyboard = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset')) || 0
  const shownTo = bottomOf(screen) - (keyboard > 0 ? keyboard + 8 : parseFloat(getComputedStyle(screen).scrollPaddingBottom) || 0)
  if (form && notice) {
    const under = bottomOf(leave ?? notice) - top() + (mayGrow ? LEAVE_ROOM_PX : 0)
    form.classList.toggle('notice-above', wasAt + under > shownTo)
  }
  hold()
  // A small phone at large text has no room for both above the choices.
  if (choices && leave && notice && notice.getBoundingClientRect().top < 0) {
    choices.classList.add('leave-below')
    hold()
  }
  // Sent from the keyboard, the button can be out of sight, and the message with it.
  if (form && notice && bottomOf(leave ?? notice) > shownTo + 8) button.scrollIntoView({ block: 'nearest' })
}
