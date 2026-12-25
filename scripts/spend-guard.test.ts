import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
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

test('the guard limits are unchanged, and only a salted hash of the passcode is kept', () => {
  const guard = read('scripts/codemagic/spend_guard.py')
  assert.match(guard, /^THRESHOLD = 50\.0/m)
  assert.match(guard, /^MAX_STARTS_PER_DAY = 10/m)
  // Empty (no override accepted), or "<salt>$<scrypt hash>" as `newhash` prints it.
  assert.match(guard, /^OVERRIDE_HASH = "([0-9a-f]{32}\$[0-9a-f]{64})?"$/m)
  assert.match(guard, /^RETIRED_HASH = "[0-9a-f]{32}\$[0-9a-f]{64}"$/m)
  assert.doesNotMatch(read('docs/SPEND_OVERRIDE.md'), /passcode:\s*\S|\b\d{4,}\b/i)
})

const TYPE_IT = `
import os, pty, sys
answers = sys.argv[1:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp("python3", ["python3", "-I", "scripts/codemagic/spend_guard.py", "newhash"])
out, sent = b"", 0
while True:
    try:
        chunk = os.read(fd, 4096)
    except OSError:
        break
    if not chunk:
        break
    out += chunk
    if sent < len(answers) and out.count(b": ") > sent:
        os.write(fd, answers[sent].encode() + b"\\n")
        sent += 1
print(out.decode())
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))
`
const typeIt = (...answers: string[]) =>
  spawnSync('python3', ['-I', '-c', TYPE_IT, ...answers], { encoding: 'utf8', timeout: 60_000 })

test('newhash turns a typed passcode into a hash the guard accepts, and never shows it', () => {
  const code = 'throwaway passcode for tests'
  const made = typeIt(code, code)
  assert.equal(made.status, 0, made.stdout + made.stderr)
  assert.ok(!made.stdout.includes(code), 'the passcode was shown')
  const hash = made.stdout.match(/OVERRIDE_HASH = "([0-9a-f]{32}\$[0-9a-f]{64})"/)?.[1]
  assert.ok(hash)
  const check = 'import sys; sys.path.insert(0, "scripts/codemagic"); import spend_guard as g; g.OVERRIDE_HASH = sys.argv[1]\n'
    + 'print([g.override_ok({"DECANTI_SPEND_OVERRIDE": c}) for c in sys.argv[2:]])'
  const out = execFileSync('python3', ['-I', '-B', '-c', check, hash, code, `${code}x`], { encoding: 'utf8' })
  assert.equal(out.trim(), '[True, False]')
})

test('newhash refuses a short passcode, two that differ, a Ctrl-C, and one that is piped in', () => {
  for (const [answers, why] of [[['short', 'short'], /at least 16/], [['one long passcode', 'another long passcode'], /don't match/], [['\x03'], /Stopped\. Nothing was made/]] as const) {
    const made = typeIt(...answers)
    assert.equal(made.status, 1)
    assert.match(made.stdout, why)
    assert.doesNotMatch(made.stdout, /OVERRIDE_HASH|Traceback/)
  }
  const piped = spawnSync('python3', ['-I', 'scripts/codemagic/spend_guard.py', 'newhash'], { encoding: 'utf8', input: 'throwaway passcode for tests\n' })
  assert.equal(piped.status, 1)
  assert.match(piped.stderr, /can't be piped in/)
})
