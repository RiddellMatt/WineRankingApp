import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * Guards issue #375: public.register_my_device(device_id text) raised
 * `column reference "device_id" is ambiguous` on every call, because its
 * parameter has the same name as the profile_devices column in
 * `on conflict (device_id, user_id)`. In PL/pgSQL a parameter (or OUT /
 * RETURNS TABLE column) is a variable, and a column named in an ON CONFLICT
 * target that matches one is ambiguous. ON CONFLICT targets can't be
 * table-qualified, so the fix is `on conflict on constraint <name>`.
 *
 * Replays supabase/migrations in filename order (the order they are applied)
 * and checks what is live after the last one: register_my_device keeps the
 * argument name shipped clients send, no live PL/pgSQL function has the
 * clash, and the client still sends { device_id }.
 */

const DIR = 'supabase/migrations'

type MigrationFile = { file: string; sql: string }
type LiveFunction = {
  file: string
  name: string
  params: { name?: string; type: string }[]
  /** Parameter, OUT parameter and RETURNS TABLE column names: PL/pgSQL variables. */
  variables: string[]
  language: string
  body: string
}

/** Drops `--` comments so commented-out SQL is not read as live SQL. */
function stripComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, '')
}

/** The text inside the parentheses that open at `openIndex`, and the index of the close. */
function balancedParens(sql: string, openIndex: number): { inner: string; close: number } | undefined {
  let depth = 0
  let quoted = false
  for (let i = openIndex; i < sql.length; i++) {
    const ch = sql[i]
    if (ch === "'") quoted = !quoted
    if (quoted) continue
    if (ch === '(') depth++
    if (ch === ')') {
      depth--
      if (depth === 0) return { inner: sql.slice(openIndex + 1, i), close: i }
    }
  }
  return undefined
}

/** Splits on commas that are not inside parentheses or quotes. */
function splitTopLevel(list: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quoted = false
  let start = 0
  for (let i = 0; i < list.length; i++) {
    const ch = list[i]
    if (ch === "'") quoted = !quoted
    if (quoted) continue
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(list.slice(start, i))
      start = i + 1
    }
  }
  parts.push(list.slice(start))
  return parts.map((p) => p.trim()).filter(Boolean)
}

/** Types whose first word could be mistaken for a parameter name. */
const MULTI_WORD_TYPE_START = /^(double|character|timestamp|time|bit|interval|national)$/i

function parseParam(raw: string): { mode: string; name?: string; type: string } {
  const noDefault = raw.split(/\s+default\s+|\s*=\s*/i)[0].trim()
  const tokens = noDefault.split(/\s+/)
  let mode = 'in'
  if (/^(in|out|inout|variadic)$/i.test(tokens[0]) && tokens.length > 1) mode = tokens.shift()!.toLowerCase()
  if (tokens.length > 1 && !MULTI_WORD_TYPE_START.test(tokens[0])) {
    const name = tokens.shift()!.replace(/"/g, '').toLowerCase()
    return { mode, name, type: tokens.join(' ').toLowerCase() }
  }
  return { mode, type: tokens.join(' ').toLowerCase() }
}

/** Every `create function` in one file, with its signature, language and body. */
function functionsIn(file: string, sql: string): LiveFunction[] {
  const found: LiveFunction[] = []
  const head = /create\s+(?:or\s+replace\s+)?function\s+([\w."]+)\s*\(/gi
  let match: RegExpExecArray | null
  while ((match = head.exec(sql))) {
    const args = balancedParens(sql, match.index + match[0].length - 1)
    if (!args) continue
    const open = /\bas\s+(\$[\w]*\$)/i.exec(sql.slice(args.close))
    if (!open) continue
    const tag = open[1]
    const headerEnd = args.close + open.index
    const bodyStart = headerEnd + open[0].length
    const bodyEnd = sql.indexOf(tag, bodyStart)
    if (bodyEnd < 0) continue
    const header = sql.slice(args.close + 1, headerEnd)
    const after = sql.slice(bodyEnd + tag.length, bodyEnd + tag.length + 200)
    const language = (/\blanguage\s+(\w+)/i.exec(header) ?? /^\s*language\s+(\w+)/i.exec(after))?.[1]?.toLowerCase() ?? ''

    const parsed = splitTopLevel(args.inner).map(parseParam)
    const variables = parsed.map((p) => p.name).filter((n): n is string => Boolean(n))
    const table = /\breturns\s+table\s*\(/i.exec(header)
    if (table) {
      const cols = balancedParens(header, table.index + table[0].length - 1)
      for (const col of splitTopLevel(cols?.inner ?? '')) {
        const name = parseParam(col).name
        if (name) variables.push(name)
      }
    }
    found.push({
      file,
      name: match[1].replace(/"/g, '').toLowerCase(),
      params: parsed.filter((p) => p.mode !== 'out').map(({ name, type }) => ({ name, type })),
      variables,
      language,
      body: sql.slice(bodyStart, bodyEnd),
    })
    head.lastIndex = bodyEnd + tag.length
  }
  return found
}

function signatureKey(name: string, types: string[]): string {
  return `${name}(${types.map((t) => t.replace(/\s+/g, ' ').trim()).join(',')})`
}

/** Replays the migration files in order and returns the live functions by signature. */
function replayMigrations(files: MigrationFile[]): Map<string, LiveFunction> {
  const live = new Map<string, LiveFunction>()
  for (const { file, sql: raw } of files) {
    const sql = stripComments(raw)
    const defined = functionsIn(file, sql)
    const spans = defined.map((fn) => fn.body)
    const drops = /drop\s+function\s+(?:if\s+exists\s+)?([\w."]+)\s*\(([^)]*)\)/gi
    let drop: RegExpExecArray | null
    while ((drop = drops.exec(sql))) {
      if (spans.some((body) => body.includes(drop![0]))) continue
      const name = drop[1].replace(/"/g, '').toLowerCase()
      const types = splitTopLevel(drop[2]).map((p) => parseParam(p).type)
      live.delete(signatureKey(name, types))
    }
    for (const fn of defined) live.set(signatureKey(fn.name, fn.params.map((p) => p.type)), fn)
  }
  return live
}

/**
 * Columns in `on conflict (...)` targets that are also PL/pgSQL variables in
 * the function, which Postgres reports as ambiguous at run time.
 */
function conflictClashes(fn: LiveFunction): string[] {
  if (fn.language !== 'plpgsql') return []
  if (/#variable_conflict\s+use_column/i.test(fn.body)) return []
  const variables = new Set(fn.variables)
  const clashes: string[] = []
  const target = /\bon\s+conflict\s*\(/gi
  let match: RegExpExecArray | null
  while ((match = target.exec(fn.body))) {
    const cols = balancedParens(fn.body, match.index + match[0].length - 1)
    for (const word of (cols?.inner ?? '').match(/[A-Za-z_][\w$]*/g) ?? []) {
      if (variables.has(word.toLowerCase())) clashes.push(word.toLowerCase())
    }
  }
  return clashes
}

function migrationFiles(): MigrationFile[] {
  return readdirSync(DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, sql: readFileSync(`${DIR}/${file}`, 'utf8') }))
}

test('register_my_device keeps the argument shipped clients send: (device_id text)', () => {
  const live = replayMigrations(migrationFiles())
  const fn = live.get('public.register_my_device(text)')
  assert.ok(fn, 'no live public.register_my_device(text): shipped builds call it with { device_id }')
  assert.deepEqual(fn.params, [{ name: 'device_id', type: 'text' }], `${fn.file}: register_my_device's argument changed`)
  assert.equal(fn.language, 'plpgsql')
})

test('register_my_device has no ON CONFLICT target that clashes with its parameter', () => {
  const live = replayMigrations(migrationFiles())
  const fn = live.get('public.register_my_device(text)')
  assert.ok(fn, 'no live public.register_my_device(text)')
  const clashes = conflictClashes(fn)
  assert.deepEqual(
    clashes,
    [],
    `${fn.file}: on conflict (...) names ${clashes.join(', ')}, which is also a parameter: ` +
      'Postgres raises "column reference is ambiguous" on every call. Use on conflict on constraint <name>.',
  )
  assert.match(fn.body, /insert\s+into\s+public\.profile_devices/i, `${fn.file}: no longer records the device`)
  assert.match(fn.body, /raise\s+exception\s+'Sign in required\.'/, `${fn.file}: lost the sign-in check`)
  assert.match(fn.body, /raise\s+exception\s+'Invalid device\.'/, `${fn.file}: lost the device check`)
  assert.match(fn.body, /signup_device_id\s+is\s+null/i, `${fn.file}: must only set signup_device_id when it is null`)
})

test('no live PL/pgSQL function has an ON CONFLICT column that is also a parameter', () => {
  const live = replayMigrations(migrationFiles())
  assert.ok(live.size > 20, `the replay found only ${live.size} functions; the parser is broken`)
  const bad = [...live.entries()]
    .map(([key, fn]) => ({ key, fn, clashes: conflictClashes(fn) }))
    .filter((r) => r.clashes.length > 0)
    .map((r) => `${r.fn.file}: ${r.key} (${r.clashes.join(', ')})`)
  assert.deepEqual(bad, [], 'ambiguous ON CONFLICT columns')
})

test('the client still calls register_my_device with { device_id }', () => {
  const src = readFileSync('src/lib/referrals.ts', 'utf8')
  assert.match(src, /\.rpc\(\s*'register_my_device'\s*,\s*\{\s*device_id\s*:\s*\w+\s*\}\s*\)/)
})

test('the clash detector flags the #375 bug and passes its fix', () => {
  const buggy = `create or replace function public.register_my_device(device_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.profile_devices (device_id, user_id) values (device_id, auth.uid())
  on conflict (device_id, user_id) do nothing;
end;
$$;`
  const before = replayMigrations([{ file: 'a.sql', sql: buggy }]).get('public.register_my_device(text)')
  assert.ok(before)
  assert.deepEqual(conflictClashes(before), ['device_id'])

  const fixed = buggy.replace('on conflict (device_id, user_id)', 'on conflict on constraint profile_devices_pkey')
  const after = replayMigrations([
    { file: 'a.sql', sql: buggy },
    { file: 'b.sql', sql: fixed },
  ]).get('public.register_my_device(text)')
  assert.equal(after?.file, 'b.sql')
  assert.deepEqual(conflictClashes(after!), [])

  // RETURNS TABLE columns are variables too.
  const table = `create function public.f(x int) returns table (id uuid) language plpgsql as $$
begin insert into t (id) values (gen_random_uuid()) on conflict (id) do nothing; end; $$;`
  assert.deepEqual(conflictClashes(replayMigrations([{ file: 'a.sql', sql: table }]).get('public.f(int)')!), ['id'])

  // SQL functions resolve to the column, and #variable_conflict use_column opts out.
  const sqlFn = buggy.replace('language plpgsql', 'language sql')
  assert.deepEqual(conflictClashes(replayMigrations([{ file: 'a.sql', sql: sqlFn }]).get('public.register_my_device(text)')!), [])
  const optOut = buggy.replace('begin', '#variable_conflict use_column\nbegin')
  assert.deepEqual(conflictClashes(replayMigrations([{ file: 'a.sql', sql: optOut }]).get('public.register_my_device(text)')!), [])

  // A later drop removes the function; a commented-out definition is not live.
  const dropped = replayMigrations([
    { file: 'a.sql', sql: buggy },
    { file: 'b.sql', sql: 'drop function if exists public.register_my_device(text);' },
  ])
  assert.equal(dropped.has('public.register_my_device(text)'), false)
  const commented = replayMigrations([{ file: 'a.sql', sql: buggy.replace(/^/gm, '-- ') }])
  assert.equal(commented.size, 0)
})
