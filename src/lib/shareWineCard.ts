import { APP_TAGLINE } from '../brand'
import { cardFont, drawWordmark, loadShareCardAssets, wordmarkHeight } from './shareCardAssets'
import {
  layoutForShareFormat,
  type ShareCardLayout,
  type ShareCardFormatId,
  shareCardFormatById,
} from './shareCardFormats'
import { hasTaste, lookupTaste } from '../tasteData'
import { TASTE_AXES, type Wine, type WineDraft } from '../types'
import { SCORE_MAX, SCORE_STOPS, formatScoreOutOf, scoreRgb } from './scoreScale'

/** Printed on the card. Instagram drops caption links, so the domain has to be in the image. */
export const SHARE_CARD_FOOTER = 'decantiwine.com'

export interface ShareWineCardInput {
  /** A menu pick can have no known type: the card then leaves it out. */
  wine: WineDraft
  score: number
  /** e.g. "From Alex's cellar" — shown under the wine details. */
  attribution?: string
  /** Replaces the "/10" label. Menu matches use "85 match". */
  scoreLabel?: string
  /** Bar scale. Wine scores are out of 10. Menu matches are out of 100. */
  scoreMax?: number
}

/** Card colors; the year-in-wine card uses them too. */
export const COLORS = {
  bgTop: '#1c0e14',
  bgBottom: '#12080c',
  surface: '#26141c',
  border: '#4a2834',
  text: '#f7eef1',
  textMuted: '#c4a8b0',
  gold: '#e8b04b',
  goldSoft: '#f4d58d',
  accent: '#c41e3a',
}

/** Splits a word that is wider than the line on its own. */
function breakWord(ctx: CanvasRenderingContext2D, word: string, maxWidth: number): string[] {
  const parts = ['']
  for (const char of word) {
    const next = parts[parts.length - 1]! + char
    if (next.length > char.length && ctx.measureText(next).width > maxWidth) parts.push(char)
    else parts[parts.length - 1] = next
  }
  return parts
}

/** Cuts at a word, or inside it when it is the only one, to fit the ending. */
function endWith(ctx: CanvasRenderingContext2D, line: string, ending: string, maxWidth: number): string {
  const cut = (text: string) => text.replace(/[\s,.;:·-]+$/, '') + ending
  const fits = (text: string) => ctx.measureText(cut(text)).width <= maxWidth
  let words = line
  while (words.includes(' ') && !fits(words)) words = words.slice(0, words.lastIndexOf(' '))
  const chars = [...words]
  while (chars.length > 1 && !fits(chars.join(''))) chars.pop()
  return cut(chars.join(''))
}

/**
 * Wraps in the current font. Past `maxLines` the text is cut and ends in `cutEnding`.
 * `keep` follows the text and is never cut: a wine's vintage stays after the "…".
 */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = Infinity,
  cutEnding = '…',
  keep = '',
): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of `${text} ${keep}`.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= maxWidth) {
      line = next
      continue
    }
    if (line) lines.push(line)
    const parts = breakWord(ctx, word, maxWidth)
    line = parts.pop()!
    lines.push(...parts)
  }
  if (line) lines.push(line)
  if (lines.length <= maxLines) return lines
  const body = keep ? wrapText(ctx, text, maxWidth) : lines
  const ending = keep ? `${cutEnding} ${keep}` : cutEnding
  return body.slice(0, maxLines).map((l, i) => (i === maxLines - 1 ? endWith(ctx, l, ending, maxWidth) : l))
}

function drawScoreBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  score: number,
  scoreMax: number,
) {
  const radius = height / 2
  ctx.save()
  ctx.beginPath()
  roundRect(ctx, x, y, width, height, radius)
  ctx.clip()
  const gradient = ctx.createLinearGradient(x, y, x + width, y)
  for (const stop of SCORE_STOPS) {
    const rgb = scoreRgb(stop.at)
    gradient.addColorStop(stop.at / SCORE_MAX, `rgb(${rgb.r} ${rgb.g} ${rgb.b})`)
  }
  ctx.fillStyle = gradient
  ctx.fillRect(x, y, width, height)
  const filled = scoreMax > 0 ? Math.min(1, Math.max(0, score / scoreMax)) : 0
  const rest = 1 - filled
  if (rest > 0) {
    ctx.fillStyle = 'rgba(18, 8, 12, 0.62)'
    ctx.fillRect(x + width * filled, y, width * rest, height)
  }
  ctx.restore()
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
}

interface TasteRow {
  left: string
  right: string
  value: number
}

function resolveShareTaste(wine: WineDraft, maxTasteRows: number): { caption: string; rows: TasteRow[] } | null {
  if (!wine.type) return null
  const reference = lookupTaste(wine.varietal, wine.name, wine.type)
  const ownTaste = hasTaste(wine.taste)
  const taste = ownTaste ? wine.taste : reference.taste
  const isTypical = !ownTaste || wine.tasteSource === 'typical'

  const axes = TASTE_AXES.filter(
    (axis) => (!axis.sparklingOnly || wine.type === 'Sparkling') && taste[axis.key] != null,
  ).slice(0, maxTasteRows)

  if (axes.length === 0) return null

  return {
    caption: isTypical ? `Typical ${reference.basedOn} profile` : 'How it tasted to me',
    rows: axes.map((axis) => ({ left: axis.left, right: axis.right, value: taste[axis.key]! })),
  }
}

function drawTasteRow(
  ctx: CanvasRenderingContext2D,
  row: TasteRow,
  x: number,
  baseline: number,
  width: number,
  labelW: number,
  fontPx: number,
) {
  ctx.fillStyle = row.value < 50 ? COLORS.text : COLORS.textMuted
  ctx.fillText(row.left, x, baseline)
  ctx.fillStyle = row.value >= 50 ? COLORS.text : COLORS.textMuted
  ctx.textAlign = 'right'
  ctx.fillText(row.right, x + width, baseline)
  ctx.textAlign = 'left'

  const trackX = x + labelW
  const trackW = width - labelW * 2
  const trackH = Math.round(fontPx * 0.4)
  const midY = baseline - Math.round(fontPx * 0.34)
  ctx.fillStyle = '#4a2c36'
  roundRect(ctx, trackX, midY - trackH / 2, trackW, trackH, trackH / 2)
  ctx.fill()

  const knobR = Math.round(fontPx * 0.5)
  ctx.beginPath()
  ctx.fillStyle = COLORS.gold
  ctx.arc(trackX + knobR + (row.value / 100) * (trackW - knobR * 2), midY, knobR, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = COLORS.goldSoft
  ctx.lineWidth = 2
  ctx.stroke()
}

export function shareWineCardFilename(
  wine: Pick<Wine, 'name'>,
  formatId: ShareCardFormatId = 'instagram-post',
): string {
  const slug = slugify(wine.name) || 'wine'
  const suffix = shareCardFormatById(formatId).filenameSuffix
  return `decanti-${slug}-${suffix}.png`
}

/** Height of a capital letter, and the room under the baseline, as a share of the type size. */
const CAP = 0.73
const DESCENT = 0.22

/** One part of the panel. `gap` is the space above it. */
interface Block {
  gap: number
  height: number
  draw: (top: number) => void
}

function textBlock(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  style: { font: string; color: string; size: number; lineHeight: number; gap: number },
): Block {
  return {
    gap: style.gap,
    height: Math.round((lines.length - 1) * style.lineHeight + style.size * (CAP + DESCENT)),
    draw(top) {
      ctx.font = style.font
      ctx.fillStyle = style.color
      lines.forEach((line, i) => ctx.fillText(line, x, Math.round(top + style.size * CAP + i * style.lineHeight)))
    },
  }
}

/**
 * Everything inside the panel, top to bottom. When it is taller than `maxHeight`,
 * note lines go first, then taste rows. The name, score and wordmark never do.
 */
function panelBlocks(
  ctx: CanvasRenderingContext2D,
  input: ShareWineCardInput,
  layout: ShareCardLayout,
  x: number,
  width: number,
  maxHeight: number,
): Block[] {
  const { wine, score, attribution } = input
  const s = (px: number) => Math.round(px * layout.scale)
  const head: Block[] = []

  head.push({
    gap: 0,
    height: wordmarkHeight(layout.wordmarkW),
    draw(top) {
      const baseline = drawWordmark(ctx, x, top, layout.wordmarkW, COLORS.text)
      ctx.font = cardFont('text', 500, s(28))
      ctx.fillStyle = COLORS.textMuted
      ctx.textAlign = 'right'
      ctx.fillText(APP_TAGLINE, x + width, baseline)
      ctx.textAlign = 'left'
    },
  })

  const addText = (text: string, face: 'display' | 'text', weight: number, px: number, color: string, gap: number, maxLines: number, keep = '') => {
    const size = s(px)
    const font = cardFont(face, weight, size)
    ctx.font = font
    const lines = wrapText(ctx, text, width, maxLines, '…', keep)
    if (lines.length === 0) return
    head.push(textBlock(ctx, lines, x, { font, color, size, lineHeight: Math.round(size * 1.18), gap: s(gap) }))
  }
  addText(wine.name, 'display', 700, 76, COLORS.text, 36, 3, wine.vintage ? String(wine.vintage) : '')
  addText(wine.winery, 'text', 500, 40, COLORS.textMuted, 14, 2)
  addText([wine.type, wine.varietal, wine.region].filter(Boolean).join(' · '), 'text', 500, 32, COLORS.textMuted, 14, 2)

  // The score is the hero: "8.75" large, then a quiet "/10" (or "85" and "match").
  const scoreMax = input.scoreMax && input.scoreMax > 0 ? input.scoreMax : SCORE_MAX
  const scoreLabel = input.scoreLabel ?? formatScoreOutOf(score)
  const [, number = scoreLabel, unit = ''] = /^(\d+(?:\.\d+)?)\s*(.*)$/.exec(scoreLabel) ?? []
  const scoreSize = s(148)
  const scoreH = Math.round(scoreSize * CAP)
  const barH = s(24)
  head.push({
    gap: s(46),
    height: scoreH + s(28) + barH,
    draw(top) {
      ctx.font = cardFont('text', 700, scoreSize)
      ctx.fillStyle = COLORS.text
      ctx.fillText(number, x, top + scoreH)
      const numberW = ctx.measureText(number).width
      ctx.font = cardFont('text', 600, s(60))
      ctx.fillStyle = COLORS.textMuted
      ctx.fillText(unit, x + numberW + s(unit.startsWith('/') ? 8 : 20), top + scoreH)
      drawScoreBar(ctx, x, top + scoreH + s(28), width, barH, score, scoreMax)
    },
  })

  const taste = resolveShareTaste(wine, layout.maxTasteRows)
  const tasteSize = s(28)
  const tasteFont = cardFont('text', 600, tasteSize)
  const tasteBlock = (rowCount: number): Block[] => {
    if (!taste || rowCount === 0) return []
    ctx.font = tasteFont
    const captionSize = s(28)
    const rowStep = s(50)
    const firstRow = Math.round(captionSize * CAP) + rowStep
    // Sized from every row, so the sliders line up and don't move when one is cut.
    const labelW = Math.ceil(Math.max(...taste.rows.flatMap((r) => [r.left, r.right]).map((l) => ctx.measureText(l).width))) + s(24)
    return [
      {
        gap: s(48),
        height: firstRow + (rowCount - 1) * rowStep + Math.round(tasteSize * DESCENT),
        draw(top) {
          ctx.font = cardFont('text', 500, captionSize)
          ctx.fillStyle = COLORS.textMuted
          ctx.fillText(taste.caption, x, top + Math.round(captionSize * CAP))
          ctx.font = tasteFont
          taste.rows.slice(0, rowCount).forEach((row, i) => drawTasteRow(ctx, row, x, top + firstRow + i * rowStep, width, labelW, tasteSize))
        },
      },
    ]
  }

  const note = wine.notes.trim() ? `"${wine.notes.trim()}"` : ''
  const noteSize = s(34)
  const noteFont = cardFont('text', 400, noteSize)
  const noteBlock = (lineCount: number): Block[] => {
    if (!note || lineCount === 0) return []
    ctx.font = noteFont
    const lines = wrapText(ctx, note, width, lineCount, '…"')
    return [textBlock(ctx, lines, x, { font: noteFont, color: COLORS.textMuted, size: noteSize, lineHeight: Math.round(noteSize * 1.4), gap: s(32) })]
  }

  const foot: Block[] = []
  if (attribution) {
    const size = s(30)
    const font = cardFont('text', 600, size)
    ctx.font = font
    const lines = wrapText(ctx, attribution, width, 1)
    foot.push(textBlock(ctx, lines, x, { font, color: COLORS.gold, size, lineHeight: size, gap: s(32) }))
  }

  ctx.font = noteFont
  let noteLines = Math.min(MAX_NOTE_LINES, wrapText(ctx, note, width).length)
  let tasteRows = taste?.rows.length ?? 0
  for (;;) {
    const blocks = [...head, ...tasteBlock(tasteRows), ...noteBlock(noteLines), ...foot]
    if (blocksHeight(blocks) <= maxHeight) return blocks
    if (noteLines > 0) noteLines -= 1
    else if (tasteRows > 0) tasteRows -= 1
    else return blocks
  }
}

/** A note past this is a wall of text, even where a story has the room. */
const MAX_NOTE_LINES = 8

function blocksHeight(blocks: Block[]): number {
  return blocks.reduce((sum, block) => sum + block.gap + block.height, 0)
}

/** Everything a card can say, so the font files for its characters are loaded first. */
function cardText(input: ShareWineCardInput): string {
  const { wine } = input
  return [wine.name, wine.winery, wine.type, wine.varietal, wine.region, wine.notes, input.attribution, input.scoreLabel].join(' ')
}

/** Render a branded PNG card for the chosen platform aspect ratio. Always the Red look, whatever the theme. */
export async function renderShareWineCard(
  input: ShareWineCardInput,
  formatId: ShareCardFormatId = 'instagram-post',
): Promise<Blob> {
  const layout = layoutForShareFormat(formatId)
  const { format, panelX, panelW } = layout
  const cardW = format.width
  const cardH = format.height
  const s = (px: number) => Math.round(px * layout.scale)

  const canvas = document.createElement('canvas')
  canvas.width = cardW
  canvas.height = cardH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create share image.')
  await loadShareCardAssets(cardText(input))

  const bgGrad = ctx.createLinearGradient(0, 0, 0, cardH)
  bgGrad.addColorStop(0, COLORS.bgTop)
  bgGrad.addColorStop(1, COLORS.bgBottom)
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, cardW, cardH)

  ctx.fillStyle = 'rgba(196, 30, 58, 0.12)'
  ctx.beginPath()
  ctx.ellipse(cardW * 0.78, cardH * 0.12, 280, 200, 0, 0, Math.PI * 2)
  ctx.fill()

  // The panel is as tall as its content, and it and the domain sit centred together.
  const padX = 48
  const padY = s(48)
  const domainSize = s(30)
  const domainH = s(40) + Math.round(domainSize * CAP)
  const maxContentH = cardH - layout.minMargin * 2 - domainH - padY * 2
  const blocks = panelBlocks(ctx, input, layout, panelX + padX, panelW - padX * 2, maxContentH)
  const panelH = blocksHeight(blocks) + padY * 2
  const panelY = Math.round((cardH - panelH - domainH) / 2)

  ctx.fillStyle = COLORS.surface
  ctx.strokeStyle = COLORS.border
  ctx.lineWidth = 3
  roundRect(ctx, panelX, panelY, panelW, panelH, s(28))
  ctx.fill()
  ctx.stroke()

  let y = panelY + padY
  for (const block of blocks) {
    y += block.gap
    block.draw(y)
    y += block.height
  }

  ctx.font = cardFont('text', 500, domainSize)
  ctx.fillStyle = COLORS.textMuted
  ctx.textAlign = 'center'
  ctx.fillText(SHARE_CARD_FOOTER, cardW / 2, panelY + panelH + domainH)
  ctx.textAlign = 'left'

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not export share image.'))),
      'image/png',
      1,
    )
  })
}

export async function shareWineCard(
  input: ShareWineCardInput,
  formatId: ShareCardFormatId = 'instagram-post',
): Promise<'shared' | 'downloaded'> {
  const { presentWineCardShareSheet } = await import('./shareWineCardPresent')
  return presentWineCardShareSheet(input, formatId)
}
