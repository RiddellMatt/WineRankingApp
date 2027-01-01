/** A photo taken before the form that reads it opened (#1016). */
export interface OneUsePhoto {
  /** Hands the photo over, once: whoever asks first uses it up, and only the form it was taken for gets it. */
  take: (userId: string | undefined) => File | null
}

export function oneUsePhoto(file: File, owner: string | undefined): OneUsePhoto {
  let left: File | null = file
  return {
    take(userId) {
      const taken = left
      left = null
      return userId === owner ? taken : null
    },
  }
}
