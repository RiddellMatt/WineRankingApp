/**
 * Holds a reported account's files as evidence, in the private `evidence`
 * bucket (#828). Matt runs it by hand, with the x-evidence-secret header; the
 * steps are in docs/REPORTS.md. The app never calls it. Everything it does is
 * in _shared/evidence.ts.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { jsonResponse } from '../_shared/cors.ts'
import { EvidenceError, holdEvidence, measureStored, parseEvidenceRequest } from '../_shared/evidence.ts'
import { secretKey } from '../_shared/keys.ts'
import { captureServerError } from '../_shared/posthog.ts'

const SECRET = Deno.env.get('HOLD_EVIDENCE_SECRET')?.trim()
/** A shorter secret is refused, as if there were none. */
const MIN_SECRET = 32
/** One call to Supabase that hangs must not use up the whole run. */
const CALL_MS = 30_000

const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

async function isSecret(given: string | null): Promise<boolean> {
  if (!SECRET || SECRET.length < MIN_SECRET || !given) return false
  const [a, b] = [await digest(given.trim()), await digest(SECRET)]
  return a.reduce((different, byte, i) => different | (byte ^ b[i]!), 0) === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)
  if (!(await isSecret(req.headers.get('x-evidence-secret')))) return jsonResponse({ error: 'Unauthorized' }, 401)

  const request = parseEvidenceRequest(await req.json().catch(() => null))
  if (typeof request === 'string') return jsonResponse({ ok: false, error: request }, 400)

  const url = Deno.env.get('SUPABASE_URL')!
  const key = secretKey()!
  const timedFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(CALL_MS) })
  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: timedFetch },
  })

  try {
    const answer = await holdEvidence(admin, request, url, measureStored(url, key, timedFetch))
    // Counts and the report ID, never a path.
    const line = JSON.stringify(answer)
    if (answer.ok) console.log('hold-evidence: done', line)
    else console.error('hold-evidence: not finished', line)
    return jsonResponse(answer, answer.ok ? 200 : 500)
  } catch (err) {
    // Anything but our own error could hold a path or a name, so only its kind is kept.
    const step = err instanceof EvidenceError ? err.message : 'an unexpected error'
    const status = err instanceof EvidenceError ? err.status : 500
    console.error('hold-evidence: stopped:', step, request.reportId)
    if (status >= 500) await captureServerError('hold-evidence', new Error(`Stopped: ${step}`))
    return jsonResponse(
      { ok: false, report_id: request.reportId, error: `Stopped: ${step}. No original was removed without a confirmed copy.`, run_again: status >= 500 },
      status,
    )
  }
})
