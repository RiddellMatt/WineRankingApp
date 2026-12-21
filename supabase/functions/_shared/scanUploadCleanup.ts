import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { SCAN_BUCKET } from './scanImage.ts'

/** Scans finish in seconds, so a day-old upload is always a leftover. */
export const SCAN_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000
const PAGE = 100

type Entry = { id: string | null; name: string; created_at: string | null }

export interface ScanUploadCleanupResult {
  checked: number
  deleted: number
  /** One message per folder that couldn't be listed or emptied. */
  errors: string[]
}

/** Everything directly under `folder`, across pages. Read in full before deleting, so offsets don't shift. */
async function listAll(admin: SupabaseClient, folder: string): Promise<Entry[]> {
  const entries: Entry[] = []
  for (;;) {
    const { data, error } = await admin.storage.from(SCAN_BUCKET).list(folder, {
      limit: PAGE,
      offset: entries.length,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw error
    entries.push(...((data ?? []) as Entry[]))
    if ((data ?? []).length < PAGE) return entries
  }
}

/**
 * Deletes scan photos older than a day. Uploads live at `{userId}/{file}`,
 * and Storage lists a folder as an entry with no id. One folder failing
 * doesn't stop the others.
 */
export async function cleanScanUploads(
  admin: SupabaseClient,
  now = Date.now(),
): Promise<ScanUploadCleanupResult> {
  const result: ScanUploadCleanupResult = { checked: 0, deleted: 0, errors: [] }
  const folders = (await listAll(admin, '')).filter((entry) => !entry.id)

  for (const folder of folders) {
    try {
      const files = (await listAll(admin, folder.name)).filter((entry) => entry.id)
      result.checked += files.length
      const old = files
        .filter((file) => now - Date.parse(file.created_at ?? '') > SCAN_UPLOAD_MAX_AGE_MS)
        .map((file) => `${folder.name}/${file.name}`)
      for (let i = 0; i < old.length; i += PAGE) {
        const { data, error } = await admin.storage.from(SCAN_BUCKET).remove(old.slice(i, i + PAGE))
        if (error) throw error
        result.deleted += data?.length ?? 0
      }
    } catch (e) {
      result.errors.push(String((e as Error)?.message ?? e))
    }
  }
  return result
}
