import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  evaluateOcrCheck,
  failedOcrCheck,
  formatOcrCheckLine,
  missingWords,
  OCR_CHECK_WORDS,
  ocrCoresFor,
} from '../src/lib/ocrCheck.ts'

const READ = 'RIVERSTONE\nESTATE\n\nCabernet Sauvignon\nNapa Valley\n2019\n750 ml 13.5% alc/vol\n'

test('the sample label passes when every printed word is read', () => {
  const result = evaluateOcrCheck(READ, 'simd', 1840.4)
  assert.equal(result.pass, true)
  assert.deepEqual(result.missing, [])
  assert.equal(result.ms, 1840)
  assert.equal(result.text, 'RIVERSTONE ESTATE Cabernet Sauvignon Napa Valley 2019 750 ml 13.5% alc/vol')
})

test('a misread word fails the check and is named', () => {
  assert.deepEqual(missingWords(READ.replace('ESTATE', 'ESIlVAlE')), ['ESTATE'])
  const result = evaluateOcrCheck('', 'plain', 10)
  assert.equal(result.pass, false)
  assert.deepEqual(result.missing, [...OCR_CHECK_WORDS])
})

test('the console line is one greppable line with core, time and text', () => {
  const pass = formatOcrCheckLine(evaluateOcrCheck(READ, 'simd', 1840))
  assert.equal(pass, 'DECANTI_OCR_CHECK PASS core=simd ms=1840 text=RIVERSTONE ESTATE Cabernet Sauvignon Napa Valley 2019 750 ml 13.5% alc/vol')
  const missing = formatOcrCheckLine(evaluateOcrCheck(READ.replace('2019', '20l9'), 'plain', 900))
  assert.match(missing, /^DECANTI_OCR_CHECK FAIL core=plain ms=900 missing=2019 text=/)
  const failed = formatOcrCheckLine(failedOcrCheck(new Error('NetworkError when\nloading worker'), 'simd', 5))
  assert.equal(failed, 'DECANTI_OCR_CHECK FAIL core=simd ms=5 error=NetworkError when loading worker')
  for (const line of [pass, missing, failed]) assert.doesNotMatch(line, /\n/)
})

test('the ocr screen runs the SIMD core, then the plain one; ocr-plain runs plain only', () => {
  assert.deepEqual(ocrCoresFor('ocr'), ['simd', 'plain'])
  assert.deepEqual(ocrCoresFor('ocr-plain'), ['plain'])
  assert.equal(ocrCoresFor('recap'), null)
  // screenshotMode.ts reads import.meta.env, which only Vite provides, so check its source.
  const mode = readFileSync('src/lib/screenshotMode.ts', 'utf8')
  assert.match(mode, /SCREENSHOT_SCREENS = \[[^\]]*'ocr', 'ocr-plain'\] as const/)
  const app = readFileSync('src/App.tsx', 'utf8')
  assert.match(app, /const cores = ocrCoresFor\(screen\)/)
})

test('a screen can open at launch with no deep link (the iOS simulator asks before following one)', () => {
  const mode = readFileSync('src/lib/screenshotMode.ts', 'utf8')
  assert.match(mode, /asScreenshotScreen\(import\.meta\.env\.VITE_SCREENSHOT_START\)/)
  const app = readFileSync('src/App.tsx', 'utf8')
  assert.match(app, /m\.readStartScreen\(\)/)
  assert.match(app, /logEvidence\(`\$\{SCREENSHOT_OPENED_TAG\}\$\{screen\}`\)/)
  // The simulator workflow bakes the start screen in for an OCR run.
  const yaml = readFileSync('codemagic.yaml', 'utf8')
  assert.match(yaml, /\*" ocr "\*\) export VITE_SCREENSHOT_START=ocr/)
})

test('only screenshot builds can load the check screen', () => {
  const app = readFileSync('src/App.tsx', 'utf8')
  // Inline env check, so a normal build folds it away with the screen and image.
  assert.match(app, /import\.meta\.env\.VITE_SCREENSHOT_MODE === '1' \? lazy\(\(\) => import\('\.\/screenshot\/OcrCheckScreen'\)\) : null/)
  assert.equal(app.match(/screenshot\/OcrCheckScreen/g)?.length, 1)
})
