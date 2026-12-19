/**
 * The on-device OCR engine (Tesseract) ships inside the app, so the free-scan
 * fallback works offline and never calls a CDN. The `decanti-ocr-assets` Vite
 * plugin copies these files from node_modules into `<outDir>/ocr/` for the
 * mobile build and serves them at `/ocr/` in dev. The website build gets none.
 *
 * Only the LSTM cores ship (`createWorker('eng', 1)` uses the LSTM engine),
 * and only two of them: SIMD for current phones, plain for older WebViews.
 * Relaxed-SIMD devices use the SIMD core, which they also run.
 *
 * No file here may end in `.gz`. When the Android Gradle Plugin merges assets
 * it gunzips every `*.gz` file and drops the extension, so a bundled
 * `eng.traineddata.gz` ships in the APK as `eng.traineddata` and the app's
 * request for the `.gz` name gets a 404. The language data therefore ships
 * still gzipped but named `eng.traineddata`, and the worker is told
 * `gzip: false` so it asks for that name. Tesseract checks the gzip magic
 * bytes, not the name or the option, and unzips the data itself.
 */

export const OCR_DIR = 'ocr'

/** Published file name → path inside node_modules. */
export const OCR_ASSETS: Record<string, string> = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  // Gzipped bytes under a name without `.gz` (see above).
  'eng.traineddata': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
}

export type OcrWorkerPaths = {
  workerPath: string
  corePath: string
  langPath: string
  workerBlobURL: false
  gzip: false
  cacheMethod: 'none'
}

/**
 * Worker options pointing Tesseract at the bundled files. `baseHref` is the
 * page's base URL (document.baseURI): `capacitor://localhost/` or
 * `https://localhost/` in the app, `http://localhost:5173/` in dev. The paths
 * are absolute because the worker resolves them against its own location.
 */
export function ocrWorkerPaths(baseHref: string, simd: boolean): OcrWorkerPaths {
  const dir = new URL(`${OCR_DIR}/`, baseHref)
  const core = simd ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'
  return {
    workerPath: new URL('worker.min.js', dir).href,
    corePath: new URL(core, dir).href,
    // Tesseract fetches `${langPath}/eng.traineddata` (no `.gz` with gzip: false).
    langPath: dir.href.replace(/\/$/, ''),
    // A same-origin worker file, not a blob: a blob worker can't resolve the
    // app's capacitor:// paths.
    workerBlobURL: false,
    // The file is still gzipped; Tesseract spots that from its first bytes.
    gzip: false,
    // The data is already on the device; don't copy it into IndexedDB too.
    cacheMethod: 'none',
  }
}
