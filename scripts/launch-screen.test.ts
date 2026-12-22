import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import config from '../capacitor.config.ts'
import { androidLaunch, iosLaunch } from './launch-layout.mjs'

// The native launch screens follow the phone's light/dark setting and hand over
// to the launch overlay without a jump (#481).

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const VARIANTS = {
  light: { background: '#ffffff', wordmark: 'public/brand/wordmark-light.png', other: 'public/brand/wordmark-red.png' },
  dark: { background: '#12080c', wordmark: 'public/brand/wordmark-red.png', other: 'public/brand/wordmark-light.png' },
} as const

/** The picture trimmed to the wordmark, small, on grey, as raw pixels. */
async function thumbnail(path: string): Promise<Buffer> {
  const trimmed = await sharp(path).trim({ background: '#00000000' }).png().toBuffer()
  return sharp(trimmed).resize(240, 100, { fit: 'fill' }).flatten({ background: '#808080' }).raw().toBuffer()
}

async function difference(a: string, b: string): Promise<number> {
  const [x, y] = await Promise.all([thumbnail(a), thumbnail(b)])
  return x.reduce((sum, value, i) => sum + Math.abs(value - y[i]), 0) / x.length
}

async function assertWordmark(path: string, variant: keyof typeof VARIANTS) {
  const { wordmark, other } = VARIANTS[variant]
  assert.ok(existsSync(path), `${path} is missing`)
  const right = await difference(path, join(ROOT, wordmark))
  const wrong = await difference(path, join(ROOT, other))
  assert.ok(right < 4 && wrong > right * 3, `${path} doesn't show ${wordmark} (${right.toFixed(1)} from it, ${wrong.toFixed(1)} from the other)`)
}

for (const variant of ['light', 'dark'] as const) {
  test(`iOS ${variant} launch screen: its own background and wordmark`, async () => {
    const { background, images } = iosLaunch(variant)
    assert.equal(background, VARIANTS[variant].background)
    assert.equal(images.length, 2, '@2x and @3x')
    for (const image of images) await assertWordmark(image, variant)
  })

  test(`Android ${variant} splash: its own background, and the whole wordmark inside the circle Android shows`, async () => {
    const { background, icon, square, circle } = androidLaunch(variant)
    assert.equal(background, VARIANTS[variant].background)
    await assertWordmark(icon, variant)

    const { data, info } = await sharp(icon).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true })
    assert.equal(info.width, info.height)
    const radius = (circle / 2 / square) * info.width
    const cut = data.reduce((count, alpha, i) => {
      const x = (i % info.width) + 0.5 - info.width / 2
      const y = Math.floor(i / info.width) + 0.5 - info.height / 2
      return alpha > 0 && Math.hypot(x, y) > radius ? count + 1 : count
    }, 0)
    assert.equal(cut, 0, 'pixels of the wordmark outside the circle')
  })
}

test('the overlay draws the wordmark at the launch screen size, with no fade-in', async () => {
  const css = readFileSync(join(ROOT, 'src/index.css'), 'utf8')
  const rule = (selector: string) => css.match(new RegExp(`\\n${selector} \\{([^}]*)\\}`))?.[1] ?? ''
  const { widthShare, maxWidth } = iosLaunch('light')
  assert.match(rule('\\.app-launch-logo'), new RegExp(`width: min\\(${widthShare * 100}vw, ${maxWidth}px\\);`))
  assert.doesNotMatch(css, /app-launch-mark-in/)
  assert.doesNotMatch(rule('\\.app-launch-logo') + rule('\\.app-launch-overlay'), /animation|opacity: 0/)

  const { icon, square } = androidLaunch('light')
  const { info } = await sharp(icon).trim({ background: '#00000000' }).toBuffer({ resolveWithObject: true })
  const wordmark = await sharp(join(ROOT, 'public/brand/wordmark-light.png')).trim({ background: '#00000000' }).toBuffer({ resolveWithObject: true })
  const drawn = Number(rule('\\.app-launch-logo--android').match(/width: (\d+)px/)?.[1])
  const visible = drawn * (wordmark.info.width / 1823)
  assert.ok(Math.abs(info.width / (1152 / square) - visible) < 1, 'Android splash and overlay widths')
})

test('nothing paints one fixed colour over the light and dark launch screens', () => {
  assert.equal(config.ios?.backgroundColor, undefined)
  assert.equal(config.plugins?.SplashScreen?.backgroundColor, undefined)
  assert.equal(config.plugins?.StatusBar?.style, 'DEFAULT')
  for (const folder of ['values', 'values-v31']) {
    const styles = readFileSync(join(ROOT, `android/app/src/main/res/${folder}/styles.xml`), 'utf8')
    assert.doesNotMatch(styles, /android:background">@drawable/, `${folder}: a full-screen bitmap can stretch`)
  }
})

// The simulator script, with a stand-in for xcrun: no Mac, no build.
const XCRUN = `#!/usr/bin/env python3
import json, os, signal, sys, time
args = sys.argv[1:]
root = os.environ["FAKE_ROOT"]
with open(root + "/calls.log", "a") as f: f.write(" ".join(args[1:]) + "\\n")
a = args[1:]
if a[0] == "list" and "-j" in a:
    print(json.dumps({"devices": {"com.apple.CoreSimulator.SimRuntime.iOS-26-0": [{"name": "iPhone SE (3rd generation)", "udid": "U-1"}]}}))
elif a[0] == "list":
    print("    iPhone SE (3rd generation) (U-1) (Booted)")
elif a[0] == "get_app_container":
    print(root + "/data")
elif a[0] == "launch":
    out = next(x.split("=", 1)[1] for x in a if x.startswith("--stdout="))
    with open(out, "a") as f: f.write("DECANTI_SCREEN opened=" + open(root + "/data/Documents/screenshot-start.txt").read() + "\\n")
elif a[0] == "io" and a[2] == "screenshot":
    open(a[3], "w").write("png")
elif a[0] == "io" and a[2] == "recordVideo":
    def stop(*_):
        if not os.environ.get("FAKE_NO_VIDEO"): open(a[-1], "w").write("video")
        sys.exit(0)
    if signal.getsignal(signal.SIGINT) != signal.SIG_IGN: signal.signal(signal.SIGINT, stop)
    print("Recording started", file=sys.stderr, flush=True)
    time.sleep(30)
`

function runSimulatorScript(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'sim-launch-'))
  mkdirSync(join(dir, 'bin'))
  mkdirSync(join(dir, 'data'))
  mkdirSync(join(dir, 'build/sim/Debug-iphonesimulator/App.app'), { recursive: true })
  writeFileSync(join(dir, 'bin/xcrun'), XCRUN)
  writeFileSync(join(dir, 'bin/sleep'), '#!/bin/sh\nexec /bin/sleep 0.05\n')
  chmodSync(join(dir, 'bin/xcrun'), 0o755)
  chmodSync(join(dir, 'bin/sleep'), 0o755)
  const run = spawnSync('bash', [join(ROOT, 'scripts/sim-screenshots.sh')], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 25_000,
    env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, CM_BUILD_DIR: dir, FAKE_ROOT: dir, ...env },
  })
  return { run, calls: readFileSync(join(dir, 'calls.log'), 'utf8').split('\n'), shots: join(dir, 'screenshots') }
}

test('SIM_SCREENS=launch records a fresh install in light and in dark', () => {
  const { run, calls, shots } = runSimulatorScript({ SIM_SCREENS: 'launch' })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  for (const appearance of ['light', 'dark']) {
    const name = `iPhone-SE-3rd-generation-${appearance}-launch`
    assert.equal(readFileSync(join(shots, `${name}.mp4`), 'utf8'), 'video')
    assert.ok(existsSync(join(shots, `${name}.png`)))
    const from = calls.indexOf(`ui U-1 appearance ${appearance}`)
    const steps = calls.slice(from).map((call) => call.split(' ')).map(([verb, , what]) => (verb === 'io' ? what : verb))
    assert.deepEqual(
      steps.slice(0, 7),
      ['ui', 'uninstall', 'install', 'get_app_container', 'recordVideo', 'launch', 'screenshot'],
      'the recording starts before the app does',
    )
  }
  assert.match(readFileSync(join(ROOT, 'codemagic.yaml'), 'utf8'), /- screenshots\/\*\.mp4/)
})

test('SIM_SCREENS=launch fails when no recording was saved', () => {
  const { run } = runSimulatorScript({ SIM_SCREENS: 'launch', SIM_APPEARANCES: 'light', FAKE_NO_VIDEO: '1' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /no recording was saved/)
})

// scripts/launch_frames.py reads the recordings, so its verdicts need proof too.
const canReadFrames = spawnSync('python3', ['-c', 'import numpy, PIL']).status === 0

test('launch_frames.py passes a steady launch and names every fault', { skip: canReadFrames ? false : 'needs numpy and Pillow' }, () => {
  const out = execFileSync('python3', ['-c', `
import sys, json
sys.path.insert(0, ${JSON.stringify(join(ROOT, 'scripts'))})
import numpy as np
from launch_frames import look, judge
WHITE, WINE = (255, 255, 255), (18, 8, 12)
def frame(bg=WHITE, mark=630, text=None, full=True):
    px = np.zeros((1334, 750, 3), np.uint8); px[:] = bg
    ink = (18, 8, 12) if bg == WHITE else (255, 255, 255)
    px[12:30, 340:410] = text or ink
    if mark: px[667 - mark // 5:667 + mark // 5, 375 - mark // 2:375 + mark // 2] = (163, 40, 60)
    if not full: px[:, :40] = np.random.default_rng(1).integers(0, 255, (1334, 40, 3))
    return look(px)
home, good, cellar = frame(full=False), frame(), frame(mark=700)
def verdict(frames, appearance="light"):
    return [p for _, p in judge(frames, appearance, 2)[2]]
dark = frame(WINE)
print(json.dumps({
  "steady": verdict([home, home] + [good] * 9 + [cellar] * 3),
  "steady dark": verdict([home] + [dark] * 9 + [cellar], "dark"),
  "zoom tail": verdict([home, frame(mark=600), frame(mark=606)] + [good] * 9),
  "dark flash": verdict([home, dark, dark] + [good] * 9),
  "jump": verdict([home] + [frame(mark=506)] * 4 + [good] * 9),
  "blink": verdict([home] + [good] * 4 + [frame(mark=0)] + [good] * 9),
  "status bar": verdict([home] + [frame(text=(255, 255, 255))] + [good] * 9),
}))
`], { encoding: 'utf8' })
  const verdicts = JSON.parse(out) as Record<string, string[]>
  for (const fine of ['steady', 'steady dark', 'zoom tail']) assert.deepEqual(verdicts[fine], [], fine)
  assert.match(verdicts['dark flash'].join(), /background is rgb\(18, 8, 12\)/)
  assert.equal(verdicts.jump.length, 4)
  assert.deepEqual(verdicts.blink, ['no wordmark'])
  assert.deepEqual(verdicts['status bar'], ['status bar text is none'])
})
