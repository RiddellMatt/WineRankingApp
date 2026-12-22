import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// The agent-testers trial (docs/team/agent-testers/README.md): its build
// script must stay in step with the Codemagic simulator build it mirrors, and
// its personas and run command must agree.

const script = readFileSync('scripts/agent-testers/build-ios.sh', 'utf8')
const readme = readFileSync('docs/team/agent-testers/README.md', 'utf8')
const personas: { id: string; platform: string; device: { simulator: string; text_size: string } }[] = JSON.parse(
  readFileSync('docs/team/agent-testers/personas.json', 'utf8'),
)

test('the build script runs every web-build step of the ios-sim-screens workflow', () => {
  const yaml = readFileSync('codemagic.yaml', 'utf8')
  const workflow = yaml.slice(yaml.indexOf('\n  ios-sim-screens:'))
  const block = workflow.slice(workflow.indexOf('Build the web bundle'), workflow.indexOf('Build the app for the simulator'))
  const steps = block.split('\n').map((l) => l.trim()).filter((l) => /^(npx|node) /.test(l))
  assert.ok(steps.length >= 5, `expected the workflow's build steps, found ${steps.length}`)
  for (const step of steps) assert.ok(script.includes(step), `build-ios.sh is missing: ${step}`)
})

test('the build never points at a real backend', () => {
  assert.match(script, /unset VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY/)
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

test('the app path in the run command is the one the script builds', () => {
  const path = 'build/sim/Build/Products/Debug-iphonesimulator/App.app'
  assert.ok(script.includes(path))
  assert.ok(readme.includes(`ios_app_path=${path}`))
})
