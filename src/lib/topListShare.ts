import { APP_NAME } from '../brand'
import { getSupabaseEnv } from './supabaseConfig'
import { getSupabase, isSupabaseConfigured } from './supabase'
import { normalizeReferralCode } from './referrals'
import { isNativeApp } from './platform'
import { topListFunctionUrl, topListText, type TopListEntry } from './topList'

/**
 * Share your top 10 (DEVELOPMENT_PLAN #34): a public page anyone can open
 * without the app. The link holds a snapshot of the list as it is now.
 */

/** Save the snapshot and return its link, or null when it can't be saved. */
async function publishTopList(title: string, entries: TopListEntry[]): Promise<string | null> {
  if (!isSupabaseConfigured) return null
  const { url } = getSupabaseEnv()
  if (!url || !url.includes('.supabase.co')) return null
  try {
    const supabase = getSupabase()
    const {
      data: { session },
    } = await supabase.auth.getSession()
    const user = session?.user
    if (!user || user.is_anonymous) return null
    const { data: profile } = await supabase
      .from('profiles')
      .select('referral_code')
      .eq('id', user.id)
      .maybeSingle()
    const id = crypto.randomUUID()
    const { error } = await supabase.from('top_list_shares').insert({
      id,
      user_id: user.id,
      referral_code: normalizeReferralCode(profile?.referral_code),
      title,
      items: entries,
    })
    if (error) {
      console.warn('top list share failed', error)
      return null
    }
    return topListFunctionUrl(url, id)
  } catch (err) {
    console.warn('top list share failed', err)
    return null
  }
}

/**
 * Share the top 10: a link when signed in, the list as text otherwise.
 * Resolves 'copied' when it fell back to the clipboard.
 */
export async function shareTopList(title: string, entries: TopListEntry[]): Promise<'shared' | 'copied' | 'cancelled'> {
  const link = await publishTopList(title, entries)
  const text = link ? `${title} on ${APP_NAME}` : topListText(title, entries)
  if (isNativeApp()) {
    const { Share } = await import('@capacitor/share')
    try {
      await Share.share({ title, text, url: link ?? undefined, dialogTitle: 'Share your top 10' })
      return 'shared'
    } catch {
      return 'cancelled'
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url: link ?? undefined })
      return 'shared'
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'cancelled'
    }
  }
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    throw new Error('Sharing isn’t available here.')
  }
  await navigator.clipboard.writeText(link ? `${text} ${link}` : text)
  return 'copied'
}
