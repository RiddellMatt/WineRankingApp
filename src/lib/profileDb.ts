import type { User } from '@supabase/supabase-js'
import type { RankingPreference } from '../types'
import { withSupabaseAuthRetry } from './supabaseAuthRetry'
import { getSupabase, type FriendProfileRow, type ProfileRow } from './supabase'
import {
  AVATAR_REJECTED_MESSAGE,
  isAvatarUrlRejected,
  isMissingAvatarColumn,
  isMissingProColumn,
  isMissingRankingPreferenceColumn,
  isMissingReferralColumn,
  PROFILE_COLUMNS_BASE,
  PROFILE_COLUMNS_FULL,
  PROFILE_COLUMNS_NO_AVATAR,
  PROFILE_COLUMNS_NO_PRO,
  PROFILE_COLUMNS_NO_RANKING,
  PROFILE_COLUMNS_WITH_REFERRAL,
} from './profileColumns'
import type { ReferralStatus } from './referrals'
import { assertCleanText } from './contentFilter'
import { failureMessage } from './feedback'
import { resizeImageFile } from './imageResize'
import { saveLocalRankingPreference } from './ranking'
import { parseTastePrior, type TastePrior } from './tasteQuiz'

export const AVATAR_BUCKET = 'avatars'
/** Avatars show at 56pt at most, so 512px stays sharp on a 3x screen, larger text and off-square photos. */
const AVATAR_MAX_DIMENSION = 512
const AVATAR_QUALITY = 0.85
const AVATAR_FILE = 'avatar.jpg'

export const AVATAR_SETUP_MESSAGE =
  'Profile photos need a one-time database update. In Supabase → SQL Editor, copy/paste and run: supabase/run-in-sql-editor.sql'

export interface UserProfile {
  id: string
  displayName: string
  email: string
  avatarUrl?: string
  isPro?: boolean
  proUntil?: string | null
  bonusProDays?: number
  referralCode?: string
  referralStatus?: ReferralStatus | null
  qualifiedReferralCount?: number
  rankingPreference?: RankingPreference | null
}

function parseRankingPreference(raw: string | null | undefined): RankingPreference | null {
  if (raw === 'taste_first' || raw === 'balanced' || raw === 'value_first') return raw
  return null
}

function parseReferralStatus(raw: string | null | undefined): ReferralStatus | null {
  if (raw === 'pending' || raw === 'qualified' || raw === 'rejected') return raw
  return null
}

export function mapProfileRow(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    displayName: row.display_name,
    email: row.email,
    avatarUrl: row.avatar_url ?? undefined,
    isPro: row.is_pro ?? undefined,
    // Undefined when the query didn't ask for it, which isn't the same as no end date (`planFromProfile`).
    proUntil: row.pro_until,
    bonusProDays: row.bonus_pro_days ?? 0,
    referralCode: row.referral_code ?? undefined,
    referralStatus: parseReferralStatus(row.referral_status),
    qualifiedReferralCount: row.qualified_referral_count ?? 0,
    rankingPreference: parseRankingPreference(row.ranking_preference),
  }
}

async function selectMyProfileRow() {
  const supabase = getSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { row: null as ProfileRow | null, error: null as Error | null }

  const attempts = [
    PROFILE_COLUMNS_WITH_REFERRAL,
    PROFILE_COLUMNS_FULL,
    PROFILE_COLUMNS_NO_RANKING,
    PROFILE_COLUMNS_NO_PRO,
    PROFILE_COLUMNS_NO_AVATAR,
    PROFILE_COLUMNS_BASE,
  ]

  for (const columns of attempts) {
    const result = await supabase.from('profiles').select(columns).eq('id', user.id).maybeSingle()
    if (!result.error) {
      return { row: result.data as ProfileRow | null, error: null }
    }
    if (
      !isMissingAvatarColumn(result.error) &&
      !isMissingProColumn(result.error) &&
      !isMissingRankingPreferenceColumn(result.error) &&
      !isMissingReferralColumn(result.error)
    ) {
      return { row: null, error: result.error }
    }
  }

  return { row: null, error: new Error('Could not load profile.') }
}

export async function fetchMyProfile(): Promise<UserProfile | null> {
  return withSupabaseAuthRetry(async () => {
    const { row, error } = await selectMyProfileRow()
    if (error) throw error
    return row ? mapProfileRow(row) : null
  })
}

/** Fired when the profile changed outside the screens that edit it, so the app reloads it. */
export const PROFILE_CHANGED_EVENT = 'decanti:profile-changed'

export async function updateDisplayName(displayName: string): Promise<UserProfile> {
  const trimmed = displayName.trim()
  if (trimmed.length < 2) throw new Error('Display name must be at least 2 characters.')
  assertCleanText(trimmed)

  const { data: { user } } = await getSupabase().auth.getUser()
  if (!user) throw new Error('Not signed in')

  const supabase = getSupabase()
  let result = await supabase
    .from('profiles')
    .update({ display_name: trimmed })
    .eq('id', user.id)
    .select(PROFILE_COLUMNS_FULL)
    .single()

  if (isMissingAvatarColumn(result.error) || isMissingProColumn(result.error)) {
    result = await supabase
      .from('profiles')
      .update({ display_name: trimmed })
      .eq('id', user.id)
      .select(PROFILE_COLUMNS_NO_PRO)
      .single()
  }
  if (isMissingProColumn(result.error)) {
    result = await supabase
      .from('profiles')
      .update({ display_name: trimmed })
      .eq('id', user.id)
      .select(PROFILE_COLUMNS_BASE)
      .single()
  }

  if (result.error) throw result.error
  return mapProfileRow(result.data as ProfileRow)
}

export async function updateRankingPreference(
  preference: RankingPreference,
): Promise<UserProfile> {
  const { data: { user } } = await getSupabase().auth.getUser()
  if (!user) throw new Error('Not signed in')

  saveLocalRankingPreference(preference)

  const supabase = getSupabase()
  let result = await supabase
    .from('profiles')
    .update({ ranking_preference: preference })
    .eq('id', user.id)
    .select(PROFILE_COLUMNS_FULL)
    .single()

  if (isMissingRankingPreferenceColumn(result.error)) {
    return fetchMyProfile().then((p) => {
      if (!p) throw new Error('Could not load profile.')
      return { ...p, rankingPreference: preference }
    })
  }

  if (result.error) throw result.error
  return mapProfileRow(result.data as ProfileRow)
}

/** A photo failure whose message is written for people, so it can be shown as is. */
class AvatarError extends Error {}

/** What to show when a photo change fails. Anything but an AvatarError is raw and gets a plain sentence. */
export function avatarFailureMessage(action: string, error: unknown): string {
  return error instanceof AvatarError ? error.message : failureMessage(action, error)
}

/** The signed-in user. getUser() also returns no user when it can't reach the server, which isn't signed out. */
async function signedInUser(): Promise<User> {
  // Without this, an expired session offline retries for up to 30 seconds first.
  if (navigator.onLine === false) throw new Error('No internet connection')
  const { data: { user }, error } = await getSupabase().auth.getUser()
  if (user) return user
  const status = error?.status ?? 0
  const signedOut = !error || (status >= 400 && status < 500 && status !== 429)
  throw signedOut
    ? new AvatarError("You're signed out. Sign in again to change your photo.", { cause: error })
    : error
}

function wrapAvatarSetupError(error: { code?: string; message: string }): Error {
  if (isAvatarUrlRejected(error)) return new AvatarError(AVATAR_REJECTED_MESSAGE, { cause: error })
  const msg = error.message.toLowerCase()
  if (msg.includes('bucket not found') || msg.includes('avatar_url')) {
    return new Error(AVATAR_SETUP_MESSAGE, { cause: error })
  }
  return error instanceof Error ? error : new Error(error.message, { cause: error })
}

/**
 * Re-encodes the picked photo. The avatars bucket is public, and the original
 * can carry EXIF data such as where it was taken; the re-encode drops it.
 */
async function prepareAvatar(file: File): Promise<File> {
  try {
    return await resizeImageFile(file, AVATAR_MAX_DIMENSION, AVATAR_QUALITY, '#fff')
  } catch (err) {
    throw new AvatarError("Couldn't read that photo. Try a different one.", { cause: err })
  }
}

/** Drops the user's other avatar files, such as an original `avatar.png`. Never throws. */
async function removeOlderAvatars(userId: string): Promise<void> {
  try {
    const bucket = getSupabase().storage.from(AVATAR_BUCKET)
    const { data, error } = await bucket.list(userId)
    if (error) throw error
    const older = (data ?? []).filter((f) => f.name !== AVATAR_FILE).map((f) => `${userId}/${f.name}`)
    if (older.length === 0) return
    const { error: removeError } = await bucket.remove(older)
    if (removeError) throw removeError
  } catch (err) {
    // The new photo is already saved; the next change tries again.
    console.warn('[avatar] Could not remove older files:', err)
  }
}

export async function uploadAvatar(file: File): Promise<UserProfile> {
  if (!file.type.startsWith('image/')) {
    throw new AvatarError('Please choose an image file (JPEG, PNG, WebP, or GIF).')
  }
  const photo = await prepareAvatar(file)

  const user = await signedInUser()

  const supabase = getSupabase()
  const path = `${user.id}/${AVATAR_FILE}`

  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, photo, { upsert: true, contentType: photo.type })
  if (uploadError) throw wrapAvatarSetupError(uploadError)

  const { data: urlData } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path)
  const avatarUrl = `${urlData.publicUrl}?v=${Date.now()}`

  let result = await supabase
    .from('profiles')
    .update({ avatar_url: avatarUrl })
    .eq('id', user.id)
    .select(PROFILE_COLUMNS_FULL)
    .single()

  if (isMissingProColumn(result.error)) {
    result = await supabase
      .from('profiles')
      .update({ avatar_url: avatarUrl })
      .eq('id', user.id)
      .select(PROFILE_COLUMNS_NO_PRO)
      .single()
  }

  if (result.error) throw wrapAvatarSetupError(result.error)
  // Only once the profile points at the new file, so a failed save leaves an old `avatar.png` or
  // `.webp` in place. An old `avatar.jpg` is already overwritten: the DB CHECK pins the file name.
  // Not awaited, so a slow request can't hold up the saved photo (it never throws).
  void removeOlderAvatars(user.id)
  return mapProfileRow(result.data as ProfileRow)
}

export async function removeAvatar(): Promise<UserProfile> {
  const user = await signedInUser()

  const supabase = getSupabase()
  const folder = user.id
  const { data: files, error: listError } = await supabase.storage.from(AVATAR_BUCKET).list(folder)
  if (listError) throw wrapAvatarSetupError(listError)

  if (files && files.length > 0) {
    const paths = files.map((f) => `${folder}/${f.name}`)
    const { error: removeError } = await supabase.storage.from(AVATAR_BUCKET).remove(paths)
    if (removeError) throw wrapAvatarSetupError(removeError)
  }

  let result = await supabase
    .from('profiles')
    .update({ avatar_url: null })
    .eq('id', user.id)
    .select(PROFILE_COLUMNS_FULL)
    .single()

  if (isMissingProColumn(result.error)) {
    result = await supabase
      .from('profiles')
      .update({ avatar_url: null })
      .eq('id', user.id)
      .select(PROFILE_COLUMNS_NO_PRO)
      .single()
  }

  if (result.error) throw wrapAvatarSetupError(result.error)
  return mapProfileRow(result.data as ProfileRow)
}

/** The database doesn't have friend_profiles() yet (20261226). Its own policy still lets friends' rows through then. */
function isMissingFriendProfiles(error: { code?: string } | null): boolean {
  return error?.code === 'PGRST202'
}

/** The profiles of people you may see: friends, pending requests and yourself. Anyone else is left out. */
export async function fetchProfilesByIds(ids: string[]): Promise<FriendProfileRow[]> {
  if (ids.length === 0) return []

  const supabase = getSupabase()
  const columns = 'id, display_name, avatar_url'
  let result = await supabase.rpc('friend_profiles', { ids }).select(columns)
  if (isMissingFriendProfiles(result.error)) {
    result = await supabase.from('profiles').select(columns).in('id', ids)
  }
  if (result.error) throw result.error
  return (result.data ?? []) as FriendProfileRow[]
}

function isMissingTastePriorColumn(error: { code?: string; message: string } | null): boolean {
  return Boolean(error && (error.code === '42703' || error.message.includes('taste_prior')))
}

/**
 * The signed-in person's own taste quiz result. Null when they haven't taken
 * it, or the database doesn't have the column yet.
 */
export async function fetchTastePrior(userId: string): Promise<TastePrior | null> {
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('taste_prior')
    .eq('id', userId)
    .maybeSingle()
  if (error) {
    if (isMissingTastePriorColumn(error)) return null
    throw error
  }
  return parseTastePrior((data as { taste_prior?: unknown } | null)?.taste_prior)
}

/** A friend's taste quiz result, for their cellar page. Null when they haven't taken it or aren't a friend. */
export async function fetchFriendTastePrior(friendId: string): Promise<TastePrior | null> {
  const { data, error } = await getSupabase()
    .rpc('friend_profiles', { ids: [friendId] })
    .select('taste_prior')
  if (isMissingFriendProfiles(error)) return fetchTastePrior(friendId)
  if (error) throw error
  return parseTastePrior((data as { taste_prior?: unknown }[] | null)?.[0]?.taste_prior)
}

/** Save the signed-in person's taste quiz result. Pass null to clear it. */
export async function saveTastePrior(prior: TastePrior | null): Promise<void> {
  const { data: { user } } = await getSupabase().auth.getUser()
  if (!user) throw new Error('Not signed in')
  const { error } = await getSupabase()
    .from('profiles')
    .update({ taste_prior: prior })
    .eq('id', user.id)
  if (error && !isMissingTastePriorColumn(error)) throw error
}
