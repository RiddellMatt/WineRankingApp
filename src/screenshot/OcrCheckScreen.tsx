import { useEffect, useState } from 'react'
import { evaluateOcrCheck, failedOcrCheck, formatOcrCheckLine, type OcrCheckResult, type OcrCore } from '../lib/ocrCheck'
import { logEvidence } from '../lib/screenshotEvidence'
import sampleLabelUrl from './ocr-sample-label.jpg'
import './OcrCheckScreen.css'

const CORE_NAME: Record<OcrCore, string> = { simd: 'SIMD', plain: 'Plain' }

/** The basic label scan's steps (resize, then OCR) on the bundled sample, with one core forced. */
async function runCheck(core: OcrCore, onProgress: (pct: number) => void): Promise<OcrCheckResult> {
  const started = performance.now()
  try {
    const { hasWasmSimd, ocrImage } = await import('../scanner')
    const { resizeImageFile } = await import('../lib/imageResize')
    if (core === 'simd' && !hasWasmSimd()) throw new Error('this engine has no WebAssembly SIMD')
    const response = await fetch(sampleLabelUrl)
    if (!response.ok) throw new Error(`sample label: HTTP ${response.status}`)
    const blob = await response.blob()
    const prepared = await resizeImageFile(new File([blob], 'ocr-sample-label.jpg', { type: blob.type || 'image/jpeg' }))
    const text = await ocrImage(prepared, onProgress, core === 'simd')
    return evaluateOcrCheck(text, core, performance.now() - started)
  } catch (err) {
    return failedOcrCheck(err, core, performance.now() - started)
  }
}

/**
 * Screenshot builds only (loaded behind VITE_SCREENSHOT_MODE in App.tsx, so
 * normal builds never include it or the sample label). Runs each requested
 * core in turn on the bundled sample and shows every result large enough to
 * read in a simulator screenshot. See src/lib/ocrCheck.ts.
 */
export default function OcrCheckScreen({ cores }: { cores: OcrCore[] }) {
  const [results, setResults] = useState<OcrCheckResult[]>([])
  const [pct, setPct] = useState(0)
  const coresKey = cores.join(',')

  useEffect(() => {
    let cancelled = false
    void (async () => {
      // Which core the app would pick for itself on this iOS (#333).
      const { hasWasmSimd } = await import('../scanner')
      void logEvidence(`DECANTI_OCR_ENGINE simd=${hasWasmSimd()}`)
      for (const core of coresKey.split(',') as OcrCore[]) {
        setPct(0)
        const result = await runCheck(core, (p) => !cancelled && setPct(p))
        if (cancelled) return
        void logEvidence(formatOcrCheckLine(result))
        setResults((prev) => [...prev, result])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [coresKey])

  const running = cores[results.length]
  const allPass = results.length === cores.length && results.every((r) => r.pass)

  return (
    <div className="ocr-check" role="dialog" aria-label="OCR check">
      <p className="ocr-check__eyebrow">OCR check · basic scan</p>
      <p className="ocr-check__mode">{cores.length > 1 ? 'SIMD core, then plain core' : `${CORE_NAME[cores[0] ?? 'plain']} core only`}</p>
      {running ? (
        <p className="ocr-check__verdict is-running">
          {CORE_NAME[running]}: reading… {pct}%
        </p>
      ) : (
        <p className={`ocr-check__verdict ${allPass ? 'is-pass' : 'is-fail'}`}>{allPass ? 'PASS' : 'FAIL'}</p>
      )}
      {results.map((result) => (
        <section key={result.core} className="ocr-check__result" aria-label={`${CORE_NAME[result.core]} core`}>
          <dl className="ocr-check__facts">
            <div>
              <dt>Core</dt>
              <dd>{CORE_NAME[result.core]}</dd>
            </div>
            <div>
              <dt>Result</dt>
              <dd className={result.pass ? undefined : 'is-fail'}>{result.pass ? 'PASS' : 'FAIL'}</dd>
            </div>
            <div>
              <dt>Time</dt>
              <dd>{(result.ms / 1000).toFixed(1)} s</dd>
            </div>
          </dl>
          {result.error ? (
            <p className="ocr-check__text is-error">{result.error}</p>
          ) : (
            <>
              {result.missing.length > 0 && <p className="ocr-check__missing">Missing: {result.missing.join(', ')}</p>}
              <p className="ocr-check__text">{result.text || '(no text read)'}</p>
            </>
          )}
        </section>
      ))}
    </div>
  )
}
