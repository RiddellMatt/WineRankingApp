import type { PostgrestError } from '@supabase/supabase-js'

export const PROFILE_COLUMNS_WITH_REFERRAL =
  'id, display_name, email, avatar_url, is_pro, pro_until, bonus_pro_days, ranking_preference, referral_code, referral_status, qualified_referral_count'
export const PROFILE_COLUMNS_FULL =
  'id, display_name, email, avatar_url, is_pro, ranking_preference'
export const PROFILE_COLUMNS_NO_RANKING = 'id, display_name, email, avatar_url, is_pro'
export const PROFILE_COLUMNS_NO_PRO = 'id, display_name, email, avatar_url'
export const PROFILE_COLUMNS_NO_AVATAR = 'id, display_name, email, is_pro'
export const PROFILE_COLUMNS_BASE = 'id, display_name, email'

/** Shown when the database refuses an avatar URL (profiles_avatar_url_own_storage, #366). */
export const AVATAR_REJECTED_MESSAGE = "Couldn't save that photo. Please try again."

/**
 * True when a profiles write failed the avatar_url check (23514). Its message
 * names the constraint, which contains "avatar_url", so check this before
 * treating the error as a missing column or a missing setup step.
 */
export function isAvatarUrlRejected(error: { code?: string; message: string } | null): boolean {
  if (!error) return false
  return (
    error.message.includes('profiles_avatar_url_own_storage') ||
    (error.code === '23514' && error.message.includes('avatar_url'))
  )
}

export function isMissingAvatarColumn(error: PostgrestError | null): boolean {
  if (!error) return false
  return error.code === '42703' || error.message.includes('avatar_url')
}

export function isMissingProColumn(error: PostgrestError | null): boolean {
  if (!error) return false
  return error.code === '42703' || error.message.includes('is_pro')
}

export function isMissingRankingPreferenceColumn(error: PostgrestError | null): boolean {
  if (!error) return false
  return error.code === '42703' || error.message.includes('ranking_preference')
}

export function isMissingReferralColumn(error: PostgrestError | null): boolean {
  if (!error) return false
  return (
    error.code === '42703' ||
    /pro_until|bonus_pro_days|referral_code|referral_status|qualified_referral_count/.test(
      error.message,
    )
  )
}
