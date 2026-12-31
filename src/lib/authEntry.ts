import { useEffect, useState } from 'react'
import { MIN_PASSWORD_LENGTH } from './passwordRule'

/** Keep this in step with the phone auth rules in index.css. */
export const AUTH_PHONE_MAX_WIDTH_PX = 640

const AUTH_PHONE_QUERY = `(max-width: ${AUTH_PHONE_MAX_WIDTH_PX}px)`

/**
 * A wide window shows email, because a password manager is the cheap path there.
 * A phone hides it until someone asks, unless an invite already needs those fields.
 */
export function emailFormVisible(input: {
  phone: boolean
  emailOpened: boolean
  hasReferral: boolean
}): boolean {
  if (!input.phone) return true
  return input.emailOpened || input.hasReferral
}

export function usePhoneAuthLayout(): boolean {
  const [phone, setPhone] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(AUTH_PHONE_QUERY).matches,
  )

  useEffect(() => {
    const query = window.matchMedia(AUTH_PHONE_QUERY)
    const update = () => setPhone(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  return phone
}

export type AuthField = 'displayName' | 'email' | 'password'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Plain words for a field that can't be sent yet, in the order the form shows them. */
export function authFieldErrors(input: {
  mode: 'signin' | 'signup' | 'forgot'
  displayName: string
  email: string
  password: string
}): Partial<Record<AuthField, string>> {
  const errors: Partial<Record<AuthField, string>> = {}
  if (input.mode === 'signup' && input.displayName.trim().length < 2) {
    errors.displayName = 'Add the name friends will see.'
  }
  const email = input.email.trim()
  if (!email) errors.email = 'Enter your email address.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Check the email address.'
  if (input.mode !== 'forgot') {
    if (!input.password) errors.password = input.mode === 'signup' ? 'Choose a password.' : 'Enter your password.'
    else if (input.mode === 'signup' && input.password.length < MIN_PASSWORD_LENGTH) {
      errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`
    }
  }
  return errors
}
