import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { publishableKey, secretKey } from '../_shared/keys.ts'
import { rankModelsForScan, saveVisionSamples } from '../_shared/geminiModelHealth.ts'
import { callGeminiVision, type VisionAttemptSample } from '../_shared/geminiVision.ts'
import { recordScanEvent } from '../_shared/scanMetrics.ts'
import {
  assertProAndScanQuota,
  reserveScan,
  scanIdFrom,
  ScanPreflightError,
  type ScanReservation,
} from '../_shared/scanPreflight.ts'
import { deleteScanUpload, ownScanUploadPath, resolveScanImageFromBody } from '../_shared/scanImage.ts'
import { freeAiScansFor } from '../_shared/scanQuota.ts'
import { captureServerError } from '../_shared/posthog.ts'

const MONTHLY_LIMIT = 30
const MAX_IMAGE_CHARS = 6_000_000
const FUNCTION_NAME = 'scan-label'

const WINE_TYPES = ['Red', 'White', 'Rosé', 'Sparkling', 'Orange', 'Dessert', 'Fortified'] as const

const LABEL_PROMPT = `You extract structured wine data from a bottle label photo.

Return ONLY valid JSON matching this schema:
{"name":"cuvée or wine name","winery":"producer or estate","vintage":2019,"varietal":"grape variety","region":"appellation or region","type":"Red","uncertain":["vintage"]}

Rules:
- name: the wine or cuvée name without vintage, varietal, region, or winery when those appear separately.
- winery: producer, château, estate, or brand shown on the label. Use null if not visible.
- vintage: 4-digit year as integer, or null for non-vintage (NV).
- varietal: primary grape if shown (e.g. "Cabernet Sauvignon"). null if not visible.
- region: appellation or geographic origin (e.g. "Napa Valley", "Barolo DOCG"). null if not visible.
- type: exactly one of: Red, White, Rosé, Sparkling, Orange, Dessert, Fortified. Infer from varietal or label text when not explicit.
- Ignore barcodes, government warnings, alcohol percentages, volume, and importer boilerplate.
- Labels may be in any language; return names in the original language with correct accents.
- uncertain: the fields you filled in but could not read clearly (blurry, cut off, covered, glare) or had to guess, from: name, winery, vintage, varietal, region, type. Do not list type just because you inferred it from the grape. Use [] when everything was clearly legible. Be honest: a wrong field the person does not check is worse than a flag.
- If unreadable, return null fields in valid JSON.`

interface AiLabel {
  name?: string | null
  winery?: string | null
  vintage?: number | string | null
  varietal?: string | null
  region?: string | null
  type?: string | null
  uncertain?: unknown
}

const LABEL_FIELDS = ['name', 'winery', 'vintage', 'varietal', 'region', 'type'] as const

/** Keep only known field names that the scan actually filled in. */
function normalizeUncertain(raw: unknown, label: Record<string, unknown>): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    const key = String(item ?? '').trim().toLowerCase()
    if (!(LABEL_FIELDS as readonly string[]).includes(key)) continue
    if (label[key] == null || label[key] === '') continue
    if (!out.includes(key)) out.push(key)
  }
  return out
}

function parseJsonFromModel(text: string): { label?: AiLabel } {
  try {
    return JSON.parse(text)
  } catch {
    // Model may wrap JSON in a markdown fence.
  }

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) {
    try {
      return JSON.parse(fenced[1]!.trim())
    } catch {
      // fall through
    }
  }

  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    return JSON.parse(text.slice(start, end + 1))
  }

  throw new Error('Could not parse label results.')
}

function normalizeVintage(raw: unknown): number | null {
  if (raw == null) return null
  const text = String(raw).trim()
  if (!text || /^nv$/i.test(text)) return null
  const n = Number(text)
  const year = new Date().getFullYear()
  if (Number.isInteger(n) && n >= 1950 && n <= year) return n
  return null
}

function normalizeType(raw: unknown): (typeof WINE_TYPES)[number] | null {
  const text = String(raw ?? '').trim()
  if (!text) return null
  if ((WINE_TYPES as readonly string[]).includes(text)) {
    return text as (typeof WINE_TYPES)[number]
  }
  const lower = text.toLowerCase()
  if (lower === 'rose' || lower === 'rosé' || lower === 'rosado') return 'Rosé'
  if (lower.includes('sparkling') || lower === 'champagne' || lower === 'prosecco') return 'Sparkling'
  if (lower.includes('port') || lower.includes('sherry') || lower.includes('fortified')) return 'Fortified'
  if (lower.includes('dessert') || lower.includes('sauternes') || lower.includes('ice wine')) return 'Dessert'
  if (lower.includes('orange')) return 'Orange'
  if (lower.includes('white') || lower.includes('blanc') || lower.includes('bianco')) return 'White'
  if (lower.includes('red') || lower.includes('rouge') || lower.includes('rosso')) return 'Red'
  return null
}

function inferTypeFromVarietal(varietal: string): (typeof WINE_TYPES)[number] | null {
  const lower = varietal.toLowerCase()
  if (
    lower.includes('cabernet') ||
    lower.includes('merlot') ||
    lower.includes('pinot noir') ||
    lower.includes('syrah') ||
    lower.includes('shiraz') ||
    lower.includes('malbec') ||
    lower.includes('sangiovese') ||
    lower.includes('nebbiolo') ||
    lower.includes('tempranillo') ||
    lower.includes('zinfandel')
  ) {
    return 'Red'
  }
  if (
    lower.includes('chardonnay') ||
    lower.includes('sauvignon blanc') ||
    lower.includes('riesling') ||
    lower.includes('pinot grigio') ||
    lower.includes('pinot gris') ||
    lower.includes('viognier')
  ) {
    return 'White'
  }
  if (lower.includes('rosé') || lower.includes('rosado')) return 'Rosé'
  if (lower.includes('prosecco') || lower.includes('champagne')) return 'Sparkling'
  return null
}

function cleanText(raw: unknown): string | null {
  const text = String(raw ?? '').trim()
  return text.length >= 2 ? text : null
}

function countLabelFields(label: Record<string, unknown>): number {
  return ['name', 'winery', 'vintage', 'varietal', 'region', 'type'].filter((k) => label[k] != null).length
}

function approxImageBytes(base64Length: number): number {
  return Math.max(0, Math.floor((base64Length * 3) / 4))
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const requestStarted = Date.now()
  let userId: string | null = null
  let admin: ReturnType<typeof createClient> | null = null
  let reservation: ScanReservation | null = null
  let cleanupPath: string | undefined
  const metrics: {
    durationMsPreflight?: number
    durationMsImage?: number
    durationMsGemini?: number
    model?: string
    fallbackAttempts?: number
    imageBytes?: number
    fieldsExtracted?: number
    errorCode?: string
  } = {}

  async function flushMetrics(status: 'success' | 'no_data' | 'error') {
    if (!admin || !userId) return
    await recordScanEvent(admin, {
      userId,
      scanType: 'label',
      status,
      model: metrics.model,
      fallbackAttempts: metrics.fallbackAttempts,
      durationMsTotal: Date.now() - requestStarted,
      durationMsPreflight: metrics.durationMsPreflight,
      durationMsImage: metrics.durationMsImage,
      durationMsGemini: metrics.durationMsGemini,
      imageBytes: metrics.imageBytes,
      fieldsExtracted: metrics.fieldsExtracted,
      errorCode: metrics.errorCode ?? null,
    })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return jsonResponse({ error: 'Sign in required.', code: 'auth_required' }, 401)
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
      return jsonResponse({ error: 'Invalid session.', code: 'auth_required' }, 401)
    }
    userId = user.id
    admin = createClient(supabaseUrl, serviceKey)

    const body = await req.json()
    // Set before anything can refuse the scan: the finally below deletes the
    // photo on every exit from here on.
    cleanupPath = ownScanUploadPath(user.id, body?.storagePath)

    const geminiKey = Deno.env.get('GEMINI_API_KEY')
    if (!geminiKey) {
      return jsonResponse({ error: 'Label scan is not configured yet.', code: 'not_configured' }, 503)
    }

    const preflightStart = Date.now()

    let quotaCount = 0
    let quotaLimit = MONTHLY_LIMIT
    let imageBase64: string
    let mimeType: string

    try {
      const [quota, resolved] = await Promise.all([
        assertProAndScanQuota(
          admin,
          user.id,
          'label_scan_usage',
          MONTHLY_LIMIT,
          'pro_required',
          'quota_exceeded',
          freeAiScansFor(user.is_anonymous === true),
        ),
        resolveScanImageFromBody(admin, user.id, body),
      ])
      quotaCount = quota.count
      quotaLimit = quota.limit
      imageBase64 = resolved.imageBase64
      mimeType = resolved.mimeType
      // Hold the scan before the paid Gemini call; released if the scan fails.
      reservation = await reserveScan(
        admin,
        user.id,
        'label_scan_usage',
        quota,
        'pro_required',
        'quota_exceeded',
        scanIdFrom(body?.scanId),
      )
      metrics.durationMsPreflight = Date.now() - preflightStart
      metrics.durationMsImage = Date.now() - preflightStart
      metrics.imageBytes = approxImageBytes(imageBase64.length)
    } catch (e) {
      if (e instanceof ScanPreflightError) {
        metrics.errorCode = e.code
        metrics.durationMsPreflight = Date.now() - preflightStart
        await flushMetrics('error')
        if (e.code === 'free_scans_busy') {
          await captureServerError(FUNCTION_NAME, new Error('Free scan daily cap reached'), {
            step: 'free_scan_cap',
          })
          return jsonResponse(
            {
              error: 'Free AI scans are busy right now. Try again in a few hours.',
              code: 'rate_limited',
            },
            429,
          )
        }
        if (e.code === 'rate_limited') {
          return jsonResponse(
            {
              error: "You've scanned a lot today. Try again tomorrow.",
              code: 'rate_limited',
            },
            429,
          )
        }
        if (e.code === 'pro_required') {
          return jsonResponse(
            {
              error: `You've used your free AI scans. Decanti Pro includes ${MONTHLY_LIMIT} label scans a month.`,
              code: 'pro_required',
              remaining: 0,
            },
            403,
          )
        }
        return jsonResponse(
          {
            error: `You've used all ${MONTHLY_LIMIT} AI label scans this month.`,
            code: 'quota_exceeded',
            remaining: 0,
          },
          429,
        )
      }
      await flushMetrics('error')
      console.error('scan-label: bad request', e)
      return jsonResponse({ error: "Couldn't read that photo. Try again.", code: 'bad_request' }, 400)
    }

    if (!imageBase64 || imageBase64.length > MAX_IMAGE_CHARS) {
      await reservation?.release()
      metrics.errorCode = 'image_too_large'
      await flushMetrics('error')
      return jsonResponse({ error: 'That photo is too large. Try a smaller one.', code: 'bad_image' }, 400)
    }
    if (!mimeType.startsWith('image/')) {
      await reservation?.release()
      metrics.errorCode = 'bad_mime'
      await flushMetrics('error')
      return jsonResponse({ error: 'That file isn\'t a photo. Pick a photo and try again.', code: 'bad_image' }, 400)
    }

    let vision
    const attemptSamples: VisionAttemptSample[] = []
    try {
      const ranked = await rankModelsForScan(
        admin,
        geminiKey,
        Deno.env.get('GEMINI_MODEL'),
        req.signal,
      )
      vision = await callGeminiVision(geminiKey, mimeType, imageBase64, LABEL_PROMPT, req.signal, {
        models: ranked.map((entry) => entry.model),
        onSample: (sample) => attemptSamples.push(sample),
      })
      metrics.model = vision.model
      metrics.fallbackAttempts = Math.max(0, vision.attempts - 1)
      metrics.durationMsGemini = vision.durationMs
    } catch (e) {
      await reservation?.release()
      if (req.signal.aborted) {
        metrics.errorCode = 'client_aborted'
        await flushMetrics('error')
        return new Response(null, { status: 499 })
      }
      metrics.errorCode = 'gemini_failed'
      await flushMetrics('error')
      console.error('scan-label: vision request failed', e)
      await captureServerError('scan-label', e, { step: 'gemini' })
      return jsonResponse(
        { error: 'The scan service is busy. Try again in a moment.', code: 'upstream_error' },
        502,
      )
    } finally {
      await saveVisionSamples(admin, attemptSamples)
    }

    let parsed: { label?: AiLabel } & AiLabel
    try {
      parsed = parseJsonFromModel(vision.text)
    } catch {
      await reservation?.release()
      metrics.errorCode = 'parse_failed'
      await flushMetrics('error')
      return jsonResponse({ error: "Couldn't read that photo. Try again.", code: 'scan_failed' }, 502)
    }

    const raw = parsed.label ?? parsed
    let type = normalizeType(raw.type)
    const varietal = cleanText(raw.varietal)
    if (!type && varietal) {
      type = inferTypeFromVarietal(varietal)
    }

    const fields = {
      name: cleanText(raw.name),
      winery: cleanText(raw.winery),
      vintage: normalizeVintage(raw.vintage),
      varietal,
      region: cleanText(raw.region),
      type,
    }
    const label = { ...fields, uncertain: normalizeUncertain(raw.uncertain, fields) }

    metrics.fieldsExtracted = countLabelFields(fields)

    if (!label.name && !label.winery && !label.varietal) {
      await reservation?.release()
      metrics.errorCode = 'no_data'
      await flushMetrics('no_data')
      return jsonResponse(
        { error: 'Could not read anything useful from that label photo.', code: 'no_data' },
        422,
      )
    }

    if (req.signal.aborted) {
      await reservation?.release()
      metrics.errorCode = 'client_aborted'
      await flushMetrics('error')
      return new Response(null, { status: 499 })
    }

    const remaining = Math.max(0, quotaLimit - quotaCount - 1)
    await flushMetrics('success')

    return jsonResponse({ label, remaining })
  } catch (e) {
    await reservation?.release()
    metrics.errorCode = 'unexpected'
    await flushMetrics('error')
    console.error('scan-label: unexpected error', e)
    await captureServerError('scan-label', e)
    return jsonResponse({ error: 'Something went wrong. Try again in a moment.', code: 'server_error' }, 500)
  } finally {
    if (admin) await deleteScanUpload(admin, cleanupPath)
  }
})