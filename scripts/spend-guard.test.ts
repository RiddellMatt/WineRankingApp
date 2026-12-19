import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// The Codemagic spend limit (scripts/codemagic/spend_guard.py). Codemagic has
// no spending cap, so every path that starts a build has to pass this guard.

const read = (p: string) => readFileSync(p, 'utf8')

test('the guard passes its own checks (pricing, pages, limit, override, fail closed)', () => {
  const out = execFileSync('python3', ['-I', 'scripts/codemagic/spend_guard.py', 'selftest'], { encoding: 'utf8' })
  assert.match(out, /selftest: ok/)
})

test('both build starters run the guard before POST /builds', () => {
  for (const file of ['scripts/codemagic/native_checks.py', 'scripts/asc/run.py']) {
    const src = read(file)
    const guard = src.indexOf('spend_guard.check_start(')
    const start = src.indexOf('cm("POST", "/builds"')
    assert.ok(guard > 0, `${file} never calls spend_guard.check_start`)
    assert.ok(start > guard, `${file} starts a build before the spend guard runs`)
    assert.equal(src.match(/cm\("POST", "\/builds"/g)?.length, 1, `${file} starts builds in more than one place`)
  }
})

test('only the two sanctioned scripts start Codemagic builds', () => {
  const files = execFileSync('git', ['ls-files', 'scripts', '.github', 'package.json'], { encoding: 'utf8' }).split('\n')
  const allowed = new Set(['scripts/codemagic/native_checks.py', 'scripts/asc/run.py', 'scripts/codemagic/spend_guard.py',
    'scripts/codemagic/spend_hook.py', 'scripts/spend-guard.test.ts'])
  for (const f of files.filter((f) => f && !allowed.has(f) && /\.(py|sh|js|mjs|cjs|ts|ya?ml|json)$/.test(f))) {
    const text = read(f)
    const starts = text.includes('api.codemagic.io') && /POST|\.post\(/.test(text)
    assert.ok(!starts, `${f} starts Codemagic builds outside the spend guard`)
  }
})

test('the hook is wired in and denies the other ways of starting a build', () => {
  const settings = JSON.parse(read('.claude/settings.json'))
  const hook = JSON.stringify(settings.hooks?.PreToolUse ?? [])
  assert.match(hook, /spend_hook\.py/)
  const run = (tool: string, input: object) => {
    const r = spawnSync('python3', ['-I', 'scripts/codemagic/spend_hook.py'], {
      input: JSON.stringify({ tool_name: tool, tool_input: input }),
      encoding: 'utf8',
    })
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : 'allow'
  }
  assert.equal(run('Bash', { command: "curl -X POST https://api.codemagic.io/builds -d '{}'" }), 'deny')
  assert.equal(run('Bash', { command: 'DECANTI_SPEND_OVERRIDE_SHA256=ab python3 scripts/codemagic/native_checks.py ios' }), 'deny')
  assert.equal(run('Bash', { command: "sed -i 's/50.0/500.0/' scripts/codemagic/spend_guard.py" }), 'ask')
  assert.equal(run('Edit', { file_path: 'scripts/codemagic/spend_guard.py', new_string: 'x' }), 'ask')
  assert.equal(run('Bash', { command: 'curl -s https://api.codemagic.io/builds/abc -H "x-auth-token: x"' }), 'allow')
  assert.equal(run('Bash', { command: 'python3 scripts/codemagic/native_checks.py ios --branch x 2>&1 | tail' }), 'allow')
})
