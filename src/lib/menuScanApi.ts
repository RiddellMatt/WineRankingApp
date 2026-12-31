import type { ParsedMenuWine } from '../menuMatch'
import { buildAiScanInvokeBody } from './aiScanRequest'
import { accountAway } from './accountAway'
import { readFunctionError, wasNotAnswered } from './functionError'
import { invokeEdgeFunction } from './invokeEdgeFunction'

export class MenuScanError extends Error {
  code?: string
  /** Sent, and no answer came: the scan may have been counted (#957). */
  lost = false
  /** Answered, by something the app can't read as a list of wines: the scan was counted. `remaining`: the scans the server says are left. */
  unreadable?: { remaining?: number }

  constructor(message: string, code?: string) {
    super(message)
    this.name = 'MenuScanError'
    this.code = code
  }
}

export interface MenuScanResult {
  wines: ParsedMenuWine[]
  remaining: number
}

interface ScanMenuPayload {
  error?: string
  code?: string
  wines?: ParsedMenuWine[]
  remaining?: number
}

function parsePayload(data: unknown): ScanMenuPayload {
  if (data && typeof data === 'object') return data as ScanMenuPayload
  return {}
}

/** A wine list, or the bottles on a shop shelf. */
export type MenuScanMode = 'menu' | 'shelf'

export async function scanMenuWithAi(
  file: File,
  mode: MenuScanMode = 'menu',
  signal?: AbortSignal,
  /** This scan's own id, so it can be given back if it can't be shown (`scanReturns.ts`). */
  scanId?: string,
): Promise<MenuScanResult> {
  const body = await buildAiScanInvokeBody(file)
  if (signal?.aborted) throw new MenuScanError('Scan cancelled.', 'cancelled')
  const sent = !accountAway()
  const { data, error } = await invokeEdgeFunction<ScanMenuPayload>(
    'scan-menu',
    { ...body, mode, scanId },
    undefined,
    signal,
  )
  if (signal?.aborted) throw new MenuScanError('Scan cancelled.', 'cancelled')

  if (error) {
    const { message, code } = await readFunctionError(error, data)
    const failed = new MenuScanError(message, code)
    failed.lost = sent && wasNotAnswered(code)
    throw failed
  }

  const payload = parsePayload(data)
  if (payload.error) {
    throw new MenuScanError(payload.error, payload.code)
  }

  if (!Array.isArray(payload.wines)) {
    const failed = new MenuScanError('The answer has no list of wines.', 'unreadable')
    failed.unreadable = { remaining: typeof payload.remaining === 'number' ? payload.remaining : undefined }
    throw failed
  }

  return {
    wines: payload.wines,
    remaining: payload.remaining ?? 0,
  }
}
