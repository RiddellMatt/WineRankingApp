import { APP_NAME, SITE_URL } from '../brand'
import { track } from './analytics'
import { isNativeApp } from './platform'
import { formatScoreOutOf, scoreRgb } from './scoreScale'
import {
  COLORS,
  drawDecanterMark,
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

/** Draw the recap as a PNG for Stories (9:16) or a feed post (4:5). */
export async function renderYearInWineCard(recap: YearInWine, format: YearCardFormat): Promise<Blob> {
  const { width: W, height: H } = SIZES[format]
  const tall = format === 'story'
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create share image.')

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
  let y = tall ? 150 : 110

  drawDecanterMark(ctx, x + 22, y - 14, 1.1)
  ctx.font = '700 46px Georgia, "Times New Roman", serif'
  ctx.fillStyle = COLORS.gold
  ctx.fillText(APP_NAME, x + 62, y)

  y += tall ? 190 : 140
  ctx.font = `700 ${tall ? 150 : 124}px Georgia, "Times New Roman", serif`
  const titleGrad = ctx.createLinearGradient(x, y - 120, x + 600, y)
  titleGrad.addColorStop(0, COLORS.goldSoft)
  titleGrad.addColorStop(1, COLORS.gold)
  ctx.fillStyle = titleGrad
  ctx.fillText(`My ${recap.year}`, x, y)
  y += tall ? 90 : 76
  ctx.font = `500 ${tall ? 76 : 64}px Georgia, "Times New Roman", serif`
  ctx.fillStyle = COLORS.text
  ctx.fillText('in wine', x, y)

  // Two-by-two grid of numbers.
  const stats = yearCardStats(recap)
  y += tall ? 90 : 60
  const gap = 28
  const tileW = (maxW - gap) / 2
  const tileH = tall ? 210 : 170
  stats.forEach((stat, i) => {
    const tx = x + (i % 2) * (tileW + gap)
    const ty = y + Math.floor(i / 2) * (tileH + gap)
    ctx.fillStyle = COLORS.surface
    ctx.strokeStyle = COLORS.border
    ctx.lineWidth = 3
    roundRect(ctx, tx, ty, tileW, tileH, 26)
    ctx.fill()
    ctx.stroke()
    ctx.font = `700 ${tall ? 104 : 84}px Inter, system-ui, sans-serif`
    ctx.fillStyle = COLORS.text
    ctx.fillText(stat.value, tx + 36, ty + (tall ? 122 : 98))
    ctx.font = '600 32px Inter, system-ui, sans-serif'
    ctx.fillStyle = COLORS.textMuted
    ctx.fillText(stat.label, tx + 38, ty + (tall ? 172 : 140))
  })
  y += Math.ceil(stats.length / 2) * (tileH + gap) + (tall ? 70 : 40)

  const footerY = H - (tall ? 110 : 70)
  const room = (needed: number) => y + needed < footerY - 40

  const top = recap.topWines[0]
  if (top && room(160)) {
    ctx.font = '600 30px Inter, system-ui, sans-serif'
    ctx.fillStyle = COLORS.gold
    ctx.fillText('FAVORITE BOTTLE', x, y)
    y += 64
    ctx.font = `700 ${tall ? 58 : 50}px Georgia, "Times New Roman", serif`
    ctx.fillStyle = COLORS.text
    const name = top.wine.vintage ? `${top.wine.name} ${top.wine.vintage}` : top.wine.name
    const scoreText = formatScoreOutOf(top.score)
    const lines = wrapText(ctx, name, maxW - 200).slice(0, 2)
    lines.forEach((line, i) => {
      ctx.fillText(line, x, y)
      if (i === 0) {
        const rgb = scoreRgb(top.score)
        ctx.save()
        ctx.font = '700 50px Inter, system-ui, sans-serif'
        ctx.fillStyle = `rgb(${rgb.r} ${rgb.g} ${rgb.b})`
        ctx.textAlign = 'right'
        ctx.fillText(scoreText, x + maxW, y)
        ctx.restore()
      }
      y += tall ? 68 : 58
    })
    if (top.wine.winery.trim()) {
      ctx.font = '500 34px Inter, system-ui, sans-serif'
      ctx.fillStyle = COLORS.textMuted
      ctx.fillText(top.wine.winery.trim(), x, y)
      y += 50
    }
    // Stories have room for the runners-up.
    if (tall) {
      y += 16
      recap.topWines.slice(1).forEach((r, i) => {
        if (!room(60)) return
        ctx.font = '500 36px Inter, system-ui, sans-serif'
        ctx.fillStyle = COLORS.textMuted
        const label = `${i + 2}. ${r.wine.name}`
        ctx.fillText(wrapText(ctx, label, maxW - 200)[0] ?? label, x, y)
        const rgb = scoreRgb(r.score)
        ctx.save()
        ctx.font = '600 36px Inter, system-ui, sans-serif'
        ctx.fillStyle = `rgb(${rgb.r} ${rgb.g} ${rgb.b})`
        ctx.textAlign = 'right'
        ctx.fillText(formatScoreOutOf(r.score), x + maxW, y)
        ctx.restore()
        y += 54
      })
    }
    y += tall ? 50 : 30
  }

  if (recap.topGrape && room(110)) {
    ctx.font = '600 30px Inter, system-ui, sans-serif'
    ctx.fillStyle = COLORS.gold
    ctx.fillText('MOST POURED', x, y)
    y += 60
    ctx.font = `600 ${tall ? 50 : 44}px Inter, system-ui, sans-serif`
    ctx.fillStyle = COLORS.text
    ctx.fillText(`${recap.topGrape.label} · ${recap.topGrape.count}×`, x, y)
    y += tall ? 100 : 70
  }

  if (recap.tasteLine && room(80)) {
    ctx.font = `italic ${tall ? 46 : 40}px Georgia, "Times New Roman", serif`
    ctx.fillStyle = COLORS.textMuted
    for (const line of wrapText(ctx, `“${recap.tasteLine}”`, maxW).slice(0, 2)) {
      ctx.fillText(line, x, y)
      y += 58
    }
  }

  ctx.font = '500 28px Inter, system-ui, sans-serif'
  ctx.fillStyle = COLORS.textMuted
  ctx.textAlign = 'center'
  ctx.fillText(SHARE_CARD_FOOTER, W / 2, footerY)
  ctx.textAlign = 'left'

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
