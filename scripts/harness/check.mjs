/**
 * `npm run harness:check`: proves each harness state in Chromium and prints a
 * line per check (docs/RENDER_HARNESS.md). Needs Playwright, so it isn't part
 * of `npm test`. Each check is its own file in scripts/harness/checks/.
 *
 * Checks share nothing, so they run a few at a time, each in one of several
 * processes with its own browser and build. `--jobs 1` runs them one by one.
 * `--part 2/4` runs the second quarter of them (.github/workflows/harness.yml).
 */
import { fork } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'

const folder = new URL('checks/', import.meta.url)
const load = (file) => import(new URL(`${file}.mjs`, folder).href)

/** One of the processes: runs each check it is sent and says how it went. */
function work() {
  process.on('message', async ({ file }) => {
    let error = null
    try {
      await (await load(file)).check()
    } catch (thrown) {
      error = String(thrown?.message ?? thrown)
    }
    process.send({ error })
  })
}

/**
 * Runs the checks in `jobs` processes, each taking the next one when it is free.
 * Returns how many failed, and how many processes ended badly: index.mjs fails
 * a process on its way out when a request went unanswered.
 */
async function runAll(running, jobs) {
  const queue = [...running]
  let failed = 0
  let brokenProcesses = 0
  const report = ({ title }, error) => {
    if (error === null) return console.log(`HARNESS_CHECK PASS ${title}`)
    failed++
    console.log(`HARNESS_CHECK FAIL ${title}\n  ${error.replaceAll('\n', '\n  ')}`)
  }
  await Promise.all(Array.from({ length: Math.min(jobs, running.length) }, () => new Promise((done) => {
    let current = null
    const child = fork(fileURLToPath(import.meta.url), ['--worker'])
    const next = () => {
      current = queue.shift() ?? null
      if (current) child.send({ file: current.file })
      else child.disconnect()
    }
    child.on('message', ({ error }) => {
      report(current, error)
      next()
    })
    child.on('exit', (code, signal) => {
      // It died in the middle of a check: that check failed, and the others take the rest.
      if (current) report(current, `its process ended early (${signal ?? `exit code ${code}`})`)
      else if (code !== 0) brokenProcesses++
      done()
    })
    next()
  })))
  // Every process died before the queue was empty.
  for (const check of queue) report(check, 'never ran: every process ended early')
  return { failed, brokenProcesses }
}

async function main() {
  const wanted = process.argv.slice(2)
  let jobs = Math.min(4, availableParallelism())
  const at = wanted.indexOf('--jobs')
  if (at >= 0) {
    jobs = Number(wanted[at + 1])
    if (!Number.isInteger(jobs) || jobs < 1) {
      console.log('HARNESS_CHECK FAIL "--jobs" needs a whole number, 1 or more.')
      process.exit(1)
    }
    wanted.splice(at, 2)
  }

  let part = null
  const partAt = wanted.indexOf('--part')
  if (partAt >= 0) {
    part = /^([1-9]\d*)\/([1-9]\d*)$/.exec(wanted[partAt + 1])?.slice(1).map(Number)
    if (!part || part[0] > part[1]) {
      console.log('HARNESS_CHECK FAIL "--part" needs a part and how many there are, such as 2/4.')
      process.exit(1)
    }
    wanted.splice(partAt, 2)
  }

  const files = readdirSync(folder).filter((file) => file.endsWith('.mjs')).map((file) => file.replace(/\.mjs$/, '')).sort()
  // `npm run harness:check -- plan toast` runs the checks with "plan" or "toast" in their file name or title.
  const all = await Promise.all(files.map(async (file) => ({ file, name: (await load(file)).name })))
  const matches = ({ file, name }, asked) => file.includes(asked) || name.includes(asked)
  const running = all.filter((check) => wanted.length === 0 || wanted.some((asked) => matches(check, asked))).filter((_, at) => !part || at % part[1] === part[0] - 1).map(({ file, name }) => ({ file, title: `${file}: ${name}` }))
  // A bare number would match issue numbers in titles; a typo would quietly run less than was asked.
  for (const asked of wanted) {
    const why = /^\d+$/.test(asked) ? 'checks have names now, not numbers' : all.some((check) => matches(check, asked)) ? null : 'no check matches it'
    if (why) {
      console.log(`HARNESS_CHECK FAIL "${asked}": ${why}. See scripts/harness/checks/.`)
      process.exit(1)
    }
  }

  const { failed, brokenProcesses } = await runAll(running, jobs)
  if (failed) console.log(`HARNESS_CHECK ${failed} failed`)
  else if (brokenProcesses) console.log('HARNESS_CHECK 0 checks failed, but the run did: see HARNESS FAIL above')
  else console.log(`HARNESS_CHECK ${wanted.length || part ? '' : 'all '}${running.length} passed`)
  // Loading the checks may leave a handle open; the work is done.
  process.exit(failed || brokenProcesses ? 1 : 0)
}

if (process.argv[2] === '--worker') work()
else await main()
