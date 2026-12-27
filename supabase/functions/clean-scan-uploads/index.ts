/**
 * Daily job: delete label and menu scan photos older than 24 hours. The scan
 * functions delete each photo when they finish; this catches the ones they
 * never saw, such as an upload whose request was lost with the connection.
 * Called by a Supabase cron job with the x-push-dispatch-secret header, like
 * send-trial-reminders.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { jsonResponse } from '../_shared/cors.ts'
import { secretKey } from '../_shared/keys.ts'
import { captureServerError } from '../_shared/posthog.ts'
import { cleanScanUploads } from '../_shared/scanUploadCleanup.ts'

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
    const { checked, deleted, errors } = await cleanScanUploads(admin)
    if (errors.length > 0) {
      console.error('clean-scan-uploads: some folders failed:', errors)
      await captureServerError('clean-scan-uploads', new Error(errors[0]), { failed: errors.length })
      return jsonResponse({ error: 'Failed', checked, deleted, failed: errors.length }, 500)
    }
    return jsonResponse({ ok: true, checked, deleted })
  } catch (err) {
    console.error('clean-scan-uploads failed:', err)
    await captureServerError('clean-scan-uploads', err)
    return jsonResponse({ error: 'Failed' }, 500)
  }
})
