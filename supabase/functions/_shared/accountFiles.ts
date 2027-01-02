import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

/** Folders are `{userId}/{file}`. Postgres rows cascade from auth.users; these objects do not. */
const BUCKETS = ['avatars', 'wine-photos', 'ai-scan-uploads', 'share-cards']

/**
 * Removes every file of an account, before the account itself is deleted: for
 * delete-account and for leftover guests. Throws at the first failure.
 *
 * It takes everything under `{userId}/`, including sub-folders: wine photos
 * live at `{userId}/{wineId}/{file}`. Storage lists one level at a time, and
 * a folder shows up as an entry with no id.
 *
 * `keep` has the files to leave, as '<bucket>/<path>' (#1138).
 */
export async function removeAccountFiles(admin: SupabaseClient, userId: string, keep: ReadonlySet<string> = new Set()): Promise<void> {
  for (const bucket of BUCKETS) await removeFolder(admin, bucket, userId, 0, keep)
}

const MAX_DEPTH = 4

async function removeFolder(
  admin: SupabaseClient,
  bucket: string,
  folder: string,
  depth: number,
  keep: ReadonlySet<string>,
): Promise<void> {
  const pageSize = 100
  /** Entries that stay, so they stay in the listing too: a kept file, or a folder with one in it. */
  let kept = 0
  const stays = (path: string, isFile: boolean) =>
    isFile ? keep.has(`${bucket}/${path}`) : [...keep].some((file) => file.startsWith(`${bucket}/${path}/`))
  for (;;) {
    const { data, error } = await admin.storage.from(bucket).list(folder, {
      limit: pageSize,
      offset: kept,
    })
    if (error) {
      if (error.message.toLowerCase().includes('bucket not found')) {
        console.warn(`account files: skip ${bucket}: ${error.message}`)
        return
      }
      throw error
    }

    const entries = (data ?? []).filter((entry) => entry.name && !entry.name.startsWith('.'))
    const files = entries.filter((entry) => entry.id).map((entry) => `${folder}/${entry.name}`).filter((path) => !stays(path, true))
    const folders = entries.filter((entry) => !entry.id).map((entry) => `${folder}/${entry.name}`)

    if (depth < MAX_DEPTH) {
      for (const sub of folders) await removeFolder(admin, bucket, sub, depth + 1, keep)
    }
    if (files.length > 0) {
      const { error: removeError } = await admin.storage.from(bucket).remove(files)
      if (removeError) throw removeError
    }
    // A full page means there may be more. Emptied folders drop out of the
    // next listing; stop if nothing on this page could be removed.
    if (entries.length < pageSize) return
    const staying = entries.filter((entry) => stays(`${folder}/${entry.name}`, Boolean(entry.id))).length
    kept += staying
    if (staying === 0 && files.length === 0 && (folders.length === 0 || depth >= MAX_DEPTH)) return
  }
}
