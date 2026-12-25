/** The latest load of the account's profile, as the screen shows it (#643). */
export interface ProfileRead {
  userId: string
  reading: boolean
  /** The load before this one, or this one if it has ended, brought no profile. */
  failed: boolean
}

/** What Edit profile says while it has no name: nothing yet, that the read failed, or that it is being tried again. */
export type NameLoad = 'waiting' | 'failed' | 'retrying'

/** A load starts. After one that failed for the same account it is a retry, so the failure stays on screen. */
export function startedRead(before: ProfileRead | null, userId: string): ProfileRead {
  return { userId, reading: true, failed: before?.userId === userId && before.failed }
}

/** `tapped`: Try again was tapped a moment ago, so it shows as working even if the answer was instant. */
export function nameLoad(read: ProfileRead | null, accountId: string | null, tapped = false): NameLoad {
  if (!read || read.userId !== accountId || !read.failed) return 'waiting'
  return read.reading || tapped ? 'retrying' : 'failed'
}
