import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

/**
 * Issue #624: every pull request runs scripts/friend-lookup-http.test.ts. It
 * needs two programs a laptop may lack, so it can skip; on CI it must not.
 */

const HTTP_TEST = 'scripts/friend-lookup-http.test.ts'
const workflow = readFileSync('.github/workflows/pr-checks.yml', 'utf8').replace(/^\s*#.*\n/gm, '')
/** The steps of the `checks` job, each as its own text. */
const steps = workflow.slice(workflow.indexOf('    steps:\n')).split(/^ {6}- /m).slice(1)
const runsTests = (step: string) => /^ *run: npm test$/m.test(step)
/** The one condition a code step may have: the pull request changes more than Markdown. */
const CODE_ONLY = "if: steps.changed.outputs.markdown != 'true'"
const conditions = (step: string) => step.match(/^ *if: .*$/gm)?.map((line) => line.trim()) ?? []

/** The HTTP test in its own process, with the programs where `env` says. */
function runHttpTest(env: Record<string, string>) {
  const inherited = { ...process.env }
  // Inside a test run, a nested run reports to its parent instead of printing.
  for (const name of ['NODE_TEST_CONTEXT', 'REQUIRE_HTTP_TESTS', 'POSTGRES_BIN_DIR', 'POSTGREST_BIN']) delete inherited[name]
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=tap', HTTP_TEST], { env: { ...inherited, ...env }, encoding: 'utf8' })
  return { status, output: stdout + stderr }
}
const NO_POSTGRES = { POSTGRES_BIN_DIR: '/nowhere' }
const NO_POSTGREST = { POSTGREST_BIN: '/nowhere/postgrest' }
// Any file will do for a program the run never gets to start.
const SOME_POSTGREST = { POSTGREST_BIN: process.execPath }
const SOME_POSTGRES = { POSTGRES_BIN_DIR: mkdtempSync(join(tmpdir(), 'decanti-initdb-')) }
writeFileSync(join(SOME_POSTGRES.POSTGRES_BIN_DIR, 'initdb'), '')
test.after(() => rmSync(SOME_POSTGRES.POSTGRES_BIN_DIR, { recursive: true }))

test('pull requests install a pinned, verified PostgREST and Postgres 17 before the tests (#624)', () => {
  const at = steps.findIndex((step) => step.includes('POSTGREST_URL:'))
  const install = steps[at] ?? ''
  assert.match(install, /POSTGREST_URL: https:\/\/github\.com\/PostgREST\/postgrest\/releases\/download\/v14\.5\/postgrest-v14\.5-linux-static-x86-64\.tar\.xz\n/)
  assert.match(install, /POSTGREST_SHA256: [0-9a-f]{64}\n/)
  assert.match(install, /set -euo pipefail/)
  const [download, verify, unpack, run] = ['curl ', '| sha256sum --check --strict\n', 'tar -xJf', './postgrest --version'].map((text) => install.indexOf(text))
  assert.ok(0 < download && download < verify && verify < unpack && unpack < run, 'verified before it is unpacked or run')
  assert.match(install, /apt-get install .*\bpostgresql-17\n/)
  assert.ok(at < steps.findIndex(runsTests), 'installed before the tests')
})

test('pull requests require the HTTP test, with no way round it (#624)', () => {
  const tests = steps.find(runsTests) ?? ''
  assert.match(tests, /REQUIRE_HTTP_TESTS: '1'\n/)
  assert.match(tests, /POSTGRES_BIN_DIR: \/usr\/lib\/postgresql\/17\/bin\n/)
  assert.match(tests, /POSTGREST_BIN: \$\{\{ runner\.temp \}\}\/postgrest\n/)
  assert.ok(existsSync(HTTP_TEST), 'npm test runs scripts/*.test.*')

  assert.match(workflow, /^jobs:\n {2}checks:\n/m)
  assert.match(workflow, /^permissions:\n {2}contents: read\n\n/m)
  assert.doesNotMatch(workflow, /paths(-ignore)?:|continue-on-error|secrets\./)
  // Skipped only when nothing but Markdown changed, along with the other code tests.
  const install = steps.find((step) => step.includes('POSTGREST_URL:')) ?? ''
  for (const [line] of workflow.matchAll(/^ +(- )?if:.*$/gm)) assert.match(line, /if: steps\.changed\.outputs\.markdown [!=]= 'true'$/)
  assert.deepEqual(conditions(install), [CODE_ONLY])
  assert.deepEqual(conditions(tests), [CODE_ONLY])
  assert.ok(workflow.includes(`if [[ -n "$files" ]] && ! grep -qv '\\.md$' <<< "$files"; then only=true; fi\n`), 'only Markdown skips them')
  for (const [, action] of workflow.matchAll(/uses: (\S+)/g)) assert.match(action, /^actions\//)
})

test('required but missing is a failure that names the program (#624)', () => {
  for (const [env, missing] of [
    [{ ...NO_POSTGRES, ...NO_POSTGREST }, 'the Postgres server programs and PostgREST (set POSTGREST_BIN)'],
    [{ ...NO_POSTGRES, ...SOME_POSTGREST }, 'the Postgres server programs'],
    [{ ...SOME_POSTGRES, ...NO_POSTGREST }, 'PostgREST (set POSTGREST_BIN)'],
  ] as const) {
    const { status, output } = runHttpTest({ ...env, REQUIRE_HTTP_TESTS: '1' })
    assert.notEqual(status, 0, output)
    assert.ok(output.includes(`needs ${missing}. REQUIRE_HTTP_TESTS is set`), output)
    assert.doesNotMatch(output, /# SKIP/)
  }
})

test('not required, it still skips and says why (#624)', () => {
  const { status, output } = runHttpTest({ ...NO_POSTGRES, ...NO_POSTGREST })
  assert.equal(status, 0, output)
  assert.equal(output.match(/# SKIP NOT RUN, .*needs the Postgres server programs and PostgREST/g)?.length, 2, output)
})
