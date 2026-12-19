import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

// The Codemagic check scripts' evidence handling (scripts/emu-screenshots.sh,
// scripts/codemagic/native_checks.py), against the shapes seen in real runs.

const LOGCAT = [
  '12-19 02:16:09.100  9007  9007 I Capacitor/Console: File: https://localhost/assets/x.js - Line 2 - Msg: DECANTI_OCR_CHECK PASS core=simd ms=7989 text=A B',
  // the app's Filesystem log call echoes the same line with its data argument
  '12-19 02:16:09.150  9007  9007 V Capacitor: callback: 1, pluginId: Filesystem, methodName: appendFile, methodData: {"data":"DECANTI_OCR_CHECK PASS core=simd ms=7989 text=A B\\n"}',
  '12-19 02:16:11.300  9007  9007 I Capacitor/Console: File: https://localhost/assets/x.js - Line 2 - Msg: DECANTI_OCR_CHECK PASS core=plain ms=2172 text=A B',
  '12-19 02:16:11.350  9007  9007 V Capacitor: callback: 2, pluginId: Filesystem, methodName: appendFile, methodData: {"data":"DECANTI_OCR_CHECK PASS core=plain ms=2172 text=A B\\n"}',
].join('\n')

test('the emulator script counts each OCR result once, not once per logcat echo', () => {
  const script = execFileSync('bash', ['-c', 'grep -E "^ocr_results\\(\\)|^ocr_lines\\(\\)" scripts/emu-screenshots.sh'], { encoding: 'utf8' })
  const out = execFileSync(
    'bash',
    ['-c', `adb() { cat; }; ${script}\nprintf '%s\\n' "$LOGCAT" | ocr_results\nprintf '%s\\n' "$LOGCAT" | ocr_lines`],
    { encoding: 'utf8', env: { ...process.env, LOGCAT } },
  )
  const lines = out.trim().split('\n')
  assert.equal(lines[0].startsWith('DECANTI_OCR_CHECK PASS core=simd'), true)
  assert.equal(lines[1].startsWith('DECANTI_OCR_CHECK PASS core=plain'), true)
  assert.equal(lines.length, 3, 'two results and then their count')
  assert.equal(lines[2], '2')
})

test('fetch reads the OCR evidence inside a zipped artifact', () => {
  const py = `
import io, sys, zipfile
sys.path.insert(0, 'scripts/codemagic')
import native_checks as n
def zipped(log):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        z.writestr('screenshots/Android-emulator-light-ocr.png', b'x')
        z.writestr('screenshots/ocr-check.log', log)
    return b.getvalue()
def run(log):
    data = zipped(log)
    n.cm = lambda *a, **k: data
    build = {'status': 'finished', 'fileWorkflowId': 'w', 'buildActions': [], 'artefacts': [{'name': 'a.zip', 'url': 'u'}]}
    import contextlib, os, tempfile
    with contextlib.redirect_stdout(io.StringIO()):
        return n.fetch('id', tempfile.mkdtemp(), {'ocr'}, build)
both = 'Android emulator light: DECANTI_OCR_CHECK PASS core=simd ms=1 text=a\\nAndroid emulator light: DECANTI_OCR_CHECK PASS core=plain ms=1 text=a\\n'
print(run(both), run('Android emulator light: DECANTI_OCR_CHECK PASS core=simd ms=1 text=a\\n'), run(''))
`
  const out = execFileSync('python3', ['-I', '-c', py], { encoding: 'utf8' }).trim()
  assert.equal(out, '0 1 1', 'both cores pass; one core missing fails; no lines fails')
})
