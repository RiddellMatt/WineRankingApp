import { useEffect, useState } from 'react'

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
