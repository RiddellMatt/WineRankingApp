import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

/**
 * A real Postgres with a real PostgREST in front of it, both thrown away after:
 * Supabase's data API as the app reaches it. Needs the Postgres server programs
 * (Debian and Ubuntu: the `postgresql` package) and PostgREST
 * (https://github.com/PostgREST/postgrest/releases), from the usual places or
 * from POSTGRES_BIN_DIR and POSTGREST_BIN; when one of those is set, nowhere else
 * is searched. Production ran PostgREST 14.5 on Postgres 17.6 when this was
 * written; pull requests run the same versions (.github/workflows/pr-checks.yml).
 */

/** Signs the tokens PostgREST accepts. */
export const SECRET = 'only-for-this-test-only-for-this-test'
const onPath = (name: string) => (process.env.PATH ?? '').split(delimiter).map((dir) => join(dir, name)).find(existsSync)

function postgresBin(): string | undefined {
  const given = process.env.POSTGRES_BIN_DIR
  if (given) return existsSync(join(given, 'initdb')) ? given : undefined
  const packaged = '/usr/lib/postgresql'
  const versions = existsSync(packaged) ? readdirSync(packaged).sort((a, b) => Number(b) - Number(a)) : []
  const dirs = versions.map((version) => join(packaged, version, 'bin'))
  return dirs.find((dir) => existsSync(join(dir, 'initdb'))) ?? onPath('initdb')?.replace(/\/initdb$/, '')
}
function postgrestBin(): string | undefined {
  const given = process.env.POSTGREST_BIN
  if (given) return existsSync(given) ? given : undefined
  return onPath('postgrest')
}

/** Why it can't run here, or false; `what` says what goes unchecked. Throws instead when REQUIRE_HTTP_TESTS is set, as it is on pull requests. */
export function missingPrograms(what = "the friend lookup limit wasn't"): string | false {
  const missing = [!postgresBin() && 'the Postgres server programs', !postgrestBin() && 'PostgREST (set POSTGREST_BIN)'].filter(Boolean)
  if (missing.length === 0) return false
  const why = `NOT RUN, ${what} checked over HTTP here: needs ${missing.join(' and ')}`
  if (process.env.REQUIRE_HTTP_TESTS) throw new Error(`${why}. REQUIRE_HTTP_TESTS is set, so this is a failure`)
  return why
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer().once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}

export async function until(ready: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 100))) if (await ready()) return
  throw new Error(`${what} didn't start in a minute`)
}

export function token(claims: Record<string, unknown>): string {
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600, ...claims })}`
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`
}

export interface Api {
  /** Where PostgREST answers. */
  url: string
  /** Runs SQL as the database's owner and returns what it prints. */
  sql: (text: string) => string
  stop: () => void
  dbPort: number
}

/** `files`: SQL to run first, in order. A function among them gets the database's port, for a program that sets up its own part. */
export async function startApi(files: (string | ((port: number) => void))[]): Promise<Api> {
  const bin = postgresBin()!
  const dir = mkdtempSync(join(tmpdir(), 'decanti-api-'))
  // Postgres refuses to run as root.
  const root = process.getuid?.() === 0
  const as = root ? { uid: Number(execFileSync('id', ['-u', 'postgres'])), gid: Number(execFileSync('id', ['-g', 'postgres'])) } : {}
  if (root) chownSync(dir, as.uid!, as.gid!)
  const running: ChildProcess[] = []
  const stop = () => {
    for (const child of running.reverse()) child.kill('SIGKILL')
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
  try {
    const [dbPort, apiPort] = [await freePort(), await freePort()]
    execFileSync(join(bin, 'initdb'), ['-D', join(dir, 'data'), '-A', 'trust', '-U', 'postgres', '-E', 'UTF8', '--locale=C', '--no-sync'], { ...as, cwd: dir, stdio: 'pipe' })
    running.push(spawn(join(bin, 'postgres'), ['-D', join(dir, 'data'), '-p', String(dbPort), '-k', dir, '-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off'], { ...as, cwd: dir, stdio: 'ignore' }))
    const sql = (text: string) =>
      execFileSync(join(bin, 'psql'), ['-h', '127.0.0.1', '-p', String(dbPort), '-U', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
    await until(() => {
      try {
        return sql('select 1') === '1'
      } catch {
        return false
      }
    }, 'Postgres')
    for (const file of files) {
      if (typeof file === 'string') sql(file)
      else file(dbPort)
    }
    sql('create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;')

    const url = `http://127.0.0.1:${apiPort}`
    running.push(
      spawn(postgrestBin()!, [], {
        stdio: 'ignore',
        env: {
          PGRST_DB_URI: `postgres://authenticator@127.0.0.1:${dbPort}/postgres`,
          PGRST_DB_SCHEMAS: 'public',
          PGRST_DB_ANON_ROLE: 'anon',
          PGRST_JWT_SECRET: SECRET,
          PGRST_SERVER_HOST: '127.0.0.1',
          PGRST_SERVER_PORT: String(apiPort),
          ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('PGRST_'))),
        },
      }),
    )
    await until(() => fetch(`${url}/profiles?limit=0`, { headers: { authorization: `Bearer ${token({ role: 'service_role' })}` } }).then((r) => r.ok, () => false), 'PostgREST')
    return { url, sql, stop, dbPort }
  } catch (error) {
    stop()
    throw error
  }
}
