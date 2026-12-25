import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// The simulator run's text sizes, real taps and older iOS (#611), with
// stand-ins for xcrun, maestro and the downloads: no Mac, no build.

const ROOT = new URL('..', import.meta.url).pathname
const FLOWS = readdirSync(join(ROOT, 'mobile/flows')).map((file) => file.replace(/\.yaml$/, ''))
const LARGEST = 'accessibility-extra-extra-extra-large'

const XCRUN = `#!/usr/bin/env python3
import json, os, sys, time
a = sys.argv[2:]
root, env = os.environ["FAKE_ROOT"], os.environ.get
open(root + "/calls.log", "a").write(" ".join(a) + "\\n")
installed = env("FAKE_RUNTIMES", "27.2").split() + (["16.2"] if os.path.exists(root + "/downloaded") else [])
if a[0] == "list" and "-j" in a:
    print(json.dumps({
        "devices": {"com.apple.CoreSimulator.SimRuntime.iOS-" + v.replace(".", "-"): [{"name": "iPhone SE (3rd generation)", "udid": "U-" + v}] for v in installed},
        "runtimes": [{"name": "iOS " + v, "version": v, "identifier": v, "isAvailable": True} for v in installed],
        "devicetypes": [],
    }))
elif a[0] == "list":
    for v in installed: print("    iPhone SE (3rd generation) (U-%s) (Booted)" % v)
elif a[0] == "bootstatus" and env("FAKE_NO_BOOT"):
    time.sleep(30)
elif a[0] == "ui" and a[2] == "content_size":
    open(root + "/size", "w").write(a[3])
elif a[0] == "get_app_container":
    print(root + "/data")
elif a[0] == "launch":
    out = next(x.split("=", 1)[1] for x in a if x.startswith("--stdout="))
    size = open(root + "/size").read() if os.path.exists(root + "/size") else "large"
    px = 16 if size == "large" or env("FAKE_TEXT_STUCK") else 24
    screen = open(root + "/data/Documents/screenshot-start.txt").read()
    with open(out, "a") as f:
        f.write("DECANTI_TEXT root=%s\\n" % px)
        if screen != env("FAKE_NEVER_OPENS"): f.write("DECANTI_SCREEN opened=" + screen + "\\n")
elif a[0] == "io":
    open(a[3], "w").write("png")
`
const MAESTRO = `#!/bin/sh
echo "maestro $*" >> "$FAKE_ROOT/calls.log"
for last; do :; done
name=$(basename "$last" .yaml)
mkdir -p takeScreenshot && echo png > takeScreenshot/open.png
[ "$name" = "$FAKE_FLOW_HANGS" ] && exec /bin/sleep 30
[ "$FAKE_FLOW_HANGS" = all ] && exec /bin/sleep 30
[ "$name" != "$FAKE_FLOW_FAILS" ]
`

function run(script: string, env: Record<string, string>, bins: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sim-flows-'))
  try {
    for (const path of ['bin', 'data', 'build/maestro/maestro/bin', 'build/sim/Debug-iphonesimulator/App.app']) mkdirSync(join(dir, path), { recursive: true })
    const files: Record<string, string> = {
      'bin/xcrun': XCRUN, 'bin/sleep': '#!/bin/sh\nexec /bin/sleep 0.05\n', 'bin/codesign': '#!/bin/sh\n', 'bin/xattr': '#!/bin/sh\n',
      'build/maestro/maestro/bin/maestro': MAESTRO,
      ...Object.fromEntries(Object.entries(bins).map(([name, body]) => [`bin/${name}`, `#!/bin/sh\necho "${name} $*" >> "$FAKE_ROOT/calls.log"\n${body}\n`])),
    }
    for (const [name, body] of Object.entries(files)) {
      writeFileSync(join(dir, name), body)
      chmodSync(join(dir, name), 0o755)
    }
    const done = spawnSync('bash', [join(ROOT, 'scripts', script)], {
      cwd: dir, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, CM_BUILD_DIR: dir, FAKE_ROOT: dir, OPEN_WAIT: '3', FLOW_WAIT: '10', BOOT_WAIT: '10', ...env },
    })
    const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '')
    return {
      status: done.status, output: done.stdout + done.stderr, calls: read('calls.log').split('\n').filter(Boolean),
      flows: read('screenshots/flows.log').split('\n').filter((line) => line.startsWith('DECANTI_FLOW')),
      flowLog: read('screenshots/flows.log'), textLog: read('screenshots/text-size.log'),
      shots: existsSync(join(dir, 'screenshots')) ? readdirSync(join(dir, 'screenshots')).filter((file) => file.endsWith('.png')) : [],
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const shoot = (env: Record<string, string>) => run('sim-screenshots.sh', { SIM_APPEARANCES: 'light', ...env })

test('a default run leaves the text size alone and starts no flow', () => {
  const out = run('sim-screenshots.sh', {})
  assert.equal(out.status, 0, out.output)
  assert.ok(!out.calls.some((call) => /content_size|maestro/.test(call)))
  assert.deepEqual(out.shots.sort(), ['light', 'dark'].flatMap((look) => ['cellar', 'add', 'recap', 'toasts'].map((screen) => `iPhone-SE-3rd-generation-${look}-${screen}.png`)).sort())
  assert.equal(out.flowLog, '')
  const prepared = run('sim-prepare.sh', {})
  assert.equal(prepared.status, 0, prepared.output)
  assert.deepEqual(prepared.calls, [])
})

test('each text size is set, logged and has to make the text larger', () => {
  const env = { SIM_SCREENS: 'menu', SIM_TEXT_SIZES: `large ${LARGEST}` }
  const out = shoot(env)
  assert.equal(out.status, 0, out.output)
  assert.deepEqual(out.calls.filter((call) => call.includes('content_size')), [`ui U-27.2 content_size large`, `ui U-27.2 content_size ${LARGEST}`])
  assert.match(out.textLog, /large: root font size 16 px[\s\S]*large: root font size 24 px/)
  assert.equal(out.shots.length, 2)
  const stuck = shoot({ ...env, FAKE_TEXT_STUCK: '1' })
  assert.equal(stuck.status, 1)
  assert.match(stuck.output, /was asked for, but the app's text did not grow \(root 16 px\)/)
})

test('a flow ends in one PASS or FAIL line per text size, and one FAIL fails the run', () => {
  const env = { SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar menu-reminder', SIM_TEXT_SIZES: `large ${LARGEST}` }
  const good = shoot(env)
  assert.equal(good.status, 0, good.output)
  assert.deepEqual(good.flows, ['large', LARGEST].flatMap((size) => ['tab-bar', 'menu-reminder'].map((name) => `DECANTI_FLOW PASS name=${name} size=${size}`)))
  assert.equal(good.calls.filter((call) => call.startsWith('uninstall')).length, 2, 'only the fresh flow reinstalls')
  assert.ok(good.shots.some((shot) => shot.endsWith('flow-tab-bar-open.png')))
  assert.match(good.calls.find((call) => call.startsWith('maestro')) ?? '', /^maestro --device U-27\.2 --no-ansi test --test-output-dir .* .*mobile\/flows\/tab-bar\.yaml$/)

  const bad = shoot({ ...env, SIM_TEXT_SIZES: '', FAKE_FLOW_FAILS: 'tab-bar' })
  assert.equal(bad.status, 1)
  assert.deepEqual(bad.flows, ['DECANTI_FLOW FAIL name=tab-bar size=default', 'DECANTI_FLOW PASS name=menu-reminder size=default'])
  assert.match(bad.output, /Maestro stopped with exit code 1/)
})

test('text that did not grow fails the flow too', () => {
  const out = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar', SIM_TEXT_SIZES: LARGEST, FAKE_TEXT_STUCK: '1' })
  assert.equal(out.status, 1)
  assert.deepEqual(out.flows, [`DECANTI_FLOW FAIL name=tab-bar size=${LARGEST}`])
  assert.ok(!out.calls.some((call) => call.startsWith('maestro')))
})

test('a stuck flow is stopped, and after two the rest are failed unrun', () => {
  const env = { SIM_SCREENS: 'none', FLOW_WAIT: '3' }
  const one = shoot({ ...env, SIM_FLOWS: 'after-save tab-bar', FAKE_FLOW_HANGS: 'after-save' })
  assert.equal(one.status, 1)
  assert.match(one.output, /after-save at text size default: Maestro timed out after 3 seconds/)
  assert.deepEqual(one.flows, ['DECANTI_FLOW FAIL name=after-save size=default', 'DECANTI_FLOW PASS name=tab-bar size=default'])
  const all = shoot({ ...env, SIM_FLOWS: 'after-save tab-bar menu-taste', FAKE_FLOW_HANGS: 'all' })
  assert.match(all.output, /menu-taste at text size default: not run, because the two flows before it timed out/)
  assert.equal(all.flows.length, 3)
})

test('a screen that never opens, and a simulator that never boots, are named', () => {
  const flow = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar', FAKE_NEVER_OPENS: 'cellar' })
  assert.equal(flow.status, 1)
  assert.match(flow.output, /the screen 'cellar' never opened within 3 seconds/)
  const shot = shoot({ SIM_SCREENS: 'menu', FAKE_NEVER_OPENS: 'menu' })
  assert.equal(shot.status, 1)
  assert.match(shot.output, /light menu: the app never logged that the screen opened/)
  const boot = shoot({ SIM_SCREENS: 'menu', FAKE_NO_BOOT: '1' })
  assert.equal(boot.status, 1)
  assert.match(boot.output, /The simulator iPhone-SE-3rd-generation didn't boot within 10 seconds/)
})

test('a mistake in the options stops the run before the build', () => {
  for (const [env, why] of [
    [{ SIM_FLOWS: 'tabbar' }, /there is no flow 'tabbar'/],
    [{ SIM_TEXT_SIZES: 'huge' }, /'huge' isn't a simulator text size/],
    [{ SIM_RUNTIME: 'iOS 16' }, /SIM_RUNTIME takes an iOS version/],
    [{ SIM_SCREENS: 'none' }, /nothing to check/],
  ] as const) {
    const out = run('sim-prepare.sh', env)
    assert.equal(out.status, 1)
    assert.match(out.output, why)
  }
})

test('Maestro is used only when its checksum is the pinned one', () => {
  const asked = { SIM_FLOWS: 'tab-bar' }
  const java = { java: 'exit 0' }
  const altered = run('sim-prepare.sh', asked, { ...java, curl: 'while [ "$1" != -o ]; do shift; done; echo altered > "$2"', unzip: 'exit 0' })
  assert.equal(altered.status, 1)
  assert.match(altered.output, /wrong checksum, so it wasn't used/)
  assert.ok(!altered.calls.some((call) => call.startsWith('unzip')))
  const offline = run('sim-prepare.sh', asked, { ...java, curl: 'exit 22' })
  assert.equal(offline.status, 1)
  assert.match(offline.output, /Maestro couldn't be downloaded from https:\/\/github\.com\/mobile-dev-inc\/maestro\/releases\/download\/cli-/)
  const pinned = readFileSync(join(ROOT, 'scripts/sim-prepare.sh'), 'utf8').match(/^MAESTRO_SHA256=(.*)$/m)?.[1] ?? ''
  assert.match(pinned, /^[0-9a-f]{64}$/)
  const good = run('sim-prepare.sh', asked, { ...java, curl: 'while [ "$1" != -o ]; do shift; done; echo x > "$2"', shasum: `echo "${pinned}  zip"`, unzip: 'exit 0' })
  assert.equal(good.status, 0, good.output)
})

test('an older iOS is downloaded when missing and never swapped for the newest', () => {
  const asked = { SIM_RUNTIME: '16.2' }
  const got = run('sim-prepare.sh', asked, { xcodebuild: 'touch "$FAKE_ROOT/downloaded"' })
  assert.equal(got.status, 0, got.output)
  assert.ok(got.calls.includes('xcodebuild -downloadPlatform iOS -buildVersion 16.2'))
  assert.ok(!run('sim-prepare.sh', { ...asked, FAKE_RUNTIMES: '16.2 27.2' }, { xcodebuild: '' }).calls.some((call) => call.startsWith('xcodebuild')))
  const failed = run('sim-prepare.sh', asked, { xcodebuild: 'exit 70' })
  assert.equal(failed.status, 1)
  assert.match(failed.output, /iOS 16\.2 couldn't be installed, so nothing was checked/)

  const old = shoot({ ...asked, SIM_SCREENS: 'cellar', FAKE_RUNTIMES: '16.2 27.2' })
  assert.equal(old.status, 0, old.output)
  assert.ok(old.calls.some((call) => call.startsWith('launch ') && call.includes('U-16.2')))
  const missing = shoot({ ...asked, SIM_SCREENS: 'cellar' })
  assert.equal(missing.status, 1)
  assert.match(missing.output, /No simulator for 'iPhone SE' on iOS 16\.2/)
  assert.ok(!missing.calls.some((call) => call.startsWith('launch ')))
})

test('native_checks.py reports no evidence for a flow with no clean PASS', () => {
  const py = `
import contextlib, io, sys, tempfile
sys.path.insert(0, 'scripts/codemagic')
import native_checks as n
def run(log, flows=frozenset()):
    n.cm = lambda m, url, raw=False: {'l': log.encode(), 'p': b'x'}[url]
    build = {'status': 'finished', 'fileWorkflowId': 'w', 'buildActions': [], 'artefacts': [{'name': 'a.png', 'url': 'p'}, {'name': 'flows.log', 'url': 'l'}]}
    with contextlib.redirect_stdout(io.StringIO()) as out:
        code = n.fetch('id', tempfile.mkdtemp(), None, build, flows)
    return code if ('NO EVIDENCE' in out.getvalue()) == bool(code) else 'mismatch'
good = 'DECANTI_FLOW PASS name=tab-bar size=large\\n'
asked = n.flows_of({'SIM_FLOWS': 'tab-bar', 'SIM_TEXT_SIZES': 'large'})
print(run(good, asked), run('', asked), run(good + good.replace('PASS', 'FAIL'), asked), run('requested name=tab-bar size=large\\n'),
      run(good, n.flows_of({'SIM_FLOWS': 'tab-bar menu-taste', 'SIM_TEXT_SIZES': 'large'})), run(good.replace('size=large', 'size=larger'), asked),
      sorted(n.flows_of({'SIM_RUNTIME': '16.2'}, True)), n.flows_of({}))
`
  assert.equal(execFileSync('python3', ['-I', '-c', py], { cwd: ROOT, encoding: 'utf8' }).trim(), "0 1 1 1 1 1 [('guest-save', 'default')] set()")
})

test('every flow names a screen the app has, never lets Maestro grant permissions, and is documented', () => {
  const mode = readFileSync(join(ROOT, 'src/lib/screenshotMode.ts'), 'utf8')
  const guide = readFileSync(join(ROOT, 'mobile/CODEMAGIC_SETUP.md'), 'utf8')
  for (const flow of FLOWS) {
    const body = readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')
    const screen = body.match(/^# screen: (.+)$/m)?.[1]
    assert.ok(screen && mode.includes(`'${screen}'`), flow)
    assert.match(body, /- launchApp:\n {4}stopApp: false\n {4}permissions: \{\}\n/, flow)
    assert.ok(guide.includes(`\`${flow}\``), `${flow} isn't in mobile/CODEMAGIC_SETUP.md`)
  }
})

test('the older iOS workflow is the same run, on an Xcode that still has it', () => {
  const yaml = readFileSync(join(ROOT, 'codemagic.yaml'), 'utf8')
  const old = yaml.slice(yaml.indexOf('\n  ios-sim-old:'), yaml.indexOf('\n  android-emu-screens:'))
  assert.match(old, /max_build_duration: 20\n/)
  assert.match(old, /xcode: "26\./)
  for (const part of ['cache', 'scripts', 'artifacts']) assert.match(old, new RegExp(`${part}: \\*sim_${part}\\n`))
})

test('the sample screens are in a screenshot bundle and never in a release one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'decanti-samples-'))
  const bundle = (name: string, env: Record<string, string>) => {
    const out = join(dir, name)
    execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'mobile', '--outDir', out, '--logLevel', 'error'], {
      cwd: ROOT, env: { ...process.env, VITE_SCREENSHOT_MODE: '', ...env }, stdio: 'pipe',
    })
    return readdirSync(join(out, 'assets')).filter((file) => file.endsWith('.js')).map((file) => `${file}\n${readFileSync(join(out, 'assets', file), 'utf8')}`).join('\n')
  }
  try {
    // A wine on the sample menu, MenuScan's way in, the evidence lines and the module itself.
    const marks = ['Quarry Lane Number Seven', 'decanti:screenshot-menu', 'DECANTI_TEXT', 'DECANTI_SCREEN', 'sampleScreens']
    const release = bundle('release', {})
    for (const mark of marks) assert.ok(!release.includes(mark), `${mark} is in a release bundle`)
    const screenshots = bundle('screenshots', { VITE_SCREENSHOT_MODE: '1' })
    for (const mark of marks) assert.ok(screenshots.includes(mark), `${mark} isn't in the screenshot bundle, so the check above proves nothing`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
