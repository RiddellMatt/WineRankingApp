import { useEffect, useState } from 'react'
import { evaluateOcrCheck, failedOcrCheck, formatOcrCheckLine, type OcrCheckResult, type OcrCore } from '../lib/ocrCheck'
import sampleLabelUrl from './ocr-sample-label.jpg'
import './OcrCheckScreen.css'

/**
 * Screenshot builds only (loaded behind VITE_SCREENSHOT_MODE in App.tsx, so
 * normal builds never include it or the sample label). Runs the basic label
 * scan's OCR path on the bundled sample and shows the result large enough to
 * read in a simulator screenshot. See src/lib/ocrCheck.ts.
 */
export default function OcrCheckScreen({ forcePlain }: { forcePlain: boolean }) {
  const [result, setResult] = useState<OcrCheckResult | null>(null)
  const [pct, setPct] = useState(0)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { hasWasmSimd, ocrImage } = await import('../scanner')
      const { resizeImageFile } = await import('../lib/imageResize')
      const core: OcrCore = forcePlain ? 'plain' : hasWasmSimd() ? 'simd' : 'plain'
      const started = performance.now()
      let next: OcrCheckResult
      try {
        const response = await fetch(sampleLabelUrl)
        if (!response.ok) throw new Error(`sample label: HTTP ${response.status}`)
        const blob = await response.blob()
        // The same steps as the basic label scan (scanLabel): resize, then OCR.
        const prepared = await resizeImageFile(new File([blob], 'ocr-sample-label.jpg', { type: blob.type || 'image/jpeg' }))
        const text = await ocrImage(prepared, (p) => !cancelled && setPct(p), core === 'simd')
        next = evaluateOcrCheck(text, core, performance.now() - started)
      } catch (err) {
        next = failedOcrCheck(err, core, performance.now() - started)
      }
      if (cancelled) return
      console.log(formatOcrCheckLine(next))
      setResult(next)
    })()
    return () => {
      cancelled = true
    }
  }, [forcePlain])

  const label = forcePlain ? 'Basic scan · plain core forced' : 'Basic scan · automatic core'

  return (
    <div className="ocr-check" role="dialog" aria-label="OCR check">
      <p className="ocr-check__eyebrow">OCR check</p>
      <p className="ocr-check__mode">{label}</p>
      {result ? (
        <>
          <p className={`ocr-check__verdict ${result.pass ? 'is-pass' : 'is-fail'}`}>{result.pass ? 'PASS' : 'FAIL'}</p>
          <dl className="ocr-check__facts">
            <div>
              <dt>Core</dt>
              <dd>{result.core === 'simd' ? 'SIMD' : 'Plain'}</dd>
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
        </>
      ) : (
        <p className="ocr-check__verdict is-running">Reading… {pct}%</p>
      )}
    </div>
  )
}
