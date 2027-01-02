/**
 * Daily job: delete label and menu scan photos older than 24 hours. The scan
 * functions delete each photo when they finish; this catches the ones they
 * never saw, such as an upload whose request was lost with the connection.
 * Then the photo files of guests whose wines moved to another account, once
 * nothing needs them (#947). Then the guest accounts whose wines all moved 30
 * days ago (#1030): only counted, until the setting DELETE_LEFTOVER_GUESTS is
 * exactly "on". Then what is kept for a report after an account was deleted:
 * copies what is still waiting, and deletes what is past its date (#1138). None
 * of them stops another.
 * Called by a Supabase cron job with the x-push-dispatch-secret header, like
 * send-trial-reminders.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { jsonResponse } from '../_shared/cors.ts'
import { secretKey } from '../_shared/keys.ts'
import { cleanGuestPhotos } from '../_shared/guestPhotoCleanup.ts'
import { deleteLeftoverGuests, deletesLeftoverGuests, leftoverCounts } from '../_shared/leftoverGuests.ts'
import { captureServerError } from '../_shared/posthog.ts'
import { cleanReportHolds } from '../_shared/reportHolds.ts'
import { cleanScanUploads } from '../_shared/scanUploadCleanup.ts'

/** Up to 100 files each. */
const GUEST_PHOTO_ROUNDS = 10

const SECRET = Deno.env.get('PUSH_DISPATCH_SECRET')?.trim()

Deno.serve(async (req) => {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)
  if (!SECRET || req.headers.get('x-push-dispatch-secret') !== SECRET) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    secretKey()!,
  )

  try {
    const scans = await cleanScanUploads(admin).catch((err) => ({ checked: 0, deleted: 0, errors: [String(err?.message ?? err)] }))
    const guests = await cleanGuestPhotos(admin, GUEST_PHOTO_ROUNDS)
    if (guests.kept > 0) {
      console.warn('clean-scan-uploads: guests in use again, photos kept:', guests.kept)
      await captureServerError('clean-scan-uploads', new Error('Guest in use again, photos kept'), { kept: guests.kept })
    }
    // Read on each run, so that taking the setting away stops it at once.
    const leftover = await deleteLeftoverGuests(admin, deletesLeftoverGuests(Deno.env.get('DELETE_LEFTOVER_GUESTS')))
    const counts = leftover && leftoverCounts(leftover)
    if (counts) {
      console.log('clean-scan-uploads: leftover guests', JSON.stringify(counts))
      await captureServerError('clean-scan-uploads', new Error('Leftover guests, counts'), counts)
    }
    const holds = await cleanReportHolds(admin)
    if (holds && (holds.held || holds.waiting || holds.originals || holds.ended)) {
      const { held, waiting, originals, ended } = holds
      console.log('clean-scan-uploads: report holds', JSON.stringify({ held, waiting, originals, ended }))
      if (waiting > 0) await captureServerError('clean-scan-uploads', new Error('Report holds, files still waiting'), { waiting })
    }
    const { checked, deleted } = scans
    const errors = [...scans.errors, ...guests.errors, ...(holds?.errors ?? [])]
    if (errors.length > 0) {
      console.error('clean-scan-uploads: some of it failed:', errors)
      await captureServerError('clean-scan-uploads', new Error(errors[0]), { failed: errors.length })
      return jsonResponse({ error: 'Failed', checked, deleted, guestPhotos: guests.removed, ...(counts && { leftoverGuests: counts }), failed: errors.length }, 500)
    }
    const leftoverFailed = Object.keys(leftover?.failed ?? {}).length > 0
    return jsonResponse(
      { ok: !leftoverFailed, checked, deleted, guestPhotos: guests.removed, ...(counts && { leftoverGuests: counts }) },
      leftoverFailed ? 500 : 200,
    )
  } catch (err) {
    console.error('clean-scan-uploads failed:', err)
    await captureServerError('clean-scan-uploads', err)
    return jsonResponse({ error: 'Failed' }, 500)
  }
})
