import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { publishableKey, secretKey } from '../_shared/keys.ts'
import { rankModelsForScan, saveVisionSamples } from '../_shared/geminiModelHealth.ts'
import { callGeminiVision, type VisionAttemptSample } from '../_shared/geminiVision.ts'
import { recordScanEvent } from '../_shared/scanMetrics.ts'
import { freeAiScansFor } from '../_shared/scanQuota.ts'
import {
  assertProAndScanQuota,
  reserveScan,
  scanIdFrom,
  ScanPreflightError,
  type ScanReservation,
} from '../_shared/scanPreflight.ts'
import { deleteScanUpload, ownScanUploadPath, resolveScanImageFromBody } from '../_shared/scanImage.ts'
import { captureServerError } from '../_shared/posthog.ts'
import { menuDetails, shelfDescription, type AiWine } from '../_shared/menuWines.ts'

const MONTHLY_LIMIT = 30
const MAX_IMAGE_CHARS = 6_000_000
const FUNCTION_NAME = 'scan-menu'

const MENU_PROMPT = `You extract wines from restaurant menu photos.

Return ONLY valid JSON matching this schema:
{"wines":[{"vintage":"2020 or NV","winery":"producer/winery name only","name":"wine or cuvée name only","price":"$45 or null","description":"optional menu blurb or null","varietal":"grape or null","region":"appellation or region or null","type":"one of the types below or null"}]}

Rules:
- Include every wine by the glass or bottle with a price when visible.
- vintage: use "NV" when non-vintage.
- winery: producer or winery ONLY — do not include the cuvée, grape, or appellation here.
- name: wine/cuvée name ONLY — do not repeat the producer; do not include vintage or price.
- If the menu shows "Producer, Wine Name", put them in separate winery and name fields.
- varietal: the grape printed with the wine or in the heading it sits under (e.g. a wine under "Chardonnay"). null if neither names one.
- region: the appellation or region printed with the wine or in the heading it sits under (e.g. "Sancerre", "Napa Valley"). null if neither names one.
- type: exactly one of Red, White, Rosé, Sparkling, Orange, Dessert, Fortified, or null. Use the section heading the wine sits under ("White Wines", "Reds", "Champagne"), or a grape, style or appellation printed with the wine that is only ever one type. What is printed with the wine wins over the heading. A heading that covers more than one type ("White & Rosé", "Half Bottles", "By the Glass") does not decide it. null when nothing on the menu says: never guess, and never use Red as a default.
- Section headings are never wines: do not return them, only use them for varietal, region and type.
- Ignore food dishes, cocktails, beer, and footer text.
- For two-column menus, read each column top-to-bottom; do not merge unrelated wines.
- If no wines found, return {"wines":[]}.`

/** A shop shelf: the same output as a menu, read from bottle labels and shelf tags. */
const SHELF_PROMPT = `You extract wines from a photo of bottles on a wine shop shelf.

Return ONLY valid JSON matching this schema:
{"wines":[{"vintage":"2020 or NV","winery":"producer/winery name only","name":"wine or cuvée name only","price":"$24.99 or null","varietal":"grape or null","region":"appellation or region or null","type":"Red"}]}

Rules:
- Include each different wine whose label you can read well enough to name the producer or the wine. List a wine once even if several bottles of it are shown.
- Skip bottles whose labels are too small, blurred or hidden to read. Never guess a wine you cannot read.
- price: the shelf tag price that belongs to that wine, only when the tag clearly sits under or next to it. Otherwise null.
- vintage: use "NV" when non-vintage or not visible.
- winery: producer, château, estate or brand ONLY.
- name: wine or cuvée name ONLY — do not repeat the producer; no vintage or price.
- varietal: primary grape if shown on the label or tag. null if not visible.
- region: appellation or region if shown (e.g. "Rioja", "Napa Valley"). null if not visible.
- type: exactly one of Red, White, Rosé, Sparkling, Orange, Dessert, Fortified. Infer from the grape, bottle or label when not explicit.
- Labels may be in any language; keep names in the original language with correct accents.
- Ignore spirits, beer, signs and promotional cards.
- If no wines are readable, return {"wines":[]}.`

function parseJsonFromModel(text: string): { wines?: AiWine[] } {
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

  throw new Error('Could not parse menu results.')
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
    winesCount?: number
    errorCode?: string
  } = {}

  async function flushMetrics(status: 'success' | 'no_data' | 'error') {
    if (!admin || !userId) return
    await recordScanEvent(admin, {
      userId,
      scanType: 'menu',
      status,
      model: metrics.model,
      fallbackAttempts: metrics.fallbackAttempts,
      durationMsTotal: Date.now() - requestStarted,
      durationMsPreflight: metrics.durationMsPreflight,
      durationMsImage: metrics.durationMsImage,
      durationMsGemini: metrics.durationMsGemini,
      imageBytes: metrics.imageBytes,
      winesCount: metrics.winesCount,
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
      return jsonResponse({ error: 'Menu scan is not configured yet.', code: 'not_configured' }, 503)
    }

    const shelf = body?.mode === 'shelf'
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
          'menu_scan_usage',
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
        'menu_scan_usage',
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
              error: `You've used your free AI scans. Decanti Pro includes ${MONTHLY_LIMIT} menu and shelf scans a month.`,
              code: 'pro_required',
              remaining: 0,
            },
            403,
          )
        }
        return jsonResponse(
          {
            error: `You've used all ${MONTHLY_LIMIT} AI menu and shelf scans this month.`,
            code: 'quota_exceeded',
            remaining: 0,
          },
          429,
        )
      }
      await flushMetrics('error')
      console.error('scan-menu: bad request', e)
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
      vision = await callGeminiVision(geminiKey, mimeType, imageBase64, shelf ? SHELF_PROMPT : MENU_PROMPT, req.signal, {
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
      console.error('scan-menu: vision request failed', e)
      await captureServerError('scan-menu', e, { step: 'gemini' })
      return jsonResponse(
        { error: 'The scan service is busy. Try again in a moment.', code: 'upstream_error' },
        502,
      )
    } finally {
      await saveVisionSamples(admin, attemptSamples)
    }

    let parsed: { wines?: AiWine[] }
    try {
      parsed = parseJsonFromModel(vision.text)
    } catch {
      await reservation?.release()
      metrics.errorCode = 'parse_failed'
      await flushMetrics('error')
      return jsonResponse({ error: "Couldn't read that photo. Try again.", code: 'scan_failed' }, 502)
    }

    const wines = (parsed.wines ?? [])
      .map((w) => {
        const name = String(w.name ?? '').trim()
        const winery = String(w.winery ?? '').trim()
        return {
          vintage: String(w.vintage ?? 'NV').trim() || 'NV',
          winery,
          name,
          price: w.price != null && String(w.price).trim() ? String(w.price).trim() : null,
          // Left out when there is none: builds up to 131 fail the whole scan on a null (#932).
          description: shelf
            ? (shelfDescription(w) ?? undefined)
            : w.description != null && String(w.description).trim()
              ? String(w.description).trim()
              : undefined,
          // The shelf's are in its description, which is what the app reads for a shelf.
          ...(shelf ? {} : menuDetails(w)),
        }
      })
      .filter((w) => w.name.length >= 2 || w.winery.length >= 2)
      .map((w) => (w.name.length >= 2 ? w : { ...w, name: w.winery, winery: '' }))

    metrics.winesCount = wines.length
    const status = wines.length === 0 ? 'no_data' : 'success'
    if (wines.length === 0) {
      metrics.errorCode = 'no_wines'
    }

    if (req.signal.aborted) {
      await reservation?.release()
      metrics.errorCode = 'client_aborted'
      await flushMetrics('error')
      return new Response(null, { status: 499 })
    }

    // A photo with no wines found does not use up a scan.
    if (wines.length === 0) {
      await reservation?.release()
    }

    const remaining = Math.max(0, quotaLimit - quotaCount - (wines.length > 0 ? 1 : 0))
    await flushMetrics(status)

    return jsonResponse({ wines, remaining })
  } catch (e) {
    await reservation?.release()
    metrics.errorCode = 'unexpected'
    await flushMetrics('error')
    console.error('scan-menu: unexpected error', e)
    await captureServerError('scan-menu', e)
    return jsonResponse({ error: 'Something went wrong. Try again in a moment.', code: 'server_error' }, 500)
  } finally {
    if (admin) await deleteScanUpload(admin, cleanupPath)
  }
})