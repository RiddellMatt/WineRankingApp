import interCss from '@fontsource-variable/inter/wght.css?raw'
import jakartaCss from '@fontsource-variable/plus-jakarta-sans/wght.css?raw'
import { APP_NAME } from '../brand'

/**
 * The wordmark and fonts for the exported share cards. A canvas doesn't wait for
 * web fonts or images, so everything a card draws is loaded here first. The font
 * files are the app's own, registered under names only the cards use: the app's
 * CSS fonts can't be asked for again once a request failed or hung.
 */

/** Longest wait before a card is drawn with what has arrived. */
export const CARD_ASSET_WAIT_MS = 3000

const WORDMARK_SRC = `${import.meta.env.BASE_URL}brand/wordmark-red.png`
/** Height over width of public/brand/wordmark-red.png. */
const WORDMARK_RATIO = 762 / 1823
/** Where the letters stand in the wordmark, from its top. The foot of the glass hangs below. */
const WORDMARK_BASELINE = 0.52

type CardFont = 'display' | 'text'
const FAMILY: Record<CardFont, string> = { display: 'Decanti Card Display', text: 'Decanti Card Text' }

const FONT_URLS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(
      [
        '../../node_modules/@fontsource-variable/inter/files/inter-*-wght-normal.woff2',
        '../../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-*-wght-normal.woff2',
      ],
      { eager: true, query: '?url', import: 'default' },
    ),
  ).map(([path, url]) => [path.split('/').pop()!, url]),
)

export interface CardFontFile {
  family: string
  file: string
  url: string
  weight: string
  unicodeRange: string
}

/** One entry per @font-face, so the files and their character ranges always match the app's. */
function readFontFaces(css: string, family: string): CardFontFile[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, rule]) => {
    const file = /files\/([\w-]+\.woff2)/.exec(rule!)![1]!
    return {
      family,
      file,
      url: FONT_URLS[file]!,
      weight: /font-weight:\s*([^;]+);/.exec(rule!)![1]!,
      unicodeRange: /unicode-range:\s*([^;]+);/.exec(rule!)![1]!,
    }
  })
}

const FONT_FILES = [...readFontFaces(jakartaCss, FAMILY.display), ...readFontFaces(interCss, FAMILY.text)]

function covers(unicodeRange: string, codePoints: number[]): boolean {
  return unicodeRange.split(',').some((part) => {
    const [from, to = from] = part.trim().slice(2).split('-')
    const low = parseInt(from!, 16)
    const high = parseInt(to!, 16)
    return codePoints.some((code) => code >= low && code <= high)
  })
}

/** The font files needed to draw this text. Accented names use a separate file. */
export function cardFontFilesFor(text: string): CardFontFile[] {
  const codePoints = [...new Set(`Aa…${text}`)].map((char) => char.codePointAt(0)!)
  return FONT_FILES.filter((font) => covers(font.unicodeRange, codePoints))
}

/** A canvas font in one of the app's two faces. Without it, the system sans, never a serif. */
export function cardFont(face: CardFont, weight: number, px: number): string {
  return `${weight} ${px}px "${FAMILY[face]}", system-ui, sans-serif`
}

// Only what loaded is kept, so a failure is tried again on the next card.
const loadedFonts = new Set<string>()
let loadedWordmark: HTMLImageElement | null = null

async function fetchAsset(url: string, signal: AbortSignal): Promise<Response> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response
}

async function loadFont(font: CardFontFile, signal: AbortSignal): Promise<void> {
  if (loadedFonts.has(font.file)) return
  const data = await (await fetchAsset(font.url, signal)).arrayBuffer()
  const face = new FontFace(font.family, data, { weight: font.weight, unicodeRange: font.unicodeRange })
  await face.load()
  if (loadedFonts.has(font.file)) return
  document.fonts.add(face)
  loadedFonts.add(font.file)
}

async function loadWordmark(signal: AbortSignal): Promise<void> {
  if (loadedWordmark) return
  const url = URL.createObjectURL(await (await fetchAsset(WORDMARK_SRC, signal)).blob())
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    loadedWordmark = image
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Loads the wordmark and the fonts for `text`, everything the card will say.
 * Never rejects and never takes much longer than CARD_ASSET_WAIT_MS: a card
 * without a font or the wordmark is better than no card.
 */
export async function loadShareCardAssets(text: string): Promise<void> {
  const request = new AbortController()
  const timer = setTimeout(() => request.abort(), CARD_ASSET_WAIT_MS)
  const wanted = [
    loadWordmark(request.signal),
    ...cardFontFilesFor(text).map((font) => loadFont(font, request.signal)),
  ]
  for (const result of await Promise.allSettled(wanted)) {
    if (result.status === 'rejected') console.warn('Share card: drawing without a font or the wordmark.', result.reason)
  }
  clearTimeout(timer)
}

export function wordmarkHeight(width: number): number {
  return Math.round(width * WORDMARK_RATIO)
}

/** Draws the wordmark, or the name in the heading font if the image never arrived. Returns the letters' baseline. */
export function drawWordmark(
  ctx: CanvasRenderingContext2D,
  x: number,
  top: number,
  width: number,
  textColor: string,
): number {
  const baseline = Math.round(top + wordmarkHeight(width) * WORDMARK_BASELINE)
  if (loadedWordmark) {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(loadedWordmark, x, top, width, wordmarkHeight(width))
  } else {
    ctx.font = cardFont('display', 700, Math.round(width * 0.24))
    ctx.fillStyle = textColor
    ctx.fillText(APP_NAME, x, baseline)
  }
  return baseline
}
