import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { requireUser } from '../_shared/auth.ts'
import { removeAccountFiles } from '../_shared/accountFiles.ts'
import { appleIdsOf, revokeAppleAccess, type AppleFailure } from '../_shared/appleRevoke.ts'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { cleanGuestPhotos } from '../_shared/guestPhotoCleanup.ts'
import { captureServerError } from '../_shared/posthog.ts'
import { holdForDeletion } from '../_shared/reportHolds.ts'

/** How long a finished deletion may wait for the failure report to be sent. */
const REPORT_MS = 2000
/** The same for the photos left by guests whose wines this account took over. The daily job does the rest. */
const GUEST_PHOTOS_MS = 5000
const GUEST_PHOTOS_ROUNDS = 5
/** When an account couldn't be deleted: how long to wait to hear whether it still exists. */
const LOOKUP_MS = 2000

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

    // Before any file goes. Never throws, and ends in 12 seconds whatever fails (#1138).
    const { keep, failed } = await holdForDeletion(admin, user.id)
    const holdReported = failed ? reportHoldFailure(failed) : null

    await removeAccountFiles(admin, user.id, keep)

    const accessToken = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
    if (accessToken) {
      const { error: signOutError } = await admin.auth.admin.signOut(accessToken, 'global')
      if (signOutError) {
        console.warn('delete-account: session revoke failed', signOutError.message)
      }
    }

    let { error: deleteError } = await admin.auth.admin.deleteUser(user.id)
    // Another call can have deleted it meanwhile. Then what was left is still to be copied, and stays.
    if (deleteError && keep.size > 0 && !(await isGone(admin, user.id))) {
      // In case a file that was left is what stops it: the deletion comes first.
      await removeAccountFiles(admin, user.id)
      deleteError = (await admin.auth.admin.deleteUser(user.id)).error
    }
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
    if (reported || holdReported) await Promise.race([Promise.all([reported, holdReported]), new Promise((resolve) => setTimeout(resolve, REPORT_MS))])
    // Older builds ignore appleAccess. Without an Apple login it isn't there.
    return jsonResponse(appleIds ? { ok: true, appleAccess: appleFailure ? 'not_removed' : 'removed' } : { ok: true })
  } catch (err) {
    console.error('delete-account:', err)
    await captureServerError('delete-account', err)
    return jsonResponse({ error: 'Could not delete the account.' }, 500)
  }
})

/** Only if the account API says so: any other answer, or none, counts as no. */
async function isGone(admin: SupabaseClient, userId: string): Promise<boolean> {
  const late = new Promise<null>((resolve) => setTimeout(resolve, LOOKUP_MS, null))
  const answer = await Promise.race([admin.auth.admin.getUserById(userId), late]).catch(() => null)
  return answer?.error?.status === 404
}

/** The account is deleted, whatever becomes of this. What fails is tried again by clean-scan-uploads. */
async function removeGuestPhotos(admin: SupabaseClient, userId: string): Promise<void> {
  const { errors, kept } = await cleanGuestPhotos(admin, GUEST_PHOTOS_ROUNDS, userId)
  if (errors.length === 0 && kept === 0) return
  console.error('delete-account: guest photos not all removed:', kept, errors)
  await captureServerError('delete-account', new Error(errors[0] ?? 'Guest in use again, photos kept'), { step: 'guest_photos', kept })
}

/** The step only: no name, path or report. */
async function reportHoldFailure(step: string): Promise<void> {
  console.error('delete-account: report hold not finished:', step)
  await captureServerError('delete-account', new Error(`Report hold not finished: ${step}`), { step: `hold_${step}` })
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
