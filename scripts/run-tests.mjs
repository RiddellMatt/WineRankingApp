// `npm test`. Prints only what failed, what was skipped or left out, and the totals.
// `npm test -- scripts/a.test.ts` runs just those files.
// TEST_ALL=1 runs every file, whatever changed (test-selection.mjs).
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { run } from 'node:test'
import { fileURLToPath } from 'node:url'
import { inspect } from 'node:util'
import { selectTests } from './test-selection.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUTPUT_LINES = 60

/** What this branch changes, committed or not; null on main or when git can't say, which runs everything. */
function changedPaths() {
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  try {
    // A stray file on main must not turn a full run into a partial one.
    if (git('rev-parse', '--abbrev-ref', 'HEAD').trim() === 'main') return null
    const base = git('merge-base', `origin/${process.env.GITHUB_BASE_REF || 'main'}`, 'HEAD').trim()
    return [git('diff', '--name-only', '--no-renames', '-z', base), git('ls-files', '--others', '--exclude-standard', '-z')]
      .flatMap((list) => list.split('\0'))
      .filter(Boolean)
  } catch {
    return null
  }
}

const asked = process.argv.slice(2)
const option = asked.find((arg) => arg.startsWith('-'))
if (option) {
  console.error(`npm test takes test files only, not ${option}. For options, use: npx tsx --test ${option} <files>`)
  process.exit(1)
}
const names = readdirSync(join(ROOT, 'scripts')).filter((name) => /\.test\./.test(name))
const chosen = asked.length ? { files: asked, left: [] } : selectTests(names, changedPaths())
const files = asked.length ? asked.map((file) => resolve(file)) : chosen.files.map((name) => join(ROOT, 'scripts', name))

process.chdir(ROOT)
const output = new Map()
const failures = []
const skipped = new Map()
const finished = new Set()
let totals

const stop = new AbortController()
const stream = run({ files, concurrency: 3, execArgv: ['--import', 'tsx'], signal: stop.signal })
// A hung file would otherwise leave no clue: name what was still running when the run was stopped.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    const waiting = files.filter((file) => !finished.has(file)).map((file) => relative(ROOT, file))
    console.log(`\nStopped by ${signal}. Not finished: ${waiting.join(', ')}`)
    stop.abort()
    process.exit(1)
  })
}
const keep = ({ file, message }) => {
  // A test file's own warning that some of it did not run.
  for (const line of message.split('\n')) if (line.includes('DID NOT RUN')) console.log(line)
  output.set(file, [...(output.get(file) ?? []), message].slice(-OUTPUT_LINES))
}
stream.on('test:stderr', keep)
stream.on('test:stdout', keep)
stream.on('test:pass', (test) => {
  if (test.skip === undefined) return
  const reason = `${basename(test.file ?? '')}: ${test.skip === true ? 'skipped' : test.skip}`
  skipped.set(reason, (skipped.get(reason) ?? 0) + 1)
})
stream.on('test:fail', (test) => {
  // A parent that failed only because of a subtest adds nothing.
  if (test.todo !== undefined || test.details.error?.failureType === 'subtestsFailed') return
  failures.push(test)
  const where = relative(ROOT, test.file ?? '')
  const error = test.details.error?.cause ?? test.details.error
  console.log(`\nFAIL ${where}${test.line ? `:${test.line}` : ''}: ${test.name}\n${inspect(error, { depth: 4 })}`)
})
stream.on('test:summary', (summary) => {
  if (summary.file) finished.add(summary.file)
  else totals = summary
})
stream.resume()

process.on('exit', () => {
  for (const file of new Set(failures.map((test) => test.file))) {
    const lines = output.get(file)
    if (lines) console.log(`\nOutput of ${relative(ROOT, file)}:\n${lines.join('').trimEnd()}`)
  }
  if (skipped.size) console.log(`\nSkipped:\n${[...skipped].map(([reason, count]) => `  ${count} in ${reason}`).join('\n')}`)
  for (const group of chosen.left) console.log(`\nLeft out, nothing they read changed (TEST_ALL=1 runs them): ${group.name}, ${group.files.join(', ')}`)
  const unfinished = files.filter((file) => !finished.has(file))
  if (unfinished.length) console.log(`\nDid not finish: ${unfinished.map((file) => relative(ROOT, file)).join(', ')}`)
  const counts = totals?.counts
  if (counts) console.log(`\n${counts.tests} tests in ${files.length} files: ${counts.passed} passed, ${failures.length} failed, ${counts.cancelled} cancelled, ${counts.skipped} skipped, ${Math.round(totals.duration_ms / 1000)}s`)
  if (!totals?.success || failures.length || unfinished.length) process.exitCode = 1
})
