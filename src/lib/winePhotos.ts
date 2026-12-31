import { resizeImageFile } from './imageResize'
import { cancelledBy, getSupabase } from './supabase'
import { photoWaitMs, stopIfCancelled, TIDY_WAIT_MS, withTimeLimit, type WaitAgain } from './timeLimit'
import { MAX_WINE_PHOTOS, normalizeWinePhotos } from './wineMoments'
import type { Wine } from '../types'

export const WINE_PHOTO_BUCKET = 'wine-photos'

const PUBLIC_MARKER = `/storage/v1/object/public/${WINE_PHOTO_BUCKET}/`

/** Keeps the status: a busy photo store must read as busy, not as a refusal (#452). */
function photoSetupError(error: { message: string; status?: number; statusCode?: string }): Error {
  const msg = error.message.toLowerCase()
  if (msg.includes('bucket not found') || msg.includes('row-level security')) {
    return new Error('Photo upload is not available yet.')
  }
  const { status, statusCode } = error
  return Object.assign(new Error(error.message), { status, statusCode })
}

export async function fileToWinePhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a photo.')
  }
  const resized = await resizeImageFile(file, 1280, 0.72)
  return await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not read that photo.'))
    }
    reader.onerror = () => reject(new Error('Could not read that photo.'))
    reader.readAsDataURL(resized)
  })
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  const header = comma >= 0 ? dataUrl.slice(0, comma) : ''
  const data = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  const mime = /data:(.*?);/.exec(header)?.[1] || 'image/jpeg'
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

function storagePathFromPublicUrl(url: string): string | null {
  const index = url.indexOf(PUBLIC_MARKER)
  if (index < 0) return null
  const path = url.slice(index + PUBLIC_MARKER.length).split('?')[0]
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

async function uploadDataUrl(userId: string, wineId: string, dataUrl: string, signal?: AbortSignal): Promise<string> {
  const supabase = getSupabase()
  const path = `${userId}/${wineId}/${crypto.randomUUID()}.jpg`
  const { error } = await cancelledBy(signal, path, () =>
    supabase.storage.from(WINE_PHOTO_BUCKET).upload(path, dataUrlToBlob(dataUrl), {
      contentType: 'image/jpeg',
      upsert: false,
    }),
  )
  if (error) throw photoSetupError(error)
  const { data } = supabase.storage.from(WINE_PHOTO_BUCKET).getPublicUrl(path)
  return data.publicUrl
}

const PHOTO_PATH = /^([0-9a-f-]{36})\/[0-9a-f-]{36}\/([0-9a-f-]{36}\.jpg)$/

/** The folder and file name of a photo in our own store. Null for anything else. */
function storedPhoto(url: string): { path: string; folder: string; file: string } | null {
  const path = storagePathFromPublicUrl(url)
  const [, folder, file] = PHOTO_PATH.exec(path ?? '') ?? []
  return path && folder && file && url === publicUrl(path) ? { path, folder, file } : null
}

const publicUrl = (path: string) => getSupabase().storage.from(WINE_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl

/** Where this account's own copy of a photo in someone else's folder goes, under the same name (#947). Null: it is no such photo. */
export function ownCopyOf(userId: string, wineId: string, url: string): { path: string; url: string } | null {
  if (!url.startsWith('https:') && !url.startsWith('http:')) return null
  const photo = storedPhoto(url)
  if (!photo || photo.folder === userId) return null
  const path = `${userId}/${wineId}/${photo.file}`
  return { path, url: publicUrl(path) }
}

/** Removes what the wine no longer uses, and returns its photos: in place of one from another folder, the copy made of it (#947). */
async function removeDroppedPhotos(userId: string, wineId: string, photos: string[], signals: (AbortSignal | undefined)[]): Promise<string[]> {
  const folder = `${userId}/${wineId}`
  const { data, error } = await getSupabase().storage.from(WINE_PHOTO_BUCKET).list(folder)
  if (error || !data?.length) return photos
  const there = new Set(data.map((file) => `${folder}/${file.name}`))
  const kept = [...new Set(photos.map((photo) => {
    const own = ownCopyOf(userId, wineId, photo)
    return own && there.has(own.path) ? own.url : photo
  }))]
  const keptPaths = new Set(
    kept.map(storagePathFromPublicUrl).filter((path): path is string => path?.startsWith(`${folder}/`) ?? false),
  )
  const drop = data
    .filter((file) => file.name && !keptPaths.has(`${folder}/${file.name}`))
    .map((file) => `${folder}/${file.name}`)
  if (drop.length === 0) return kept
  // Once this is given up, a later send may have added photos since the list was asked for.
  signals.forEach(stopIfCancelled)
  await getSupabase().storage.from(WINE_PHOTO_BUCKET).remove(drop)
  return kept
}

/** Upload new data-URL photos and drop storage files the card no longer uses. */
export async function persistWinePhotos(userId: string, wine: Wine, signal?: AbortSignal, waitAgain?: WaitAgain): Promise<Wine> {
  const photos = normalizeWinePhotos(wine.photos).slice(0, MAX_WINE_PHOTOS)
  let next: string[] = []
  for (const photo of photos) {
    if (photo.startsWith('data:')) {
      stopIfCancelled(signal)
      waitAgain?.(photoWaitMs(photo))
      next.push(await uploadDataUrl(userId, wine.id, photo, signal))
    } else {
      next.push(photo)
    }
  }
  waitAgain?.()
  try {
    next = await withTimeLimit(TIDY_WAIT_MS, (tidying) => removeDroppedPhotos(userId, wine.id, next, [signal, tidying]))
    waitAgain?.()
  } catch {
    // A leftover file, or a photo store that says nothing, should not block saving the bottle.
  }
  return { ...wine, photos: next }
}

export async function removeWinePhotoFolder(userId: string, wineId: string, signal?: AbortSignal): Promise<void> {
  const folder = `${userId}/${wineId}`
  const { data, error } = await getSupabase().storage.from(WINE_PHOTO_BUCKET).list(folder)
  if (error || !data?.length) return
  const paths = data.filter((file) => file.name).map((file) => `${folder}/${file.name}`)
  if (paths.length === 0) return
  // The wine may have been added again since this list was asked for, with its photos.
  stopIfCancelled(signal)
  await getSupabase().storage.from(WINE_PHOTO_BUCKET).remove(paths)
}
