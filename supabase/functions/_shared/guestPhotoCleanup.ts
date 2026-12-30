import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const BUCKET = 'wine-photos'
const FILES = 100
/** What guest_photo_cleanup looks at in one call (20270112_guest_photo_moves.sql). */
const MOVES = 50

export interface GuestPhotoCleanupResult {
  removed: number
  /** Guests who were saved or used again: their photos stay. */
  kept: number
  /** One message per call that failed. What it left is tried again the next day. */
  errors: string[]
}

/**
 * Removes the photo files left in the folders of guests whose wines went to
 * another account (#947). The database decides which: everything it guards
 * against is in guest_photo_cleanup. `account` limits it to what one account
 * took over. At most `rounds` calls of 100 files. Never throws.
 */
export async function cleanGuestPhotos(admin: SupabaseClient, rounds: number, account?: string): Promise<GuestPhotoCleanupResult> {
  const result: GuestPhotoCleanupResult = { removed: 0, kept: 0, errors: [] }
  for (let round = 0; round < rounds; round++) {
    try {
      const { data, error } = await admin.rpc('guest_photo_cleanup', { for_account: account ?? null, max_files: FILES })
      // The migration isn't applied: there is nothing to do.
      if (error?.code === 'PGRST202') return result
      if (error) throw error
      const { files, moves, kept } = data as { files: string[]; moves: number; kept: number }
      result.kept += kept
      if (files.length > 0) {
        const { data: gone, error: removeError } = await admin.storage.from(BUCKET).remove(files)
        if (removeError) throw removeError
        result.removed += gone?.length ?? 0
      }
      if (files.length < FILES && moves < MOVES) return result
    } catch (e) {
      result.errors.push(String((e as Error)?.message ?? e))
      // The database itself failing won't be better a moment later.
      if (result.errors.length > 1) return result
    }
  }
  return result
}
