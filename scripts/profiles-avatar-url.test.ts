import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { AVATAR_REJECTED_MESSAGE, isAvatarUrlRejected } from '../src/lib/profileColumns'

/**
 * Guards issue #366: profiles.avatar_url may only be null or the row owner's
 * own file in our avatars bucket. Replays supabase/migrations in filename
 * order (the order they are applied) and checks what is live after the last
 * one: the CHECK constraint, its regex (run in JS against the cases that must
 * pass and fail), the auth triggers that used to copy a picture from
 * user-writable metadata, and the client's upload URL.
 */

const DIR = 'supabase/migrations'
const CONSTRAINT = 'profiles_avatar_url_own_storage'
const UID = '3f6c2a1e-8b4d-4c1a-9e2f-7a5b6c8d9e01'
const OTHER_UID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'

type Span = { start: number; end: number }
type MigrationFile = { file: string; sql: string }
type Constraint = { file: string; check: string; validated: boolean }

/** Drops `--` comments so commented-out SQL is not read as live SQL. */
function stripComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, '')
}

/** Function bodies (`create function ... as $tag$ ... $tag$`) with their spans. */
function functionBodies(sql: string): { name: string; body: string; span: Span }[] {
  const found: { name: string; body: string; span: Span }[] = []
  const head = /create\s+(?:or\s+replace\s+)?function\s+([\w."]+)\s*\(/gi
  let match: RegExpExecArray | null
  while ((match = head.exec(sql))) {
    const open = /\bas\s+(\$[\w]*\$)/i.exec(sql.slice(match.index))
    if (!open) continue
    const tag = open[1]
    const bodyStart = match.index + open.index + open[0].length
    const bodyEnd = sql.indexOf(tag, bodyStart)
    if (bodyEnd < 0) continue
    found.push({
      name: match[1].replace(/"/g, '').toLowerCase(),
      body: sql.slice(bodyStart, bodyEnd),
      span: { start: match.index, end: bodyEnd + tag.length },
    })
    head.lastIndex = bodyEnd + tag.length
  }
  return found
}

function insideAny(index: number, spans: Span[]): boolean {
  return spans.some((span) => index > span.start && index < span.end)
}

/** The text inside the parentheses that open at `openIndex`. */
function balancedParens(sql: string, openIndex: number): string | undefined {
  let depth = 0
  let quoted = false
  for (let i = openIndex; i < sql.length; i++) {
    const ch = sql[i]
    if (ch === "'") quoted = !quoted
    if (quoted) continue
    if (ch === '(') depth++
    if (ch === ')') {
      depth--
      if (depth === 0) return sql.slice(openIndex + 1, i)
    }
  }
  return undefined
}

/** Replays the migration files in order and returns the live constraint and functions. */
function replayMigrations(files: MigrationFile[]) {
  let constraint: Constraint | undefined
  const functions = new Map<string, { file: string; body: string }>()
  for (const { file, sql: raw } of files) {
    const sql = stripComments(raw)
    const bodies = functionBodies(sql)
    const spans = bodies.map((b) => b.span)
    const actions = new RegExp(
      `\\b(add\\s+constraint|validate\\s+constraint|drop\\s+constraint(?:\\s+if\\s+exists)?)\\s+${CONSTRAINT}\\b`,
      'gi',
    )
    let match: RegExpExecArray | null
    while ((match = actions.exec(sql))) {
      if (insideAny(match.index, spans)) continue
      const kind = match[1].toLowerCase()
      if (kind.startsWith('drop')) constraint = undefined
      else if (kind.startsWith('validate')) {
        if (constraint) constraint.validated = true
      } else {
        const rest = sql.slice(actions.lastIndex)
        const checkAt = /^\s*check\s*\(/i.exec(rest)
        if (!checkAt) continue
        const openIndex = actions.lastIndex + checkAt[0].length - 1
        const check = balancedParens(sql, openIndex) ?? ''
        const after = sql.slice(openIndex + check.length + 2)
        const notValid = /^\s*not\s+valid\b/i.test(after)
        constraint = { file, check, validated: !notValid }
      }
    }
    for (const body of bodies) functions.set(body.name, { file, body: body.body })
  }
  return { constraint, functions }
}

/**
 * Builds a JS RegExp for one row id from the constraint's
 * `avatar_url ~ ('<prefix>' || id::text || '<suffix>')`.
 */
function avatarRegexFor(check: string, id: string): RegExp {
  const m = /avatar_url\s*~\s*\(\s*'([^']*)'\s*\|\|\s*id::text\s*\|\|\s*'([^']*)'\s*\)/i.exec(check)
  assert.ok(m, `the constraint's check is not avatar_url ~ ('<prefix>' || id::text || '<suffix>'):\n${check}`)
  return new RegExp(`${m[1]}${id}${m[2]}`)
}

function allowsNull(check: string): boolean {
  return /^\s*avatar_url\s+is\s+null\s+or\b/i.test(check)
}

function migrationFiles(): MigrationFile[] {
  return readdirSync(DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, sql: readFileSync(`${DIR}/${file}`, 'utf8') }))
}

const BASE = 'https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/avatars'

const MUST_PASS = [
  `${BASE}/${UID}/avatar.jpg?v=123`,
  `${BASE}/${UID}/avatar.jpg`,
  `${BASE}/${UID}/avatar.png?v=1734700000000`,
  `${BASE}/${UID}/avatar.webp?v=1`,
  `${BASE}/${UID}/avatar.gif?v=1`,
  `${BASE}/${UID}/avatar.jpeg?v=1`,
  `${BASE}/${UID}/avatar.heic?v=1`,
  `${BASE}/${UID}/avatar.heif?v=1`,
]

const MUST_FAIL: [string, string][] = [
  ['another host', 'https://lh3.googleusercontent.com/a/abc=s96-c'],
  ['a tracking pixel', 'https://evil.example.com/pixel.gif'],
  ['another Supabase project', `https://attackerprojectref.supabase.co/storage/v1/object/public/avatars/${UID}/avatar.jpg?v=1`],
  ['our host as a subdomain of theirs', `https://wqkllahjpusemdpznxfb.supabase.co.evil.com/storage/v1/object/public/avatars/${UID}/avatar.jpg`],
  ['a dot that is not a dot', `https://wqkllahjpusemdpznxfbXsupabase.co/storage/v1/object/public/avatars/${UID}/avatar.jpg`],
  ["another user's folder", `${BASE}/${OTHER_UID}/avatar.jpg?v=1`],
  ['http', `http://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/avatars/${UID}/avatar.jpg?v=1`],
  ['a data URI', 'data:image/gif;base64,R0lGODlhAQABAAAAACw='],
  ['an empty string', ''],
  ['a non-numeric cache buster', `${BASE}/${UID}/avatar.jpg?v=abc`],
  ['?t= instead of ?v=', `${BASE}/${UID}/avatar.jpg?t=1`],
  ['an extra query parameter', `${BASE}/${UID}/avatar.jpg?v=1&x=2`],
  ['a fragment', `${BASE}/${UID}/avatar.jpg?v=1#frag`],
  ['a .. path', `${BASE}/${UID}/../${OTHER_UID}/avatar.jpg`],
  ['a trailing path segment', `${BASE}/${UID}/avatar.jpg/extra`],
  ['a different file name', `${BASE}/${UID}/pixel.jpg`],
  ['a file type the bucket refuses', `${BASE}/${UID}/avatar.svg`],
  ['another bucket', `https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/wine-photos/${UID}/avatar.jpg`],
  ['a trailing newline', `${BASE}/${UID}/avatar.jpg?v=1\n`],
  ['leading whitespace', ` ${BASE}/${UID}/avatar.jpg?v=1`],
]

test('the live avatar_url constraint exists and is validated', () => {
  const { constraint } = replayMigrations(migrationFiles())
  assert.ok(constraint, `no migration adds ${CONSTRAINT} to public.profiles (or a later one drops it)`)
  assert.ok(constraint.validated, `${constraint.file}: ${CONSTRAINT} is NOT VALID and never validated`)
  assert.ok(allowsNull(constraint.check), `${constraint.file}: ${CONSTRAINT} must allow null (remove photo)`)
})

test('the constraint accepts own-uid storage URLs and rejects everything else', () => {
  const { constraint } = replayMigrations(migrationFiles())
  assert.ok(constraint, `no live ${CONSTRAINT}`)
  const re = avatarRegexFor(constraint.check, UID)
  for (const url of MUST_PASS) assert.match(url, re, `should be accepted: ${url}`)
  for (const [why, url] of MUST_FAIL) assert.doesNotMatch(url, re, `should be rejected (${why}): ${JSON.stringify(url)}`)
})

test('the auth triggers no longer copy a picture from user-writable metadata', () => {
  const { functions } = replayMigrations(migrationFiles())
  for (const name of ['private.handle_new_user', 'private.sync_profile_from_auth_user']) {
    const fn = functions.get(name)
    assert.ok(fn, `no migration defines ${name}`)
    assert.doesNotMatch(
      fn.body,
      /raw_user_meta_data\s*->>?\s*'(avatar_url|picture)'/i,
      `${fn.file}: ${name} reads avatar_url/picture from raw_user_meta_data; the constraint would fail sign-in (23514)`,
    )
    assert.doesNotMatch(fn.body, /\bavatar_url\b/i, `${fn.file}: ${name} writes avatar_url`)
  }
})

test("uploadAvatar's URL shape still satisfies the constraint", () => {
  const { constraint } = replayMigrations(migrationFiles())
  assert.ok(constraint, `no live ${CONSTRAINT}`)
  const src = readFileSync('src/lib/profileDb.ts', 'utf8')
  assert.match(src, /export const AVATAR_BUCKET = 'avatars'/)
  assert.match(src, /const path = `\$\{user\.id\}\/avatar\.\$\{avatarExtension\(file\)\}`/)
  assert.match(src, /const avatarUrl = `\$\{urlData\.publicUrl\}\?v=\$\{Date\.now\(\)\}`/)

  const extFn = /function avatarExtension\([^)]*\)[^{]*\{([\s\S]*?)\n\}/.exec(src)
  assert.ok(extFn, 'avatarExtension not found in src/lib/profileDb.ts')
  const exts = [...extFn[1].matchAll(/return '([a-z0-9]+)'/g)].map((m) => m[1])
  assert.ok(exts.length > 0, 'avatarExtension returns no literal extensions')

  const re = avatarRegexFor(constraint.check, UID)
  for (const ext of exts) {
    // What getPublicUrl returns for the production project, plus the cache buster.
    const url = `${BASE}/${UID}/avatar.${ext}?v=${Date.now()}`
    assert.match(url, re, `uploadAvatar writes .${ext}, which the constraint rejects`)
  }
})

test('the replay sees NOT VALID without VALIDATE, and a later drop', () => {
  const add = `alter table public.profiles add constraint ${CONSTRAINT}
    check (avatar_url is null or avatar_url ~ ('^https://x\\.supabase\\.co/' || id::text || '/a$')) not valid;`
  const notValidated = replayMigrations([{ file: 'a.sql', sql: add }])
  assert.equal(notValidated.constraint?.validated, false)

  const validated = replayMigrations([
    { file: 'a.sql', sql: add },
    { file: 'b.sql', sql: `alter table public.profiles validate constraint ${CONSTRAINT};` },
  ])
  assert.equal(validated.constraint?.validated, true)
  assert.match(`https://x.supabase.co/${UID}/a`, avatarRegexFor(validated.constraint!.check, UID))

  const dropped = replayMigrations([
    { file: 'a.sql', sql: add },
    { file: 'b.sql', sql: `alter table public.profiles drop constraint if exists ${CONSTRAINT};` },
  ])
  assert.equal(dropped.constraint, undefined)

  const commented = replayMigrations([{ file: 'a.sql', sql: `-- ${add}` }])
  assert.equal(commented.constraint, undefined)
})

test('a 23514 on avatar_url maps to a friendly message, not the setup hint', () => {
  assert.ok(
    isAvatarUrlRejected({
      code: '23514',
      message: `new row for relation "profiles" violates check constraint "${CONSTRAINT}"`,
    }),
  )
  assert.ok(!isAvatarUrlRejected({ code: '42703', message: 'column profiles.avatar_url does not exist' }))
  assert.ok(!isAvatarUrlRejected({ message: 'Bucket not found' }))
  assert.ok(!isAvatarUrlRejected(null))
  assert.doesNotMatch(AVATAR_REJECTED_MESSAGE, /SQL|database|supabase/i)
})
