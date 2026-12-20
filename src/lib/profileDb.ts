import type { RankingPreference } from '../types'
import { withSupabaseAuthRetry } from './supabaseAuthRetry'
import { getSupabase, type ProfileRow } from './supabase'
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
import { saveLocalRankingPreference } from './ranking'
import { parseTastePrior, type TastePrior } from './tasteQuiz'

export const AVATAR_BUCKET = 'avatars'
const MAX_AVATAR_BYTES = 2 * 1024 * 1024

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
    proUntil: row.pro_until ?? null,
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

function avatarExtension(file: File): string {
  if (file.type === 'image/png') return 'png'
  if (file.type === 'image/webp') return 'webp'
  if (file.type === 'image/gif') return 'gif'
  return 'jpg'
}

function wrapAvatarSetupError(error: { code?: string; message: string }): Error {
  if (isAvatarUrlRejected(error)) return new Error(AVATAR_REJECTED_MESSAGE)
  const msg = error.message.toLowerCase()
  if (msg.includes('bucket not found') || msg.includes('avatar_url')) {
    return new Error(AVATAR_SETUP_MESSAGE)
  }
  return error instanceof Error ? error : new Error(error.message)
}

export async function uploadAvatar(file: File): Promise<UserProfile> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (JPEG, PNG, WebP, or GIF).')
  }
  if (file.size > MAX_AVATAR_BYTES) {
    throw new Error('Image must be under 2 MB.')
  }

  const { data: { user } } = await getSupabase().auth.getUser()
  if (!user) throw new Error('Not signed in')

  const supabase = getSupabase()
  const path = `${user.id}/avatar.${avatarExtension(file)}`

  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type })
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
  return mapProfileRow(result.data as ProfileRow)
}

export async function removeAvatar(): Promise<UserProfile> {
  const { data: { user } } = await getSupabase().auth.getUser()
  if (!user) throw new Error('Not signed in')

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

export async function fetchProfilesByIds(ids: string[]): Promise<ProfileRow[]> {
  if (ids.length === 0) return []

  const supabase = getSupabase()
  const attempts = [PROFILE_COLUMNS_FULL, PROFILE_COLUMNS_NO_RANKING, PROFILE_COLUMNS_BASE]

  for (const columns of attempts) {
    const result = await supabase.from('profiles').select(columns).in('id', ids)
    if (!result.error) return (result.data ?? []) as unknown as ProfileRow[]
    if (!isMissingAvatarColumn(result.error) && !isMissingProColumn(result.error)) {
      throw result.error
    }
  }

  return []
}

function isMissingTastePriorColumn(error: { code?: string; message: string } | null): boolean {
  return Boolean(error && (error.code === '42703' || error.message.includes('taste_prior')))
}

/**
 * Someone's taste quiz result: their own, or a friend's for their profile.
 * Null when they haven't taken it, or the database doesn't have the column yet.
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
