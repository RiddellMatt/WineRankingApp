import { cancelledBy, getSupabase } from './supabase'
import { bytesWaitMs, SAVE_WAIT_MS, withTimeLimit } from './timeLimit'
import { WINE_PHOTO_BUCKET } from './winePhotos'

/** What `movedPhotos.ts` asks of the server. Everything throws when there is no answer, or a refusal. */
export interface MovedPhotosApi {
  /** Null when someone else is signed in by now, or the guest is none any more. */
  requestTicket(guest: string): Promise<string | null>
  /** False: the ticket is no use. Null: someone else is signed in by now. */
  handIn(account: string, ticket: string): Promise<boolean | null>
  finish(account: string, ticket: string): Promise<boolean | null>
  download(url: string): Promise<Blob | 'gone'>
  /** `there`: this photo was copied before. */
  upload(path: string, photo: Blob): Promise<'uploaded' | 'there'>
  remove(path: string): Promise<void>
  /** The wine's photos as the account has them, or null without the wine. */
  storedPhotos(userId: string, wineId: string): Promise<string[] | null>
  /** Changes the photos and nothing else, and only if they are still `before`. */
  replacePhotos(userId: string, wineId: string, before: string[], after: string[]): Promise<boolean>
}

/** For a download, whose size isn't known: a photo of 400 kB on the slowest connection. */
const DOWNLOAD_WAIT_MS = bytesWaitMs(400_000)

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await withTimeLimit(SAVE_WAIT_MS, async (signal) => getSupabase().rpc(name, args).abortSignal(signal))
  if (error) throw Object.assign(error, { status })
  return data as T
}

/** A list as Postgres writes it. Addresses hold no quote or backslash; escaped all the same. */
const pgList = (urls: string[]) => `{${urls.map((url) => `"${url.replace(/[\\"]/g, '\\$&')}"`).join(',')}}`

export const movedPhotosApi: MovedPhotosApi = {
  requestTicket: (guest) => call('request_guest_move_ticket', { for_guest: guest }),
  handIn: (account, ticket) => call('hand_in_guest_move', { for_account: account, ticket }),
  finish: (account, ticket) => call('finish_guest_move', { for_account: account, ticket }),

  // As the photo on the screen is loaded: without anybody's sign-in.
  download: (url) =>
    withTimeLimit(DOWNLOAD_WAIT_MS, async (signal) => {
      const response = await fetch(url, { signal })
      if (!response.ok) {
        const said = (await response.json().catch(() => null)) as { statusCode?: string; error?: string } | null
        // The photo store says 400 and names the real status. Anyone else's 404 doesn't say the photo is gone.
        if (said?.error === 'not_found' && Number(said.statusCode) === 404) return 'gone'
        throw Object.assign(new Error('Photo not loaded'), { status: response.status, statusCode: said?.statusCode })
      }
      const photo = await response.blob()
      // A Wi-Fi sign-in page answers 200 as well.
      if (photo.size === 0 || !photo.type.startsWith('image/')) throw new TypeError('Failed to fetch')
      return photo
    }),

  upload: (path, photo) =>
    withTimeLimit(bytesWaitMs(photo.size), async (signal) => {
      const { error } = await cancelledBy(signal, path, () =>
        getSupabase().storage.from(WINE_PHOTO_BUCKET).upload(path, photo, { contentType: 'image/jpeg', upsert: false }),
      )
      if (!error) return 'uploaded'
      const { status, statusCode } = error as { status?: number; statusCode?: string }
      if (status === 409 || Number(statusCode) === 409) return 'there'
      throw Object.assign(new Error(error.message), { status, statusCode })
    }),

  remove: async (path) => {
    await withTimeLimit(SAVE_WAIT_MS, () => getSupabase().storage.from(WINE_PHOTO_BUCKET).remove([path]))
  },

  storedPhotos: (userId, wineId) =>
    withTimeLimit(SAVE_WAIT_MS, async (signal) => {
      const { data, error, status } = await getSupabase().from('wines').select('photo_urls').eq('user_id', userId).eq('id', wineId).abortSignal(signal)
      if (error) throw Object.assign(error, { status })
      return (data as { photo_urls: string[] | null }[]).map((row) => row.photo_urls ?? [])[0] ?? null
    }),

  replacePhotos: (userId, wineId, before, after) =>
    withTimeLimit(SAVE_WAIT_MS, async (signal) => {
      const { data, error, status } = await getSupabase()
        .from('wines').update({ photo_urls: after }).eq('user_id', userId).eq('id', wineId).eq('photo_urls', pgList(before)).select('id').abortSignal(signal)
      if (error) throw Object.assign(error, { status })
      return data.length > 0
    }),
}
