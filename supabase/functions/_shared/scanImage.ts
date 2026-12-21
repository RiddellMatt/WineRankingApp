import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

export const SCAN_BUCKET = 'ai-scan-uploads'

/**
 * The upload path if it's a file directly in the caller's own folder (the
 * shape the app writes), otherwise undefined. The functions read and delete
 * with the service role, so `{userId}/../someone-else/x.jpg` must not pass.
 */
export function ownScanUploadPath(userId: string, storagePath: unknown): string | undefined {
  if (typeof storagePath !== 'string') return undefined
  const [folder, file, ...rest] = storagePath.split('/')
  if (folder !== userId || !file || rest.length > 0) return undefined
  return /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(file) ? storagePath : undefined
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

export async function resolveScanImageFromBody(
  admin: SupabaseClient,
  userId: string,
  body: { imageBase64?: string; storagePath?: string; mimeType?: string },
): Promise<{ imageBase64: string; mimeType: string }> {
  const mimeType = String(body.mimeType ?? 'image/jpeg')

  if (body.storagePath) {
    const storagePath = ownScanUploadPath(userId, body.storagePath)
    if (!storagePath) throw new Error('Invalid upload path.')
    const { data, error } = await admin.storage.from(SCAN_BUCKET).download(storagePath)
    if (error || !data) {
      throw new Error('Could not read uploaded photo. Try again.')
    }
    const bytes = new Uint8Array(await data.arrayBuffer())
    return {
      imageBase64: bytesToBase64(bytes),
      mimeType,
    }
  }

  const imageBase64 = String(body.imageBase64 ?? '')
  if (!imageBase64) {
    throw new Error('Image is missing.')
  }
  return { imageBase64, mimeType }
}

/** Never throws: a failed delete must not cost the person their scan. The daily job retries it. */
export async function deleteScanUpload(admin: SupabaseClient, path: string | undefined): Promise<void> {
  if (!path) return
  try {
    const { error } = await admin.storage.from(SCAN_BUCKET).remove([path])
    if (error) console.error('scan upload: delete failed', error.message)
  } catch (e) {
    console.error('scan upload: delete failed', e)
  }
}
