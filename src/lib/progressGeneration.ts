import { STORAGE_PREFIX } from '../brand'

/** Every account's generation on this phone, by account id. */
export const PROGRESS_GENERATION_KEY = `${STORAGE_PREFIX}.progress-generation.v1`

/** True when the server reset marker is ahead of the copy stored on this device. */
export function progressGenerationIsNewer(server: number | null, local: number): boolean {
  return server != null && Number.isFinite(server) && server > local
}
