import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { OCR_ASSETS, OCR_DIR, ocrWorkerPaths } from '../src/ocrAssets.ts'

const require = createRequire(import.meta.url)

test('every bundled OCR file exists in node_modules', () => {
  for (const [name, path] of Object.entries(OCR_ASSETS)) {
    assert.ok(existsSync(require.resolve(path)), `${name} → ${path}`)
  }
})

test('worker paths point at the bundled files, never a CDN', () => {
  for (const base of ['capacitor://localhost/', 'https://localhost/', 'http://localhost:5173/']) {
    for (const simd of [true, false]) {
      const p = ocrWorkerPaths(base, simd)
      const files = [p.workerPath, p.corePath, `${p.langPath}/eng.traineddata.gz`]
      for (const url of files) {
        assert.ok(url.startsWith(`${base}${OCR_DIR}/`), url)
        assert.ok(Object.hasOwn(OCR_ASSETS, url.slice(url.lastIndexOf('/') + 1)), `not bundled: ${url}`)
        assert.doesNotMatch(url, /jsdelivr/)
      }
      assert.equal(p.workerBlobURL, false)
      assert.equal(p.cacheMethod, 'none')
    }
  }
  assert.match(ocrWorkerPaths('capacitor://localhost/', true).corePath, /simd-lstm/)
  assert.doesNotMatch(ocrWorkerPaths('capacitor://localhost/', false).corePath, /simd/)
})

test('ocrImage passes the bundled paths to createWorker', () => {
  const src = readFileSync('src/scanner.ts', 'utf8')
  assert.match(src, /simd: boolean = hasWasmSimd\(\)/)
  assert.match(src, /createWorker\('eng', 1, \{\s*\.\.\.ocrWorkerPaths\(document\.baseURI, simd\)/)
})
