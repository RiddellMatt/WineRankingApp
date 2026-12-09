/** First letter shown in avatar circles when no photo is set. */
export function avatarInitial(displayName: string, email?: string): string {
  const source = displayName.trim() || email?.split('@')[0] || '?'
  return source.charAt(0).toUpperCase()
}

/** Stable hue (0–359) from a user id or name so avatars are visually distinct. */
export function avatarHue(seed: string): number {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = seed.charCodeAt(i) + ((hash << 5) - hash)
  }
  return Math.abs(hash) % 360
}

/**
 * Fills for photo-less avatars: muted tones picked to sit with burgundy and
 * terracotta, each keeping white initials above 5.5:1 contrast.
 */
export const AVATAR_COLORS = [
  '#8a2e44', // burgundy
  '#6a3d6e', // plum
  '#3f5573', // slate
  '#2f6363', // teal
  '#5f6332', // olive
  '#8a5a1f', // amber
  '#9a4630', // rust
  '#7d4a5c', // mauve
] as const

/** Stable palette color from a user id or name. */
export function avatarColor(seed: string): string {
  return AVATAR_COLORS[avatarHue(seed) % AVATAR_COLORS.length]
}
