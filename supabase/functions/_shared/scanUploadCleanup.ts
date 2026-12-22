import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { SCAN_BUCKET } from './scanImage.ts'

/** Scans finish in seconds, so a day-old upload is always a leftover. */
export const SCAN_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000
const PAGE = 100
/** Object names top out at 1024 bytes, so no real file is deeper; stops a listing that loops. */
const MAX_DEPTH = 512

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
 * Deletes scan photos older than a day, wherever they are in the bucket. The
 * app uploads to `{userId}/{file}`, but files at the root or in deeper folders
 * go too. Storage lists a folder as an entry with no id. One folder failing
 * doesn't stop the others.
 */
export async function cleanScanUploads(
  admin: SupabaseClient,
  now = Date.now(),
): Promise<ScanUploadCleanupResult> {
  const result: ScanUploadCleanupResult = { checked: 0, deleted: 0, errors: [] }
  // Folders still to visit, starting at the bucket root. Grows while it's walked.
  const folders = [{ path: '', depth: 0 }]

  for (const { path, depth } of folders) {
    try {
      const entries = await listAll(admin, path)
      const full = (name: string) => (path ? `${path}/${name}` : name)
      if (depth < MAX_DEPTH) {
        for (const entry of entries) {
          if (!entry.id) folders.push({ path: full(entry.name), depth: depth + 1 })
        }
      }
      const files = entries.filter((entry) => entry.id)
      result.checked += files.length
      const old = files
        .filter((file) => now - Date.parse(file.created_at ?? '') > SCAN_UPLOAD_MAX_AGE_MS)
        .map((file) => full(file.name))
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
