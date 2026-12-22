import { SITE_URL } from '../brand'
import { track } from './analytics'
import { isNativeApp } from './platform'
import { formatScoreOutOf, scoreRgb } from './scoreScale'
import { cardFont, drawWordmark, loadShareCardAssets, wordmarkHeight } from './shareCardAssets'
import {
  COLORS,
  roundRect,
  SHARE_CARD_FOOTER,
  wrapText,
} from './shareWineCard'
import { yearRecapCaption, type YearInWine } from './yearInWine'

export type YearCardFormat = 'story' | 'post'

const SIZES: Record<YearCardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
}

/** Height of a capital letter, and the room under the baseline, as a share of the type size. */
const CAP = 0.73
const DESCENT = 0.22

interface Stat {
  value: string
  label: string
}

/** The four numbers on the card, best first, skipping any that are empty. */
export function yearCardStats(recap: YearInWine): Stat[] {
  const stats: Stat[] = [
    { value: String(recap.tastings), label: recap.tastings === 1 ? 'tasting' : 'tastings' },
    { value: String(recap.newWines), label: recap.newWines === 1 ? 'new wine' : 'new wines' },
  ]
  if (recap.countries.length > 0) {
    stats.push({ value: String(recap.countries.length), label: recap.countries.length === 1 ? 'country' : 'countries' })
  }
  if (recap.grapes > 0) stats.push({ value: String(recap.grapes), label: recap.grapes === 1 ? 'grape' : 'grapes' })
  if (stats.length < 4 && recap.places.length > 0) {
    stats.push({ value: String(recap.places.length), label: recap.places.length === 1 ? 'place' : 'places' })
  }
  return stats.slice(0, 4)
}

/** Loads the card's wordmark and fonts ahead of the share buttons. */
export function preloadYearInWineCard(recap: YearInWine): Promise<void> {
  const wines = recap.topWines.flatMap(({ wine }) => [wine.name, wine.winery])
  return loadShareCardAssets([...wines, recap.topGrape?.label, recap.tasteLine, '“×·”'].join(' '))
}

/** Draw the recap as a PNG for Stories (9:16) or a feed post (4:5). */
export async function renderYearInWineCard(recap: YearInWine, format: YearCardFormat): Promise<Blob> {
  const { width: W, height: H } = SIZES[format]
  const tall = format === 'story'
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create share image.')
  await preloadYearInWineCard(recap)

  const footerY = H - (tall ? 110 : 70)
  const wordmarkW = tall ? 360 : 304
  const titleDrop = tall ? 158 : 112
  const titleSize = tall ? 140 : 112

  /** Draws the whole card, its content `shift` px down. Returns where the content ends. */
  const paint = (shift: number): number => {
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, COLORS.bgTop)
    bg.addColorStop(1, COLORS.bgBottom)
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(196, 30, 58, 0.16)'
    ctx.beginPath()
    ctx.ellipse(W * 0.82, H * 0.1, 320, 240, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(232, 176, 75, 0.07)'
    ctx.beginPath()
    ctx.ellipse(W * 0.1, H * 0.85, 300, 220, 0, 0, Math.PI * 2)
    ctx.fill()

    const x = 88
    const maxW = W - x * 2
    let y = tall ? 92 : 52
    drawWordmark(ctx, x, y, wordmarkW, COLORS.text)
    y += wordmarkHeight(wordmarkW)

    y += shift + titleDrop
    ctx.font = cardFont('display', 700, titleSize)
    const titleGrad = ctx.createLinearGradient(x, y - 120, x + 600, y)
    titleGrad.addColorStop(0, COLORS.goldSoft)
    titleGrad.addColorStop(1, COLORS.gold)
    ctx.fillStyle = titleGrad
    ctx.fillText(`My ${recap.year}`, x, y)
    y += tall ? 96 : 78
    ctx.font = cardFont('display', 700, tall ? 72 : 60)
    ctx.fillStyle = COLORS.text
    ctx.fillText('in wine', x, y)

    // Two-by-two grid of numbers.
    const stats = yearCardStats(recap)
    y += tall ? 64 : 40
    const gap = tall ? 28 : 24
    const tileW = (maxW - gap) / 2
    const tileH = tall ? 200 : 138
    stats.forEach((stat, i) => {
      const tx = x + (i % 2) * (tileW + gap)
      const ty = y + Math.floor(i / 2) * (tileH + gap)
      ctx.fillStyle = COLORS.surface
      ctx.strokeStyle = COLORS.border
      ctx.lineWidth = 3
      roundRect(ctx, tx, ty, tileW, tileH, 26)
      ctx.fill()
      ctx.stroke()
      ctx.font = cardFont('text', 700, tall ? 104 : 80)
      ctx.fillStyle = COLORS.text
      ctx.fillText(stat.value, tx + 36, ty + (tall ? 116 : 80))
      ctx.font = cardFont('text', 600, 32)
      ctx.fillStyle = COLORS.textMuted
      ctx.fillText(stat.label, tx + 38, ty + (tall ? 164 : 116))
    })
    y += Math.ceil(stats.length / 2) * (tileH + gap)
    let bottom = y - gap
    /** Notes where the last line written ends. */
    const wrote = (baseline: number, size: number) => void (bottom = baseline + size * DESCENT)
    y += tall ? 62 : 32
    const room = (needed: number) => y + needed < footerY - 40

    const top = recap.topWines[0]
    if (top && room(160)) {
      ctx.font = cardFont('text', 600, 30)
      ctx.fillStyle = COLORS.gold
      ctx.fillText('FAVORITE BOTTLE', x, y)
      y += 64
      const nameFont = cardFont('display', 700, tall ? 56 : 48)
      const scoreFont = cardFont('text', 700, 50)
      ctx.fillStyle = COLORS.text
      const scoreText = formatScoreOutOf(top.score)
      ctx.font = scoreFont
      const nameW = maxW - ctx.measureText(scoreText).width - 32
      ctx.font = nameFont
      const vintage = top.wine.vintage ? String(top.wine.vintage) : ''
      let { name } = top.wine
      // A name that needs cutting and starts with the producer would lose the wine
      // and keep the producer, which has its own line below: leave it off instead.
      const winery = top.wine.winery.trim()
      if (winery && wrapText(ctx, `${name} ${vintage}`, nameW).length > 2 && name.toLowerCase().startsWith(winery.toLowerCase())) {
        const rest = name.slice(winery.length)
        if (/^[\s,:·–—-]+[^\s,:·–—-]/.test(rest)) name = rest.replace(/^[\s,:·–—-]+/, '')
      }
      const lines = wrapText(ctx, name, nameW, 2, '…', vintage)
      lines.forEach((line, i) => {
        ctx.fillText(line, x, y)
        if (i === 0) {
          const rgb = scoreRgb(top.score)
          ctx.save()
          ctx.font = scoreFont
          ctx.fillStyle = `rgb(${rgb.r} ${rgb.g} ${rgb.b})`
          ctx.textAlign = 'right'
          ctx.fillText(scoreText, x + maxW, y)
          ctx.restore()
        }
        wrote(y, tall ? 56 : 48)
        y += tall ? 68 : 58
      })
      if (top.wine.winery.trim()) {
        ctx.font = cardFont('text', 500, 34)
        ctx.fillStyle = COLORS.textMuted
        ctx.fillText(wrapText(ctx, top.wine.winery, maxW, 1)[0]!, x, y)
        wrote(y, 34)
        y += 50
      }
      // Stories have room for the runners-up.
      if (tall) {
        y += 16
        recap.topWines.slice(1).forEach((r, i) => {
          if (!room(60)) return
          ctx.font = cardFont('text', 500, 36)
          ctx.fillStyle = COLORS.textMuted
          const label = `${i + 2}. ${r.wine.name}`
          ctx.fillText(wrapText(ctx, label, maxW - 200, 1)[0]!, x, y)
          const rgb = scoreRgb(r.score)
          ctx.save()
          ctx.font = cardFont('text', 600, 36)
          ctx.fillStyle = `rgb(${rgb.r} ${rgb.g} ${rgb.b})`
          ctx.textAlign = 'right'
          ctx.fillText(formatScoreOutOf(r.score), x + maxW, y)
          ctx.restore()
          wrote(y, 36)
          y += 54
        })
      }
      y += tall ? 50 : 24
    }

    if (recap.topGrape && room(110)) {
      ctx.font = cardFont('text', 600, 30)
      ctx.fillStyle = COLORS.gold
      ctx.fillText('MOST POURED', x, y)
      y += 60
      ctx.font = cardFont('text', 600, tall ? 50 : 44)
      ctx.fillStyle = COLORS.text
      const count = ` · ${recap.topGrape.count}×`
      const grape = wrapText(ctx, recap.topGrape.label, maxW - ctx.measureText(count).width, 1)[0] ?? ''
      ctx.fillText(grape + count, x, y)
      wrote(y, tall ? 50 : 44)
      y += tall ? 100 : 62
    }

    if (recap.tasteLine && room(80)) {
      ctx.font = cardFont('text', 400, tall ? 42 : 36)
      ctx.fillStyle = COLORS.textMuted
      for (const line of wrapText(ctx, `“${recap.tasteLine}”`, maxW, 2, '…”')) {
        ctx.fillText(line, x, y)
        wrote(y, tall ? 42 : 36)
        y += 58
      }
    }

    ctx.font = cardFont('text', 500, 28)
    ctx.fillStyle = COLORS.textMuted
    ctx.textAlign = 'center'
    ctx.fillText(SHARE_CARD_FOOTER, W / 2, footerY)
    ctx.textAlign = 'left'
    return bottom
  }

  // A recap with little to say sits midway between the wordmark and the domain.
  // A fuller one stays where it is, under the wordmark.
  const under = footerY - 28 * CAP - paint(0)
  if (under > H * 0.2) {
    const over = titleDrop - titleSize * CAP
    paint(Math.round((under - over) / 2))
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not export share image.'))),
      'image/png',
      1,
    )
  })
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string') {
        reject(new Error('Could not read share image.'))
        return
      }
      resolve(result.includes(',') ? result.split(',')[1]! : result)
    }
    reader.onerror = () => reject(new Error('Could not read share image.'))
    reader.readAsDataURL(blob)
  })
}

/** Render the card and open the system share sheet, or download it on the web. */
export async function shareYearInWine(
  recap: YearInWine,
  format: YearCardFormat,
): Promise<'shared' | 'downloaded'> {
  const blob = await renderYearInWineCard(recap, format)
  const filename = `decanti-${recap.year}-in-wine-${format}.png`
  const title = `My ${recap.year} in wine`
  const caption = yearRecapCaption(recap)
  track({ name: 'year_recap_shared', props: { format } })

  if (isNativeApp()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')
    const written = await Filesystem.writeFile({
      path: filename,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
    })
    await Share.share({ title, text: caption, url: SITE_URL, files: [written.uri], dialogTitle: 'Share your year' })
    return 'shared'
  }

  const file = new File([blob], filename, { type: 'image/png' })
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, text: `${caption} ${SITE_URL}` })
      return 'shared'
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'shared'
    }
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
  return 'downloaded'
}
