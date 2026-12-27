import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { publishableKey, secretKey } from '../_shared/keys.ts'
import { captureServerError } from '../_shared/posthog.ts'

const LABEL_FIELDS = ['name', 'winery', 'vintage', 'varietal', 'region', 'type'] as const

type LabelField = (typeof LABEL_FIELDS)[number]

interface Body {
  scanType?: string
  baseline?: Record<string, unknown>
  final?: Record<string, unknown>
}

function normText(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase()
}

function normVintage(raw: unknown): string {
  if (raw == null || raw === '') return ''
  return String(raw).trim()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return jsonResponse({ error: 'Sign in required.' }, 401)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = secretKey()!
    const anonKey = publishableKey()!

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser()
    if (userError || !user) {
      return jsonResponse({ error: 'Invalid session.' }, 401)
    }

    const body = (await req.json()) as Body
    if (body.scanType !== 'label') {
      return jsonResponse({ ok: true, skipped: true })
    }

    const baseline = body.baseline ?? {}
    const final = body.final ?? {}
    const changed: LabelField[] = []

    for (const field of LABEL_FIELDS) {
      const a =
        field === 'vintage'
          ? normVintage(baseline[field])
          : normText(baseline[field])
      const b =
        field === 'vintage' ? normVintage(final[field]) : normText(final[field])
      if (a && a !== b) {
        changed.push(field)
      }
    }

    if (changed.length === 0) {
      return jsonResponse({ ok: true, changed: [] })
    }

    const admin = createClient(supabaseUrl, serviceKey)
    const { error } = await admin.from('ai_scan_corrections').insert({
      user_id: user.id,
      scan_type: 'label',
      changed_fields: changed,
    })
    if (error) {
      console.warn('[ai_scan_corrections]', error.message)
    }

    return jsonResponse({ ok: true, changed })
  } catch (e) {
    console.error(e)
    await captureServerError('log-scan-correction', e)
    return jsonResponse({ error: 'Could not save the correction.' }, 500)
  }
})