import { avatarColor, avatarInitial } from '../lib/avatar'

interface Props {
  displayName: string
  /** Only for the background color, never shown. */
  email?: string
  avatarUrl?: string | null
  /** Used for background color when no photo; defaults to email or display name. */
  seed?: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
  /** The name stands beside it, so a screen reader needn't say the initial too. */
  decorative?: boolean
}

export function Avatar({
  displayName,
  email,
  avatarUrl,
  seed,
  size = 'md',
  className = '',
  decorative = false,
}: Props) {
  const initial = avatarInitial(displayName)
  const colorSeed = seed || email || displayName || initial
  const color = avatarColor(colorSeed)
  const label = displayName.trim() || 'User'
  const classes = `avatar avatar-${size} ${className}`.trim()

  if (avatarUrl) {
    return (
      <span className={classes} title={label} aria-hidden={decorative || undefined}>
        <img className="avatar-img" src={avatarUrl} alt="" />
      </span>
    )
  }

  return (
    <span
      className={classes}
      style={{ background: color }}
      aria-hidden={decorative || !label || undefined}
      title={label}
    >
      {initial}
    </span>
  )
}
