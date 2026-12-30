import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { requireUser } from '../_shared/auth.ts'
import { appleIdsOf, revokeAppleAccess, type AppleFailure } from '../_shared/appleRevoke.ts'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { cleanGuestPhotos } from '../_shared/guestPhotoCleanup.ts'
import { captureServerError } from '../_shared/posthog.ts'

/** Folders are `{userId}/{file}`. Postgres rows cascade from auth.users; these objects do not. */
const BUCKETS = ['avatars', 'wine-photos', 'ai-scan-uploads', 'share-cards']
/** How long a finished deletion may wait for the failure report to be sent. */
const REPORT_MS = 2000
/** The same for the photos left by guests whose wines this account took over. The daily job does the rest. */
const GUEST_PHOTOS_MS = 5000
const GUEST_PHOTOS_ROUNDS = 5

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405)
  }

  try {
    const auth = await requireUser(req)
    if (auth instanceof Response) return auth
    const { user, admin } = auth

    const body = await req.json().catch(() => ({}))
    if (body?.confirm !== 'DELETE') {
      return jsonResponse({ error: 'Type DELETE to confirm.' }, 400)
    }

    // Before anything is deleted, so a deletion that fails can be tried again (#615).
    const appleIds = appleIdsOf(user)
    const appleFailure = appleIds && (await revokeAppleAccess(body.appleCode, appleIds, {
      keyId: Deno.env.get('APPLE_SIWA_KEY_ID')?.trim(),
      teamId: Deno.env.get('APPLE_SIWA_TEAM_ID')?.trim(),
      keyP8: Deno.env.get('APPLE_SIWA_KEY_P8')?.trim(),
    }))
    const reported = appleFailure ? reportAppleFailure(appleFailure) : null

    for (const bucket of BUCKETS) {
      await removeUserFolder(admin, bucket, user.id)
    }

    const accessToken = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
    if (accessToken) {
      const { error: signOutError } = await admin.auth.admin.signOut(accessToken, 'global')
      if (signOutError) {
        console.warn('delete-account: session revoke failed', signOutError.message)
      }
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id)
    if (deleteError) {
      console.error('delete-account: deleteUser failed', deleteError.message)
      await captureServerError('delete-account', deleteError, { step: 'delete_user' })
      return jsonResponse(
        { error: 'Account deletion did not finish. Sign in and try again.' },
        500,
      )
    }

    // Its wines are gone by now, so only someone else's can still need those files (#947).
    await Promise.race([removeGuestPhotos(admin, user.id), new Promise((resolve) => setTimeout(resolve, GUEST_PHOTOS_MS))])
    if (reported) await Promise.race([reported, new Promise((resolve) => setTimeout(resolve, REPORT_MS))])
    // Older builds ignore appleAccess. Without an Apple login it isn't there.
    return jsonResponse(appleIds ? { ok: true, appleAccess: appleFailure ? 'not_removed' : 'removed' } : { ok: true })
  } catch (err) {
    console.error('delete-account:', err)
    await captureServerError('delete-account', err)
    return jsonResponse({ error: 'Could not delete the account.' }, 500)
  }
})

/** The account is deleted, whatever becomes of this. What fails is tried again by clean-scan-uploads. */
async function removeGuestPhotos(admin: SupabaseClient, userId: string): Promise<void> {
  const { errors, kept } = await cleanGuestPhotos(admin, GUEST_PHOTOS_ROUNDS, userId)
  if (errors.length === 0 && kept === 0) return
  console.error('delete-account: guest photos not all removed:', kept, errors)
  await captureServerError('delete-account', new Error(errors[0] ?? 'Guest in use again, photos kept'), { step: 'guest_photos', kept })
}

/** Only what AppleFailure holds: the step, the HTTP status and Apple's error name. */
async function reportAppleFailure({ step, status, error }: AppleFailure): Promise<void> {
  console.warn('delete-account: Apple access not removed', step, status ?? '', error ?? '')
  // No code (Android, or "Delete without it") and another person's Apple Account are not faults.
  if (step === 'no_code' || step === 'different_account') return
  await captureServerError('delete-account', new Error(`Apple access not removed: ${step}`), {
    step: `apple_${step}`,
    ...(status !== undefined && { status }),
    ...(error !== undefined && { apple_error: error }),
  })
}

/**
 * Removes everything under `{userId}/`, including sub-folders: wine photos
 * live at `{userId}/{wineId}/{file}`. Storage lists one level at a time, and
 * a folder shows up as an entry with no id.
 */
async function removeUserFolder(
  admin: SupabaseClient,
  bucket: string,
  userId: string,
): Promise<void> {
  await removeFolder(admin, bucket, userId, 0)
}

const MAX_DEPTH = 4

async function removeFolder(
  admin: SupabaseClient,
  bucket: string,
  folder: string,
  depth: number,
): Promise<void> {
  const pageSize = 100
  for (;;) {
    const { data, error } = await admin.storage.from(bucket).list(folder, {
      limit: pageSize,
      offset: 0,
    })
    if (error) {
      if (error.message.toLowerCase().includes('bucket not found')) {
        console.warn(`delete-account: skip ${bucket}: ${error.message}`)
        return
      }
      throw error
    }

    const entries = (data ?? []).filter((entry) => entry.name && !entry.name.startsWith('.'))
    const files = entries.filter((entry) => entry.id).map((entry) => `${folder}/${entry.name}`)
    const folders = entries.filter((entry) => !entry.id).map((entry) => `${folder}/${entry.name}`)

    if (depth < MAX_DEPTH) {
      for (const sub of folders) await removeFolder(admin, bucket, sub, depth + 1)
    }
    if (files.length > 0) {
      const { error: removeError } = await admin.storage.from(bucket).remove(files)
      if (removeError) throw removeError
    }
    // A full page means there may be more. Emptied folders drop out of the
    // next listing; stop if nothing on this page could be removed.
    if (entries.length < pageSize) return
    if (files.length === 0 && (folders.length === 0 || depth >= MAX_DEPTH)) return
  }
}
