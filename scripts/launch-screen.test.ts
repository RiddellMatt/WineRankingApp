import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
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
    for (const image of images) {
      await assertWordmark(image, variant)
      // iOS shows black instead of a launch screen over 25 MB once decoded; the
      // old 2732x2732 one was 29.9 MB.
      const { width = 0, height = 0 } = await sharp(image).metadata()
      assert.ok(width * height * 4 < 10_000_000, `${image} is too large for a launch screen`)
    }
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
elif a[0] == "spawn":
    print(os.environ.get("FAKE_SYSTEM_LOG", ""))
elif a[0] == "launch":
    print(a[-1] + ": 1", flush=True)  # as simctl does; process 1 is always running
    out = next(x.split("=", 1)[1] for x in a if x.startswith("--stdout="))
    if os.environ.get("FAKE_CONSOLE"): open(out, "a").write(os.environ["FAKE_CONSOLE"] + "\\n")
    if not os.environ.get("FAKE_SILENT"):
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

// Notes each codesign call in the same log; FAKE_NO_SEAL makes the signing fail.
const CODESIGN = `#!/bin/sh
echo "codesign $*" >> "$FAKE_ROOT/calls.log"
[ -z "$FAKE_NO_SEAL" ]
`

function runSimulatorScript(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'sim-launch-'))
  mkdirSync(join(dir, 'bin'))
  mkdirSync(join(dir, 'data'))
  mkdirSync(join(dir, 'build/sim/Debug-iphonesimulator/App.app'), { recursive: true })
  writeFileSync(join(dir, 'bin/xcrun'), XCRUN)
  writeFileSync(join(dir, 'bin/sleep'), '#!/bin/sh\nexec /bin/sleep 0.05\n')
  writeFileSync(join(dir, 'bin/codesign'), CODESIGN)
  writeFileSync(join(dir, 'bin/xattr'), '#!/bin/sh\n')
  for (const tool of ['xcrun', 'sleep', 'codesign', 'xattr']) chmodSync(join(dir, 'bin', tool), 0o755)
  const run = spawnSync('bash', [join(ROOT, 'scripts/sim-screenshots.sh')], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 25_000,
    env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, CM_BUILD_DIR: dir, FAKE_ROOT: dir, ...env },
  })
  return { run, calls: existsSync(join(dir, 'calls.log')) ? readFileSync(join(dir, 'calls.log'), 'utf8').split('\n') : [], shots: join(dir, 'screenshots') }
}

test('SIM_SCREENS=launch records a fresh install, then a second launch, in light and in dark', () => {
  const { run, calls, shots } = runSimulatorScript({ SIM_SCREENS: 'launch' })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.doesNotMatch(run.stdout, /== Warnings/)
  // Unsealed, iOS shows a black launch screen: sealed and checked before any install.
  const sealed = calls.findIndex((call) => call.startsWith('codesign --force --deep --sign - '))
  const checked = calls.findIndex((call) => call.startsWith('codesign --verify'))
  assert.ok(sealed >= 0 && sealed < checked && checked < calls.findIndex((call) => call.startsWith('install ')))
  for (const appearance of ['light', 'dark']) {
    for (const launch of ['launch', 'launch-again']) {
      const name = `iPhone-SE-3rd-generation-${appearance}-${launch}`
      assert.equal(readFileSync(join(shots, `${name}.mp4`), 'utf8'), 'video')
      for (const file of [`${name}.png`, `${name}-early.png`, `${name}-system.log`]) assert.ok(existsSync(join(shots, file)), file)
    }
    const from = calls.indexOf(`ui U-1 appearance ${appearance}`)
    const steps = calls.slice(from).map((call) => call.split(' ')).map(([verb, , what]) => (verb === 'io' ? what : verb))
    assert.deepEqual(
      steps.slice(0, 14),
      [
        ...['ui', 'uninstall', 'install', 'get_app_container', 'recordVideo', 'launch', 'screenshot', 'screenshot', 'spawn'],
        ...['terminate', 'recordVideo', 'launch', 'screenshot', 'screenshot'],
      ],
      'each recording starts before the app does, and the second launch keeps the install',
    )
  }
  assert.match(readFileSync(join(ROOT, 'codemagic.yaml'), 'utf8'), /- screenshots\/\*\.mp4/)
})

test('the simulator script stops if the app cannot be sealed, and warns when iOS could not draw the launch screen', () => {
  const unsealed = runSimulatorScript({ SIM_SCREENS: 'launch', FAKE_NO_SEAL: '1' })
  assert.notEqual(unsealed.run.status, 0)
  assert.ok(!unsealed.calls.some((call) => call.startsWith('launch ')), 'nothing was launched')

  const { run } = runSimulatorScript({ SIM_SCREENS: 'launch', SIM_APPEARANCES: 'light', FAKE_SYSTEM_LOG: 'splashboardd: Error generating launch image for com.northline.decanti' })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.match(run.stdout, /light launch: iOS couldn't draw the launch screen/)
})

test('SIM_SCREENS=launch fails when no recording was saved', () => {
  const { run } = runSimulatorScript({ SIM_SCREENS: 'launch', SIM_APPEARANCES: 'light', FAKE_NO_VIDEO: '1' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /no recording was saved/)
})

test('SIM_STILLS adds timed stills and a timeline of the app console to each launch, and is off by default (#570)', () => {
  const { run, shots } = runSimulatorScript({
    SIM_SCREENS: 'launch', SIM_APPEARANCES: 'light', SIM_STILLS: '3 6', FAKE_CONSOLE: '⚡️  To Native ->  SplashScreen hide 1',
  })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  for (const launch of ['launch', 'launch-again']) {
    const name = `iPhone-SE-3rd-generation-light-${launch}`
    const timeline = readFileSync(join(shots, `${name}-timeline.log`), 'utf8')
    assert.match(timeline, /^\+\d+\.\d\ds app: ⚡️ {2}To Native -> {2}SplashScreen hide 1$/m)
    for (const at of [3, 6]) {
      assert.ok(existsSync(join(shots, `${name}-t${at}s.png`)))
      assert.match(timeline, new RegExp(`^\\+\\d+\\.\\d\\ds still: ${name}-t${at}s\\.png, done at \\+\\d+\\.\\d\\ds$`, 'm'))
    }
  }
  assert.match(run.stdout, /seconds after the launch\n(.*\n)*\+.*SplashScreen hide 1/, 'the step log has it too')
  assert.doesNotMatch(run.stdout, /NO TIMELINE/)

  const plain = runSimulatorScript({ SIM_SCREENS: 'launch', SIM_APPEARANCES: 'light' })
  assert.deepEqual(readdirSync(plain.shots).filter((file) => /-t\d+s\.png$|timeline/.test(file)), [])
})

test('SIM_STILLS warns about a timeline with none of the app console, even though it has its stills (#570)', () => {
  const { run, shots } = runSimulatorScript({
    SIM_SCREENS: 'launch', SIM_APPEARANCES: 'light', SIM_STILLS: '1', OPEN_WAIT: '1', FAKE_SILENT: '1',
  })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  const warnings = run.stdout.split('== Warnings')[1] ?? ''
  for (const launch of ['launch', 'launch-again']) {
    const name = `iPhone-SE-3rd-generation-light-${launch}`
    assert.match(readFileSync(join(shots, `${name}-timeline.log`), 'utf8'), /still: /)
    assert.match(warnings, new RegExp(`light ${launch}: NO TIMELINE\\. ${name}-timeline\\.log`))
  }
})

test('SIM_STILLS stops the run at once when it would check nothing (#570)', () => {
  for (const [env, why] of [
    [{ SIM_SCREENS: 'launch', SIM_STILLS: '3,6' }, /takes whole seconds/],
    [{ SIM_SCREENS: 'cellar', SIM_STILLS: '3' }, /only works with SIM_SCREENS=launch/],
  ] as const) {
    const { run } = runSimulatorScript(env)
    assert.equal(run.status, 1)
    assert.match(run.stderr, why)
  }
})

// scripts/launch_frames.py reads the recordings, so its verdicts need proof too.
// Without its tools these tests are skipped, loudly; LAUNCH_FRAMES_REQUIRED=1
// fails them instead.
const missing = (
  [
    ['numpy', ['python3', ['-c', 'import numpy']]],
    ['Pillow', ['python3', ['-c', 'import PIL']]],
    ['ffmpeg', ['ffmpeg', ['-version']]],
  ] as const
).filter(([, [command, args]]) => spawnSync(command, args).status !== 0).map(([name]) => name)
const framesRequired = process.env.LAUNCH_FRAMES_REQUIRED === '1'
const skipFrames = missing.length && !framesRequired ? `needs ${missing.join(', ')}` : false
if (missing.length) {
  process.stderr.write(`LAUNCH-FRAME TESTS DID NOT RUN: missing ${missing.join(', ')}${framesRequired ? ' (LAUNCH_FRAMES_REQUIRED=1, so they fail)' : ''}\n`)
}
const framesTest = (name: string, body: () => void) =>
  test(name, { skip: skipFrames }, () => {
    assert.deepEqual(missing, [], 'the launch-frame tests need these')
    body()
  })

// Made-up 375×667 pt frames at 2x, with the wordmark that ships. `mark` is its
// picture's width (630 is the launch screen's 84%), `dx` and `dy` move it off
// centre, `strength` is its opacity; a band is [first row, row after the last,
// colour].
const FRAMES_PY = `
import sys, json
sys.path.insert(0, ${JSON.stringify(join(ROOT, 'scripts'))})
import numpy as np
from PIL import Image
from launch_frames import look, judge
WHITE, WINE, BLACK = (255, 255, 255), (18, 8, 12), (0, 0, 0)
ASSETS = ${JSON.stringify(join(ROOT, 'ios/App/App/Assets.xcassets/LaunchWordmark.imageset'))}
def wordmark(bg):
    return Image.open(f"{ASSETS}/launch-wordmark-{'light' if bg == WHITE else 'dark'}@3x.png").convert('RGBA')
def pixels(bg=WHITE, mark=630, text=None, full=True, strength=1.0, band=None, dx=0, dy=0):
    im = Image.new('RGBA', (750, 1334), bg + (255,))
    if mark:
        logo = wordmark(bg).resize((mark, round(mark * 762 / 1823)), Image.LANCZOS)
        logo.putalpha(logo.getchannel('A').point(lambda a: round(a * strength)))
        im.alpha_composite(logo, (375 - logo.width // 2 + dx, 667 - logo.height // 2 + dy))
    px = np.array(im.convert('RGB'))
    if band: px[band[0]:band[1]] = band[2]
    px[12:30, 340:410] = text or ((18, 8, 12) if bg == WHITE else (255, 255, 255))
    if not full: px[:, :40] = np.random.default_rng(1).integers(0, 255, (1334, 40, 3))
    return px
def cellar_pixels(bg):
    """The first screen: rows of text down the page, on flat side edges."""
    px = pixels(bg=bg, mark=0)
    ink = (30, 30, 30) if bg == WHITE else (235, 225, 228)
    for top in range(150, 1260, 70):
        for left in range(30, 690, 90):
            px[top:top + 28, left:left + 60] = ink
    return px
def frame(**kw):
    return look(pixels(**kw), 2)
def cellar(bg):
    return look(cellar_pixels(bg), 2)
def opening(bg):
    """The home screen, then the last of the zoom."""
    return [look(home_pixels(), 2), look(zoom_pixels((2, 0, 750, 1334), bg=bg), 2)]
def scene(bg, frames):
    """The home screen and the end of the zoom, then five good frames, the given ones, five good ones and the cellar."""
    good = [frame(bg=bg)] * 5
    return opening(bg) + good + frames + good + [cellar(bg)] * 3
def after(bg, frames):
    """A good launch with the given frames after the last wordmark frame."""
    return scene(bg, []) [:-3] + [frame(bg=bg, mark=0)] + frames + [cellar(bg)] * 3
def verdict(frames, appearance):
    return [[i, p] for i, p in judge(frames, appearance, 2)[2]]
def home_pixels():
    """A home screen: icons and a dock on a black wallpaper."""
    px = np.zeros((1334, 750, 3), np.uint8)
    px[1190:] = (32, 34, 36)
    for n in range(8):
        x, y = 40 + 180 * (n % 4), 70 + 170 * (n // 4)
        px[y:y + 120, x:x + 120] = ((230, 230, 235), (40, 120, 220), (60, 200, 90), (200, 90, 40))[n % 4]
    return px
def zoom_pixels(box, **kw):
    """The app, drawn as pixels(**kw) does, scaled into this box over the dimmed home screen."""
    px = (home_pixels() * 0.6).astype(np.uint8)
    x0, y0, x1, y1 = box
    px[y0:y1, x0:x1] = np.array(Image.fromarray(pixels(**kw)).resize((x1 - x0, y1 - y0), Image.LANCZOS))
    return px
# Growing out of the icon; the last three leave only slivers, at the left, top and bottom.
ZOOM = [(430, 190, 630, 520), (130, 110, 735, 1240), (20, 30, 750, 1320), (5, 6, 750, 1330), (2, 2, 750, 1332), (2, 0, 750, 1334)]
def zoom(**kw):
    return [look(zoom_pixels(box, **kw), 2) for box in ZOOM]
def zoomed(bg, launch, card=None):
    """The home screen, the zoom, the given launch frames and the cellar."""
    return [look(home_pixels(), 2)] + zoom(bg=bg, **(card or {})) + launch + [cellar(bg)] * 3
`

function runFramesPython(script: string) {
  return JSON.parse(execFileSync('python3', ['-c', FRAMES_PY + script], { encoding: 'utf8' }))
}

framesTest('launch_frames.py passes a clean launch in each appearance and names every fault', () => {
  const verdicts = runFramesPython(`
out = {}
for appearance, bg, other, band in (("light", WHITE, WINE, WINE), ("dark", WINE, WHITE, WHITE)):
    good = frame(bg=bg)
    # The overlay's own fade: the wordmark weakens and never comes back.
    fade = [frame(bg=bg, strength=s) for s in (0.95, 0.8, 0.6, 0.45)]
    out[appearance] = {
        "clean": verdict(scene(bg, [good] * 3), appearance),
        "clean fade-out": verdict(scene(bg, [])[:-3] + fade + [cellar(bg)] * 3, appearance),
        "top band": verdict(scene(bg, [frame(bg=bg, band=(0, 100, band))] * 5), appearance),
        "bottom band": verdict(scene(bg, [frame(bg=bg, band=(1268, 1334, band))] * 5), appearance),
        "faded": verdict(scene(bg, [frame(bg=bg, strength=0.4)] * 5), appearance),
        "flash in the launch": verdict(scene(bg, [frame(bg=other)] * 5), appearance),
        "flat after": verdict(after(bg, [frame(bg=other, mark=0)] * 5), appearance),
        "jump": verdict(scene(bg, [frame(bg=bg, mark=506)] * 4), appearance),
        "blink": verdict(scene(bg, [frame(bg=bg, mark=0)]), appearance),
        "status bar": verdict(scene(bg, [frame(bg=bg, text=(255, 255, 255) if bg == WHITE else (0, 0, 0))]), appearance),
    }
out["dark"]["black after"] = verdict(after(WINE, [frame(bg=BLACK, mark=0, text=BLACK)] * 5), "dark")
print(json.dumps(out))
`) as Record<'light' | 'dark', Record<string, [number, string][]>>

  // The frames put in are numbers 7 to 11 (the flat ones after the launch, 13 to 17).
  const five = (verdict: [number, string][], fault: RegExp, first: number, name: string) => {
    assert.deepEqual([...new Set(verdict.map(([i]) => i))], [0, 1, 2, 3, 4].map((n) => first + n), name)
    for (const [, text] of verdict) assert.match(text, fault, name)
  }
  for (const appearance of ['light', 'dark'] as const) {
    const found = verdicts[appearance]
    for (const fine of ['clean', 'clean fade-out']) assert.deepEqual(found[fine], [], `${appearance} ${fine}`)
    five(found['top band'], /band of another colour at the top/, 7, `${appearance} top band`)
    five(found['bottom band'], /band of another colour at the bottom/, 7, `${appearance} bottom band`)
    five(found.faded, appearance === 'light' ? /faded, to 40%/ : /faded, to 40%|no wordmark/, 7, `${appearance} faded`)
    five(found['flash in the launch'], /background is|status bar|wordmark/, 7, `${appearance} flash`)
    five(found['flat after'], appearance === 'light' ? /whole frame is dark/ : /whole frame is white/, 13, `${appearance} flat after`)
    assert.equal(found.jump.length, 4)
    assert.deepEqual(found.blink.map(([, text]) => text), ['no wordmark'])
    assert.deepEqual(found['status bar'].map(([, text]) => text), ['status bar text is none'])
  }
  five(verdicts.dark['black after'], /whole frame is black/, 13, 'dark black after')
})

framesTest('launch_frames.py ends with its verdict, fails on a fault and saves the frame', () => {
  const dir = mkdtempSync(join(tmpdir(), 'launch-frames-'))
  runFramesPython(`
import subprocess, os
for appearance, bg, other in (("light", WHITE, WINE), ("dark", WINE, WHITE)):
    for name, flash in (("clean", []), ("flash", [pixels(bg=other, mark=0)] * 3)):
        frames = [pixels(bg=bg)] * 20 + [cellar_pixels(bg)] * 2 + flash + [cellar_pixels(bg)] * 2
        folder = ${JSON.stringify(dir)} + f"/{name}-{appearance}"
        os.makedirs(folder)
        for i, px in enumerate(frames): Image.fromarray(px).save(f"{folder}/{i:03d}.png")
        subprocess.run(["ffmpeg", "-loglevel", "error", "-i", folder + "/%03d.png", "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", folder + "-launch.mp4"], check=True)
print("null")
`)
  for (const appearance of ['light', 'dark']) {
    for (const name of ['clean', 'flash']) {
      const video = join(dir, `${name}-${appearance}-launch.mp4`)
      const run = spawnSync('python3', [join(ROOT, 'scripts/launch_frames.py'), video], { encoding: 'utf8' })
      const lines = run.stdout.trim().split('\n')
      const faults = lines.filter((line) => line.startsWith('PROBLEM'))
      const passes = name === 'clean'
      assert.equal(run.status, passes ? 0 : 1, run.stdout + run.stderr)
      assert.equal(lines.at(-1), passes ? 'LAUNCH_FRAMES PASS' : 'LAUNCH_FRAMES FAIL')
      assert.equal(faults.length, passes ? 0 : 3, run.stdout)
      for (const fault of faults) {
        assert.match(fault, /^PROBLEM frame \d+ \([\d.]+s\): the whole frame is (dark|white), after the launch/)
        assert.ok(existsSync(fault.match(/\[(.+)\]$/)?.[1] ?? ''), fault)
      }
    }
  }
  const unreadable = spawnSync('python3', [join(ROOT, 'scripts/launch_frames.py'), join(dir, 'none-light-launch.mp4')], { encoding: 'utf8' })
  assert.equal(unreadable.status, 1)
  assert.equal(unreadable.stdout.trim().split('\n').at(-1), 'LAUNCH_FRAMES FAIL')
})

// A recorder that writes a frame only when the screen changes can save the still
// launch screen as one frame and the cellar as many (#481).
framesTest('launch_frames.py judges the launch the same however few frames it has', () => {
  const found = runFramesPython(`
out = {}
for appearance, bg, other in (("light", WHITE, WINE), ("dark", WINE, WHITE)):
    good, page = frame(bg=bg), cellar(bg)
    # The overlay, as given, fading into the cellar.
    def fade(**overlay):
        return [look(np.rint(pixels(bg=bg, **overlay) * (1 - a) + cellar_pixels(bg) * a).astype(np.uint8), 2) for a in (0.05, 0.2, 0.5, 0.8)]
    for n in (1, 3, 10):
        def run(fault=(), tail=(), launch=None, **overlay):
            launch = launch or [good] * n + list(fault) + ([good] if fault else [])
            return verdict(opening(bg) + launch + fade(**overlay) + list(tail) + [page] * 40, appearance)
        def wrong(**how):
            """The launch screen and the overlay both draw it wrong."""
            return run(launch=[frame(bg=bg, **how)] * n, **how)
        out[f"{appearance} {n}"] = {
            "clean": run(),
            "top band": run([frame(bg=bg, band=(0, 100, other))]),
            "bottom band": run([frame(bg=bg, band=(1268, 1334, other))]),
            "middle band": run([frame(bg=bg, band=(200, 260, other))]),
            "faded": run([frame(bg=bg, strength=0.4)]),
            "flash": run([frame(bg=other)]),
            "flat after": run(tail=[page, frame(bg=other, mark=0)]),
            "jump": run([frame(bg=bg, mark=506)]),
            "moved": run([frame(bg=bg, dy=40)]),
            "blink": run([frame(bg=bg, mark=0)]),
            "status bar": run([frame(bg=bg, text=WHITE if bg == WHITE else BLACK)]),
            "wrong size": wrong(mark=700),
            "too small": wrong(mark=600),
            "too low": wrong(dy=10),
            "off to a side": wrong(dx=10),
            # Right on the launch screen, wrong from then on.
            "overlay wrong size": run(launch=[good] + [frame(bg=bg, mark=506)] * n),
            "overlay moved": run(launch=[good] + [frame(bg=bg, dy=40)] * n),
            "overlay band": run(launch=[good] + [frame(bg=bg, band=(200, 260, other))] * n),
            "overlay background": run(launch=[good] + [frame(bg=other)] * n),
            "no wordmark at all": run(launch=[frame(bg=bg, mark=0)] * n),
        }
    if appearance == "dark":
        out["dark 1"]["black after"] = verdict([frame(bg=bg), frame(bg=BLACK, mark=0, text=BLACK), page], "dark")
print(json.dumps(out))
`) as Record<string, Record<string, [number, string][]>>

  assert.equal(Object.keys(found).length, 6)
  for (const [recording, { clean, ...faults }] of Object.entries(found)) {
    assert.deepEqual(clean, [], `${recording} clean`)
    for (const [name, problems] of Object.entries(faults)) assert.ok(problems.length > 0, `${recording} ${name}: passed`)
    for (const [, text] of faults['wrong size']) assert.match(text, /^wordmark at .*, not /, `${recording} wrong size`)
  }
})

// The zoom from the home-screen icon is not the launch: it ends when no home
// screen is left at any edge (#481).
framesTest('launch_frames.py starts the launch where the zoom from the icon ends, and judges the zoom card', () => {
  const found = runFramesPython(`
out = {}
for appearance, bg, other in (("light", WHITE, WINE), ("dark", WINE, WHITE)):
    good = [frame(bg=bg)] * 5
    def run(launch=good, card=None):
        start, end, problems, line = judge(zoomed(bg, launch, card), appearance, 2)
        return {"start": start, "line": line, "problems": [[i, p] for i, p in problems]}
    def then(**kw):
        """One wrong frame as soon as the zoom is over, with no home screen in it."""
        return run([frame(bg=bg, **kw)] + good)
    out[appearance] = {
        "clean": run(),
        "one smaller frame": then(mark=606),
        "resized": then(mark=506),
        "shifted": then(dy=40),
        "faded": then(strength=0.4),
        "missing": then(mark=0),
        "top band": then(band=(0, 100, other)),
        "black top band": then(band=(0, 100, BLACK)),
        "bottom band": then(band=(1268, 1334, other)),
        "black bottom band": then(band=(1268, 1334, BLACK)),
        "black system launch screen": run([look(pixels(bg=BLACK, mark=0, text=WHITE), 2)] * 3 + good),
        "other colour launch screen": run([frame(bg=other)] * 3 + good),
        "flat after": run(good + [cellar(bg), frame(bg=BLACK, mark=0, text=BLACK)]),
    }
    for name, colour, mark in (("black card", BLACK, 0), ("other colour card", other, 630), ("empty card", bg, 0)):
        frames = [look(home_pixels(), 2)] + [look(zoom_pixels(box, bg=colour, mark=mark), 2) for box in ZOOM] + good + [cellar(bg)] * 3
        start, end, problems, line = judge(frames, appearance, 2)
        out[appearance][name] = {"start": start, "line": line, "problems": [[i, p] for i, p in problems]}
print(json.dumps(out))
`) as Record<'light' | 'dark', Record<string, { start: number; line: string; problems: [number, string][] }>>

  for (const [appearance, colour] of [['light', '255, 255, 255'], ['dark', '18, 8, 12']] as const) {
    const { clean, ...faults } = found[appearance]
    assert.deepEqual(clean.problems, [], `${appearance} clean`)
    // Frame 0 is the home screen and 1 to 6 the zoom.
    assert.equal(clean.start, 7, `${appearance}: the first frame with no home screen at an edge`)
    assert.equal(clean.line, `LAUNCH_ZOOM ${appearance}: card rgb(${colour}), wordmark seen in 5 of 5 frames`)
    for (const [name, { problems }] of Object.entries(faults)) assert.ok(problems.length > 0, `${appearance} ${name}: passed`)
    for (const name of ['one smaller frame', 'resized', 'shifted', 'faded', 'missing', 'top band', 'black top band', 'bottom band', 'black bottom band']) {
      assert.ok(faults[name].problems.some(([i]) => i === 7), `${appearance} ${name}: the frame after the zoom`)
    }
    // A black card can't be told from this black wallpaper: it fails all the same.
    assert.match(faults['black card'].line, /no zoom from the icon found$/)
    assert.deepEqual(faults['black card'].problems.map(([, text]) => text), ['no zoom card could be told from the home screen before the launch'])
    assert.match(faults['empty card'].line, /wordmark seen in 0 of 5 frames$/)
    assert.deepEqual(faults['empty card'].problems.map(([, text]) => text), ["no wordmark on the zoom's card"])
    assert.ok(faults['other colour card'].problems.every(([, text]) => text.startsWith("the zoom's card is rgb")))
  }
})

// The simulator's recorder can give two frames one time; ffmpeg then guesses
// times that run backwards (#481).
framesTest('launch_frames.py reads a recording with a zoom and repeated frame times', () => {
  const dir = mkdtempSync(join(tmpdir(), 'launch-times-'))
  runFramesPython(`
import subprocess, os
for appearance, bg, other in (("light", WHITE, WINE), ("dark", WINE, WHITE)):
    for name, flash in (("clean", []), ("flash", [pixels(bg=other)])):
        zooming = [zoom_pixels(box, bg=bg) for box in ZOOM]
        frames = [home_pixels()] * 2 + zooming + [pixels(bg=bg)] * 6 + flash + [pixels(bg=bg)] * 12 + [cellar_pixels(bg)] * 4
        folder = ${JSON.stringify(dir)} + f"/{name}-{appearance}"
        os.makedirs(folder)
        for i, px in enumerate(frames): Image.fromarray(px).save(f"{folder}/{i:03d}.png")
        ffmpeg = ["ffmpeg", "-loglevel", "error"]
        subprocess.run(ffmpeg + ["-i", folder + "/%03d.png", "-c:v", "libx264", "-crf", "10", "-bf", "2", "-pix_fmt", "yuv420p", folder + "-plain.mp4"], check=True)
        # Times rounded so that pairs of frames share one.
        subprocess.run(ffmpeg + ["-i", folder + "-plain.mp4", "-c", "copy", "-bsf:v", "setts=pts=if(eq(N\\,0)\\,PTS\\,floor(PTS/1024)*1024+6400)", folder + "-launch.mp4"], check=True)
print("null")
`)
  for (const appearance of ['light', 'dark']) {
    for (const name of ['clean', 'flash']) {
      const video = join(dir, `${name}-${appearance}-launch.mp4`)
      const guessed = spawnSync('ffmpeg', ['-hide_banner', '-i', video, '-vf', 'showinfo', '-fps_mode', 'passthrough', '-f', 'null', '-'], { encoding: 'utf8' })
      const times = [...guessed.stderr.matchAll(/pts_time:([\d.]+)/g)].map((found) => Number(found[1]))
      assert.ok(times.some((time, i) => time < times[i - 1]), "the recording must make ffmpeg's times run backwards")

      const run = spawnSync('python3', [join(ROOT, 'scripts/launch_frames.py'), video], { encoding: 'utf8' })
      const lines = run.stdout.trim().split('\n')
      assert.equal(lines.at(-1), name === 'clean' ? 'LAUNCH_FRAMES PASS' : 'LAUNCH_FRAMES FAIL', run.stdout + run.stderr)
      assert.ok(lines.some((line) => /^TIMES: \d+ of \d+ frames/.test(line)), run.stdout)
      assert.ok(lines.some((line) => line.startsWith(`LAUNCH_ZOOM ${appearance}: card rgb(`)), run.stdout)
      const printed = lines.flatMap((line) => line.match(/^ *([\d.]+)s frame/)?.[1] ?? []).map(Number)
      assert.deepEqual(printed, [...printed].sort((a, b) => a - b), 'the times printed never run backwards')
      // Frames 1 and 2 are the home screen, 3 to 8 the zoom: nothing is skipped.
      const end = name === 'clean' ? 26 : 27
      assert.match(run.stdout, new RegExp(`Launch: frames 9 to ${end}, `))
      if (name === 'flash') assert.match(run.stdout, /PROBLEM frame 15 /)
    }
  }
})
