import { prepareImageForAiScan } from './aiScanImage'
import { accountAway } from './accountAway'
import { aiScanConsent } from './aiScanConsent'
import { getSupabase } from './supabase'

const SCAN_BUCKET = 'ai-scan-uploads'

export type AiScanInvokeBody = {
  mimeType: string
  imageBase64?: string
  storagePath?: string
}

/** `takenBy`: who the scan was started for, when the screen knows it. Prefer Storage upload (tiny JSON body); fall back to inline base64 when bucket is unavailable. */
export async function buildAiScanInvokeBody(file: File, takenBy?: string): Promise<AiScanInvokeBody> {
  const { base64, mimeType, blob } = await prepareImageForAiScan(file)
  // Nothing can be sent; the function call after this says so. No photo goes with it.
  if (accountAway()) return { mimeType }
  const supabase = getSupabase()
  // The session on this phone: its account is the one the scan request is sent as.
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const userId = session?.user?.id

  // The screens ask first. This is the last stop before a photo leaves the phone,
  // for whoever is signed in by now. Nobody known to have said yes: nothing goes (#616).
  if (!userId || aiScanConsent(userId) !== 'allowed') throw new Error('AI scan is not allowed for this account.')

  if (takenBy && takenBy !== userId) throw new Error('This photo belongs to another scan.')

  const storagePath = `${userId}/${crypto.randomUUID()}.jpg`
  const { error: uploadError } = await supabase.storage.from(SCAN_BUCKET).upload(storagePath, blob, {
    contentType: mimeType,
    upsert: false,
  })

  if (!uploadError) {
    return { mimeType, storagePath }
  }

  // Bucket missing or policy not applied yet — inline body (heavily compressed).
  console.warn('[ai-scan] Storage upload failed, using inline image body:', uploadError.message)
  return { mimeType, imageBase64: base64 }
}
