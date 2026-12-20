import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * Guards against issue #363 coming back: a profiles policy whose USING or
 * WITH CHECK reads public.profiles again recurses (42P17) and every profile
 * save fails. Replays supabase/migrations in filename order (the order they
 * are applied), keeps the last definition of each profiles policy and of each
 * function, and checks what would be live after the last migration.
 */

const DIR = 'supabase/migrations'

type Span = { start: number; end: number }
type Policy = { name: string; file: string; sql: string }
type FunctionDef = { name: string; file: string; body: string }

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

/** Policy statements on public.profiles (create or drop) outside function bodies. */
function topLevelPolicyStatements(sql: string, bodies: Span[]) {
  const statements: { kind: 'create' | 'drop'; name: string; sql: string }[] = []
  const re = /(create|drop)\s+policy\s+(?:if\s+exists\s+)?([\w"]+)\s+on\s+(?:public\.)?profiles\b[^;]*;/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(sql))) {
    if (insideAny(match.index, bodies)) continue
    statements.push({
      kind: match[1].toLowerCase() as 'create' | 'drop',
      name: match[2].replace(/"/g, '').toLowerCase(),
      sql: match[0],
    })
  }
  return statements
}

/** True when the SQL reads public.profiles in a subquery (`from profiles`, `join public.profiles`). */
function readsProfiles(sql: string): boolean {
  return /\b(?:from|join)\s+(?:public\.)?"?profiles"?\b/i.test(sql)
}

/** Replays the migration files in order and returns what is live afterwards. */
function replayMigrations(files: { file: string; sql: string }[]) {
  const policies = new Map<string, Policy>()
  const functions = new Map<string, FunctionDef>()
  for (const { file, sql: raw } of files) {
    const sql = stripComments(raw)
    const bodies = functionBodies(sql)
    for (const statement of topLevelPolicyStatements(
      sql,
      bodies.map((b) => b.span),
    )) {
      if (statement.kind === 'drop') policies.delete(statement.name)
      else policies.set(statement.name, { name: statement.name, file, sql: statement.sql })
    }
    for (const body of bodies) functions.set(body.name, { name: body.name, file, body: body.body })
  }
  return { policies, functions }
}

function migrationFiles(): { file: string; sql: string }[] {
  return readdirSync(DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, sql: readFileSync(`${DIR}/${file}`, 'utf8') }))
}

test('the live profiles_update policy is owner-only and does not read profiles', () => {
  const { policies } = replayMigrations(migrationFiles())
  const policy = policies.get('profiles_update')
  assert.ok(policy, 'no migration creates profiles_update')
  assert.ok(
    !readsProfiles(policy.sql),
    `${policy.file}: profiles_update reads public.profiles in USING/WITH CHECK, which recurses (42P17):\n${policy.sql}`,
  )
  assert.match(policy.sql, /using\s*\(\s*\(\s*select\s+auth\.uid\(\)\s*\)\s*=\s*id\s*\)/i)
  assert.match(policy.sql, /with\s+check\s*\(\s*\(\s*select\s+auth\.uid\(\)\s*\)\s*=\s*id\s*\)/i)
})

test('no live profiles policy reads profiles', () => {
  const { policies } = replayMigrations(migrationFiles())
  for (const policy of policies.values()) {
    assert.ok(!readsProfiles(policy.sql), `${policy.file}: ${policy.name} reads public.profiles:\n${policy.sql}`)
  }
})

test('no live function recreates profiles_update (a reset must not bring the recursion back)', () => {
  const { functions } = replayMigrations(migrationFiles())
  for (const fn of functions.values()) {
    assert.ok(
      !/(create|drop)\s+policy\s+(if\s+exists\s+)?profiles_update\b/i.test(fn.body),
      `${fn.file}: ${fn.name} drops or creates profiles_update; take that block out of the function`,
    )
  }
})

test('the replay catches a recursive policy and a function that recreates it', () => {
  const recursive = `create policy profiles_update on public.profiles
    for update to authenticated using (auth.uid() = id)
    with check (auth.uid() = id and is_pro is not distinct from (select p.is_pro from public.profiles p where p.id = auth.uid()));`
  const fixed = `create policy profiles_update on public.profiles
    for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);`
  const resetWithPolicy = `create or replace function private.reset_profile(target_email text)
    returns void language plpgsql as $fn$ begin
      drop policy if exists profiles_update on public.profiles;
      ${recursive}
    end $fn$;`
  const resetWithout = `create or replace function private.reset_profile(target_email text)
    returns void language plpgsql as $fn$ begin null; end $fn$;`

  const before = replayMigrations([
    { file: 'a.sql', sql: recursive },
    { file: 'b.sql', sql: resetWithPolicy },
  ])
  assert.ok(readsProfiles(before.policies.get('profiles_update')!.sql))
  assert.match(before.functions.get('private.reset_profile')!.body, /create\s+policy\s+profiles_update/i)

  const after = replayMigrations([
    { file: 'a.sql', sql: recursive },
    { file: 'b.sql', sql: resetWithPolicy },
    { file: 'c.sql', sql: `drop policy if exists profiles_update on public.profiles;\n${fixed}\n${resetWithout}` },
  ])
  assert.ok(!readsProfiles(after.policies.get('profiles_update')!.sql))
  assert.doesNotMatch(after.functions.get('private.reset_profile')!.body, /profiles_update/i)
})
