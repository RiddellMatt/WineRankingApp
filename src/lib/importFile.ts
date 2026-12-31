import { decodeImportBytes, looksLikeWineTable, parseCsv } from './wineImport'

/**
 * Turn whatever file someone picks into rows, so the importer never has to ask
 * them to convert it first: a CSV or tab-separated export, an Excel workbook,
 * or a zip (Vivino emails one) holding either.
 */
export type ImportFileResult =
  | { ok: true; table: string[][]; format: 'csv' | 'excel' }
  | { ok: false; error: 'empty' | 'not_csv' | 'numbers_file' }

type Files = Record<string, Uint8Array>

const TEXT_FILE = /\.(csv|tsv|txt)$/i

function isZip(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
}

/** Skip Finder's "__MACOSX" copies and hidden files. */
function usable(path: string): boolean {
  return !path.startsWith('__MACOSX/') && !path.split('/').some((part) => part.startsWith('.'))
}

async function unzip(bytes: Uint8Array, keep: (path: string) => boolean): Promise<Files> {
  // Loaded only when someone picks a zip or workbook.
  const { unzipSync } = await import('fflate')
  return unzipSync(bytes, { filter: (file) => usable(file.name) && keep(file.name) })
}

export async function readImportFile(bytes: Uint8Array, fileName = ''): Promise<ImportFileResult> {
  if (bytes.length === 0) return { ok: false, error: 'empty' }
  if (/\.numbers$/i.test(fileName)) return { ok: false, error: 'numbers_file' }
  if (!isZip(bytes)) {
    const table = parseCsv(decodeImportBytes(bytes))
    if (table.length === 0) return { ok: false, error: 'empty' }
    return { ok: true, table, format: 'csv' }
  }

  const files = await unzip(
    bytes,
    (path) => path.startsWith('xl/') || path === 'Index/Document.iwa' || TEXT_FILE.test(path) || /\.xlsx$/i.test(path),
  )
  if (files['xl/workbook.xml']) return readWorkbook(files)
  if (files['Index/Document.iwa']) return { ok: false, error: 'numbers_file' }

  // A zip of exports. Vivino's is full_wine_list.csv; otherwise the first file
  // whose header names a wine and a rating, else the biggest one.
  const texts = Object.keys(files).filter((path) => TEXT_FILE.test(path))
  const named = texts.find((path) => /(^|\/)full_wine_list\.csv$/i.test(path))
  const tables = new Map<string, string[][]>()
  const tableOf = (path: string) => {
    if (!tables.has(path)) tables.set(path, parseCsv(decodeImportBytes(files[path])))
    return tables.get(path)!
  }
  const chosen =
    named ??
    texts.find((path) => looksLikeWineTable(tableOf(path))) ??
    [...texts].sort((a, b) => files[b].length - files[a].length)[0]
  if (chosen) return { ok: true, table: tableOf(chosen), format: 'csv' }

  const workbook = Object.keys(files).find((path) => /\.xlsx$/i.test(path))
  if (workbook) return readImportFile(files[workbook], workbook)
  return { ok: false, error: 'not_csv' }
}

// ── Excel (.xlsx) ───────────────────────────────────────────────────────────

const text = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder('utf-8').decode(bytes) : '')

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
}

/** All the text runs in a shared or inline string. */
function runs(xml: string): string {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join('')
}

/** Built-in number formats that show a date. */
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

/** Cell style indexes whose format is a date, so serial numbers can become dates. */
function dateStyles(stylesXml: string): Set<number> {
  const custom = new Map<number, string>()
  for (const m of stylesXml.matchAll(/<numFmt\s[^>]*>/g)) {
    const id = Number(attr(m[0], 'numFmtId'))
    const code = decodeXml(attr(m[0], 'formatCode') ?? '')
    custom.set(id, code)
  }
  const isDate = (id: number) => {
    if (DATE_FORMAT_IDS.has(id)) return true
    const code = custom.get(id)
    if (!code) return false
    const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')
    return /[dy]/i.test(bare) || /m.*[ds]|[ds].*m/i.test(bare)
  }
  const styles = new Set<number>()
  const cellXfs = stylesXml.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] ?? ''
  let index = 0
  for (const m of cellXfs.matchAll(/<xf\s[^>]*?(?:\/>|>)/g)) {
    if (isDate(Number(attr(m[0], 'numFmtId') ?? -1))) styles.add(index)
    index++
  }
  return styles
}

/** Excel counts days from 30 December 1899. */
function excelDate(serial: number): string {
  const date = new Date(Math.round((serial - 25569) * 86400000))
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

function columnIndex(ref: string): number {
  let index = 0
  for (const ch of ref.replace(/\d+$/, '').toUpperCase()) index = index * 26 + (ch.charCodeAt(0) - 64)
  return index - 1
}

/** The first sheet, in the order the workbook lists them. */
function firstSheetPath(files: Files): string | undefined {
  const workbook = text(files['xl/workbook.xml'])
  const rels = text(files['xl/_rels/workbook.xml.rels'])
  const relId = workbook.match(/<sheet\s[^>]*>/)?.[0].match(/\sr:id="([^"]*)"/)?.[1]
  if (relId) {
    const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((tag) => attr(tag, 'Id') === relId)
    const target = rel && attr(rel, 'Target')
    if (target) {
      const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
      if (files[path]) return path
    }
  }
  return Object.keys(files)
    .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0]
}

function readWorkbook(files: Files): ImportFileResult {
  const sheetPath = firstSheetPath(files)
  if (!sheetPath) return { ok: false, error: 'not_csv' }
  const shared = [...text(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => runs(m[1]))
  const dates = dateStyles(text(files['xl/styles.xml']))

  const table: string[][] = []
  for (const rowMatch of text(files[sheetPath]).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = []
    for (const cell of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = ` ${cell[1]}`
      const inner = cell[2] ?? ''
      const ref = attr(tag, 'r')
      const index = ref ? columnIndex(ref) : row.length
      const type = attr(tag, 't')
      const raw = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      let value = ''
      if (type === 's') value = shared[Number(raw)] ?? ''
      else if (type === 'inlineStr') value = runs(inner)
      else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE'
      else if (raw != null) {
        value = decodeXml(raw)
        const number = Number(value)
        if (type !== 'str' && type !== 'e' && Number.isFinite(number)) {
          const style = Number(attr(tag, 's') ?? -1)
          // 0.30000000000000004 → 0.3: Excel stores floats, people typed decimals.
          value = dates.has(style) && number > 0 ? excelDate(number) : String(Number(number.toPrecision(12)))
          // 24.125 → 24.13: a number has no thousands mark, but as text "24.125" could be 24125.
          if (/^\d{1,3}\.\d{3}$/.test(value)) value = String(Math.round(Number(value) * 100) / 100)
        }
      }
      while (row.length < index) row.push('')
      row[index] = value
    }
    table.push(row)
  }
  const rows = table.filter((row) => row.some((cell) => cell.trim() !== ''))
  if (rows.length === 0) return { ok: false, error: 'empty' }
  return { ok: true, table: rows, format: 'excel' }
}
