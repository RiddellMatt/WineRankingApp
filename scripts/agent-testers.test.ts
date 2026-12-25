import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

// The agent-testers trial (docs/team/agent-testers/README.md): its build
// script must stay in step with the Codemagic simulator build it mirrors, and
// its personas and run command must agree. The script is run here against
// stand-ins for npm, npx, node and xcodebuild, so these check what it does.

const SCRIPT = resolve('scripts/agent-testers/build-ios.sh')
const APP = 'build/sim/Build/Products/Debug-iphonesimulator/App.app'
const readme = readFileSync('docs/team/agent-testers/README.md', 'utf8')
const personas: { id: string; platform: string; device: { simulator: string; text_size: string } }[] = JSON.parse(
  readFileSync('docs/team/agent-testers/personas.json', 'utf8'),
)

const yaml = readFileSync('codemagic.yaml', 'utf8')
const workflow = yaml.slice(yaml.indexOf('\n  ios-sim-screens:'), yaml.indexOf('\n  ios-sim-old:'))
const nodeMajor = Number(workflow.match(/^ {6}node: v(\d+)/m)?.[1])

/** The command lines of one step of the ios-sim-screens workflow, continuations joined. */
function stepLines(name: string): string[] {
  const step = workflow.split(/^ {6}- name: /m).find((s) => s.startsWith(`${name}\n`))
  assert.ok(step, `codemagic.yaml has no step "${name}"`)
  return step
    .split('artifacts:')[0]
    .replace(/^.*\n\s+script: (\|\n)?/, '')
    .replace(/\\\n\s*/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
}

const words = (line: string) => (line.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => w.replace(/^(["'])(.*)\1$/, '$2'))

const STUB = `#!/usr/bin/env bash
tool=$(basename "$0")
major=$FAKE_NODE_MAJOR
case "$0" in */node/22.*) major=22 ;; esac
if [ "$tool" = node ]; then
  case "$1" in -p) echo "$major"; exit 0 ;; -v) echo "v$major.0.0"; exit 0 ;; esac
fi
{
  printf '%s' "$tool"
  printf '\\t%s' "$@"
  printf '\\n'
} >> "$CALLS"
env | grep '^VITE_' | sort >> "$ENV_SEEN"
echo "$0" >> "$PATHS"
if [ "$tool" = xcodebuild ]; then mkdir -p ${APP}; fi
`

function stubs(dir: string, names: string[]) {
  mkdir(dir)
  writeFileSync(join(dir, 'stub'), STUB)
  chmodSync(join(dir, 'stub'), 0o755)
  for (const name of names) symlinkSync('stub', join(dir, name))
}
const mkdir = (dir: string) => mkdirSync(dir, { recursive: true })

/** Runs the script in an empty folder, with keys in the environment that must not get through. */
function build({ env = {}, files = [] as string[], node = nodeMajor, cachedNode22 = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'agent-testers-'))
  try {
    const app = join(root, 'app')
    mkdir(app)
    for (const file of files) writeFileSync(join(app, file), 'VITE_SUPABASE_URL=https://real.example\n')
    stubs(join(root, 'bin'), ['npm', 'npx', 'node', 'xcodebuild'])
    if (cachedNode22) stubs(join(root, 'cache/node/22.24.0/arm64/bin'), ['npm', 'npx', 'node'])
    const read = (name: string) => (existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8') : '')
    const run = spawnSync('bash', [SCRIPT], {
      cwd: app,
      encoding: 'utf8',
      env: {
        PATH: `${join(root, 'bin')}:/usr/bin:/bin`,
        CALLS: join(root, 'calls'),
        ENV_SEEN: join(root, 'vite'),
        PATHS: join(root, 'paths'),
        FAKE_NODE_MAJOR: String(node),
        RUNNER_TOOL_CACHE: join(root, 'cache'),
        HOMEBREW_PREFIX: join(root, 'brew'),
        VITE_SUPABASE_URL: 'https://real.example',
        VITE_SUPABASE_ANON_KEY: 'real-key',
        VITE_POSTHOG_KEY: 'phc_real',
        ...env,
      },
    })
    return {
      status: run.status,
      output: run.stdout + run.stderr,
      calls: read('calls').split('\n').filter(Boolean).map((l) => l.split('\t')),
      vite: [...new Set(read('vite').split('\n').filter(Boolean))],
      paths: read('paths').split('\n').filter(Boolean),
      wroteEnvFile: ['.env', '.env.local', '.env.mobile', '.env.mobile.local'].some(
        (f) => !files.includes(f) && existsSync(join(app, f)),
      ),
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('the ios-sim-screens workflow has the steps this script was copied from', () => {
  assert.deepEqual(
    [...workflow.matchAll(/^ {6}- name: (.+)$/gm)].map((m) => m[1]),
    [
      'Check the options and install what they need', // Installs nothing by default, so it isn't copied.
      "Fetch Apple's sign-in logo",
      'Install npm dependencies',
      'Build the web bundle in screenshot mode and sync iOS',
      'Build the app for the simulator',
      'Take screenshots',
    ],
  )
})

test('the build script runs the commands of the ios-sim-screens workflow, in order', () => {
  // The `case` block only picks the screen to open at launch, for screenshots.
  const web = stepLines('Build the web bundle in screenshot mode and sync iOS')
  const afterCase = web.slice(web.indexOf('esac') + 1)
  const [xcodebuild, ...rest] = stepLines('Build the app for the simulator')
  assert.equal(rest.length, 0)
  const expected = [
    ...stepLines("Fetch Apple's sign-in logo"),
    ...stepLines('Install npm dependencies'),
    ...afterCase,
    // Two variables that only ios-sim-old sets; without them this is the same Debug build.
    xcodebuild.replace('$CM_BUILD_DIR/', '').replace(/ \| tail -40$/, '')
      .replace('"${SIM_CONFIGURATION:-Debug}"', 'Debug').replace('${SIM_ARCHS:+ARCHS=$SIM_ARCHS} ', ''),
  ].map(words)
  const run = build()
  assert.equal(run.status, 0, run.output)
  assert.deepEqual(run.calls, expected)
})

test('seeded mode builds with the workflow\'s VITE_ variables and no keys', () => {
  const vars = [...workflow.matchAll(/^ {8}(VITE_\w+): "(.*)"$/gm)].map((m) => `${m[1]}=${m[2]}`)
  assert.deepEqual(vars, ['VITE_SCREENSHOT_MODE=1'])
  const run = build()
  assert.deepEqual(run.vite, vars)
  assert.equal(run.wroteEnvFile, false)
})

test('guest mode builds with no VITE_ variables at all', () => {
  const run = build({ env: { DECANTI_TESTERS_MODE: 'guest', VITE_SCREENSHOT_MODE: '1' } })
  assert.equal(run.status, 0, run.output)
  assert.deepEqual(run.vite, [])
  assert.equal(run.wroteEnvFile, false)
})

test('a .env file that Vite would read stops the build', () => {
  for (const file of ['.env', '.env.local', '.env.mobile', '.env.mobile.local']) {
    const run = build({ files: [file] })
    assert.equal(run.status, 1, file)
    assert.match(run.output, new RegExp(`${file.replaceAll('.', '\\.')} found`))
    assert.deepEqual(run.calls, [])
  }
})

test('on an older Node the script switches to the cached Node 22, or stops before building', () => {
  assert.equal(nodeMajor, 22, 'codemagic.yaml changed Node: update build-ios.sh and this test')
  const switched = build({ node: 20, cachedNode22: true })
  assert.equal(switched.status, 0, switched.output)
  for (const path of switched.paths.filter((p) => !p.endsWith('xcodebuild'))) assert.match(path, /node\/22\./)
  const stopped = build({ node: 20 })
  assert.equal(stopped.status, 1)
  assert.match(stopped.output, /Node 22 or later is needed, found v20/)
  assert.deepEqual(stopped.calls, [])
})

test('the personas are iPhones and the run command names each one', () => {
  assert.equal(new Set(personas.map((p) => p.id)).size, personas.length)
  for (const p of personas) {
    assert.equal(p.platform, 'ios')
    assert.match(p.device.simulator, /^iPhone /)
    assert.ok(readme.includes(p.id), `README run command should name ${p.id}`)
  }
  assert.ok(readme.includes(`ios_personas=${personas.map((p) => p.id).join(',')}`))
})

test('the run commands call this script and the app it builds', () => {
  assert.ok(readme.includes("ios_build='bash scripts/agent-testers/build-ios.sh'"))
  assert.ok(readme.includes("ios_build='DECANTI_TESTERS_MODE=guest bash scripts/agent-testers/build-ios.sh'"))
  assert.ok(readFileSync(SCRIPT, 'utf8').includes(APP))
  assert.ok(readme.includes(`ios_app_path=${APP}`))
})
