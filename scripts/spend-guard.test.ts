import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// The guard that stops runaway Codemagic builds (scripts/codemagic/spend_guard.py).
// Codemagic has no spending cap, so every normal way of starting a build passes it first.

const read = (p: string) => readFileSync(p, 'utf8')
const STARTERS = ['scripts/codemagic/native_checks.py', 'scripts/asc/run.py']

test('the guard passes its own checks (pricing, pages, running builds, 24h count, limit, override, fail closed)', () => {
  const out = execFileSync('python3', ['-I', 'scripts/codemagic/spend_guard.py', 'selftest'], { encoding: 'utf8' })
  assert.match(out, /selftest: ok/)
})

test('both build starters run the guard before the only POST /builds, and stop when it refuses', () => {
  for (const file of STARTERS) {
    const src = read(file)
    const guard = src.indexOf('spend_guard.check_start(')
    const start = src.indexOf('cm("POST", "/builds"')
    assert.ok(guard > 0, `${file} never calls spend_guard.check_start`)
    assert.ok(start > guard, `${file} starts a build before the spend guard runs`)
    assert.equal(src.match(/cm\("POST", "\/builds"/g)?.length, 1, `${file} starts builds in more than one place`)
    const after = src.slice(guard, start)
    assert.match(after, /except spend_guard\.GuardError/, `${file} doesn't handle a refusal`)
    assert.match(after, /return 4/, `${file} doesn't stop when the guard refuses`)
    assert.ok(!/pass\s*\n/.test(after), `${file} swallows the guard's refusal`)
  }
})

test('only the two starters call the Codemagic API to start builds', () => {
  const files = execFileSync('git', ['ls-files', 'scripts', '.github', 'package.json'], { encoding: 'utf8' }).split('\n')
  const allowed = new Set([...STARTERS, 'scripts/codemagic/spend_guard.py', 'scripts/spend-guard.test.ts'])
  for (const f of files.filter((f) => f && !allowed.has(f) && /\.(py|sh|js|mjs|cjs|ts|ya?ml|json)$/.test(f))) {
    const text = read(f)
    const starts = text.includes('api.codemagic.io') && /POST|\.post\(/.test(text)
    assert.ok(!starts, `${f} starts Codemagic builds outside the spend guard`)
  }
})

test('the guard limits and the override passcode file match the code', () => {
  const guard = read('scripts/codemagic/spend_guard.py')
  assert.match(guard, /THRESHOLD = 50\.0/)
  assert.match(guard, /MAX_STARTS_PER_DAY = 10/)
  const docs = read('docs/SPEND_OVERRIDE.md')
  const passcode = docs.match(/Passcode: `(\d+)`/)?.[1]
  assert.ok(passcode, 'docs/SPEND_OVERRIDE.md should state the passcode')
  const hash = execFileSync('python3', ['-I', '-c', `import hashlib;print(hashlib.sha256(b"${passcode}").hexdigest())`], { encoding: 'utf8' }).trim()
  assert.ok(guard.includes(hash), 'the guard accepts a different passcode than docs/SPEND_OVERRIDE.md')
})
