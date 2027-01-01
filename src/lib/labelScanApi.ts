import type { ScanResult } from '../scanner'
import type { WineType } from '../types'
import { WINE_TYPES } from '../types'
import { buildAiScanInvokeBody } from './aiScanRequest'
import { accountAway } from './accountAway'
import { readFunctionError, wasNotAnswered } from './functionError'
import { invokeEdgeFunction } from './invokeEdgeFunction'

export class LabelScanError extends Error {
  code?: string
  /** Sent, and no answer came: the scan may have been counted (#957). */
  lost = false
  /** Answered, by something the app can't read as a label: the scan was counted. `remaining`: the scans the server says are left. */
  unreadable?: { remaining?: number }

  constructor(message: string, code?: string) {
    super(message)
    this.name = 'LabelScanError'
    this.code = code
  }
}

export const LABEL_SCAN_FIELDS = ['name', 'winery', 'vintage', 'varietal', 'region', 'type'] as const
export type LabelScanField = (typeof LABEL_SCAN_FIELDS)[number]

export interface AiLabelScan {
  name: string | null
  winery: string | null
  vintage: number | null
  varietal: string | null
  region: string | null
  type: WineType | null
  /** Fields the AI filled in but could not read clearly. */
  uncertain: LabelScanField[]
}

export function normalizeUncertainFields(raw: unknown): LabelScanField[] {
  if (!Array.isArray(raw)) return []
  const out: LabelScanField[] = []
  for (const item of raw) {
    const key = String(item ?? '').trim().toLowerCase()
    if ((LABEL_SCAN_FIELDS as readonly string[]).includes(key) && !out.includes(key as LabelScanField)) {
      out.push(key as LabelScanField)
    }
  }
  return out
}

const FIELD_WORDS: Record<LabelScanField, string> = {
  name: 'name',
  winery: 'winery',
  vintage: 'vintage',
  varietal: 'grape',
  region: 'region',
  type: 'type',
}

/**
 * The line under the scan button. With unsure fields it asks the person to
 * check them; otherwise it lists what was filled in.
 */
export function labelScanSummary(found: readonly string[], unsure: readonly LabelScanField[]): string {
  if (unsure.length > 0) {
    const words = unsure.map((field) => FIELD_WORDS[field])
    const list =
      words.length === 1
        ? words[0]
        : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
    return `We think this is right, but the label wasn't clear. Check the ${list}.`
  }
  return `Updated ${found.join(', ')} from AI label scan.`
}

export interface LabelScanResult {
  label: AiLabelScan
  remaining: number
}

interface ScanLabelPayload {
  error?: string
  code?: string
  label?: Partial<AiLabelScan>
  remaining?: number
}

function parsePayload(data: unknown): ScanLabelPayload {
  if (data && typeof data === 'object') return data as ScanLabelPayload
  return {}
}

function normalizeWineType(raw: unknown): WineType | null {
  const text = String(raw ?? '').trim()
  if ((WINE_TYPES as readonly string[]).includes(text)) {
    return text as WineType
  }
  return null
}

export function aiLabelToScanResult(label: AiLabelScan): ScanResult {
  return {
    name: label.name ?? undefined,
    winery: label.winery ?? undefined,
    vintage: label.vintage ?? undefined,
    varietal: label.varietal ?? undefined,
    region: label.region ?? undefined,
    type: label.type ?? undefined,
    rawText: '',
  }
}

/** `scanId`: this scan's own id, so it can be given back if it can't be shown (`scanReturns.ts`). */
export async function scanLabelWithAi(file: File, signal?: AbortSignal, scanId?: string, userId?: string): Promise<LabelScanResult> {
  const body = await buildAiScanInvokeBody(file, userId)
  if (signal?.aborted) throw new LabelScanError('Scan cancelled.', 'cancelled')
  const sent = !accountAway()
  const { data, error } = await invokeEdgeFunction<ScanLabelPayload>('scan-label', { ...body, scanId }, undefined, signal)
  if (signal?.aborted) throw new LabelScanError('Scan cancelled.', 'cancelled')

  if (error) {
    const { message, code } = await readFunctionError(error, data)
    const failed = new LabelScanError(message, code)
    failed.lost = sent && wasNotAnswered(code)
    throw failed
  }

  const payload = parsePayload(data)
  if (payload.error) {
    throw new LabelScanError(payload.error, payload.code)
  }

  const raw = payload.label
  if (!raw || typeof raw !== 'object') {
    const failed = new LabelScanError('The answer has no label.', 'unreadable')
    failed.unreadable = { remaining: typeof payload.remaining === 'number' ? payload.remaining : undefined }
    throw failed
  }
  return {
    label: {
      name: raw.name ?? null,
      winery: raw.winery ?? null,
      vintage: typeof raw.vintage === 'number' ? raw.vintage : null,
      varietal: raw.varietal ?? null,
      region: raw.region ?? null,
      type: normalizeWineType(raw.type),
      uncertain: normalizeUncertainFields(raw.uncertain),
    },
    remaining: payload.remaining ?? 0,
  }
}
