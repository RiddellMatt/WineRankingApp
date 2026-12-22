export type ShareCardFormatId = 'instagram-post' | 'instagram-story' | 'tiktok' | 'square'

export interface ShareCardFormat {
  id: ShareCardFormatId
  /** Short label under the icon */
  label: string
  /** Aspect hint shown in UI */
  aspectLabel: string
  width: number
  height: number
  filenameSuffix: string
}

export type ShareDestinationId = 'ig-post' | 'ig-story' | 'tiktok' | 'messages' | 'more'

export interface ShareDestination {
  id: ShareDestinationId
  label: string
  formatId: ShareCardFormatId
}

/** Beli-style row: each option renders the right size, then opens the OS app picker. */
export const SHARE_DESTINATIONS: ShareDestination[] = [
  { id: 'ig-post', label: 'Instagram post', formatId: 'instagram-post' },
  { id: 'ig-story', label: 'Instagram story', formatId: 'instagram-story' },
  { id: 'tiktok', label: 'TikTok', formatId: 'tiktok' },
  { id: 'messages', label: 'Messages', formatId: 'instagram-post' },
  { id: 'more', label: 'More', formatId: 'square' },
]

export const SHARE_CARD_FORMATS: ShareCardFormat[] = [
  {
    id: 'instagram-post',
    label: 'Instagram post',
    aspectLabel: '4:5',
    width: 1080,
    height: 1350,
    filenameSuffix: 'ig-post',
  },
  {
    id: 'instagram-story',
    label: 'Instagram story',
    aspectLabel: '9:16',
    width: 1080,
    height: 1920,
    filenameSuffix: 'ig-story',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    aspectLabel: '9:16',
    width: 1080,
    height: 1920,
    filenameSuffix: 'tiktok',
  },
  {
    id: 'square',
    label: 'Square',
    aspectLabel: '1:1',
    width: 1080,
    height: 1080,
    filenameSuffix: 'square',
  },
]

export function shareCardFormatById(id: ShareCardFormatId): ShareCardFormat {
  return SHARE_CARD_FORMATS.find((f) => f.id === id) ?? SHARE_CARD_FORMATS[0]!
}

export interface ShareCardLayout {
  format: ShareCardFormat
  panelX: number
  panelW: number
  /** Least space above the panel and below the domain. */
  minMargin: number
  wordmarkW: number
  maxTasteRows: number
  /** Multiplier for type and spacing. */
  scale: number
}

/** The panel's height isn't here: it follows its content (shareWineCard.ts). */
export function layoutForShareFormat(id: ShareCardFormatId): ShareCardLayout {
  const format = shareCardFormatById(id)
  const panelX = 72
  const base = { format, panelX, panelW: format.width - panelX * 2 }

  switch (id) {
    case 'instagram-story':
    case 'tiktok':
      return { ...base, minMargin: 160, wordmarkW: 380, maxTasteRows: 4, scale: 1.1 }
    case 'square':
      return { ...base, minMargin: 40, wordmarkW: 310, maxTasteRows: 3, scale: 0.8 }
    case 'instagram-post':
    default:
      return { ...base, minMargin: 48, wordmarkW: 360, maxTasteRows: 4, scale: 1 }
  }
}
