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

/** Policy statements on public.profiles (create, alter or drop) outside function bodies. */
function topLevelPolicyStatements(sql: string, bodies: Span[]) {
  const statements: { kind: 'create' | 'drop' | 'alter'; name: string; sql: string }[] = []
  const re = /(create|drop|alter)\s+policy\s+(?:if\s+exists\s+)?([\w"]+)\s+on\s+(?:public\.)?profiles\b[^;]*;/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(sql))) {
    if (insideAny(match.index, bodies)) continue
    statements.push({
      kind: match[1].toLowerCase() as 'create' | 'drop' | 'alter',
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
      else if (statement.kind === 'alter') {
        // alter policy ... using (...) / with check (...) changes only the clauses it names
        const current = policies.get(statement.name)
        policies.set(statement.name, {
          name: statement.name,
          file,
          sql: `${current ? `${current.sql}\n` : ''}${statement.sql}`,
        })
      } else policies.set(statement.name, { name: statement.name, file, sql: statement.sql })
    }
    for (const body of bodies) functions.set(body.name, { name: body.name, file, body: body.body })
  }
  return { policies, functions }
}

/** Last definition of the profiles protect trigger function, with its comments removed. */
function protectTriggerBody(files: { file: string; sql: string }[]): string | undefined {
  return replayMigrations(files).functions.get('private.protect_profile_entitlements')?.body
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

test('an alter policy that adds a recursive clause is caught', () => {
  const base = `create policy profiles_update on public.profiles
    for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);`
  const altered = `alter policy profiles_update on public.profiles
    with check ((select auth.uid()) = id and is_pro is not distinct from (select p.is_pro from public.profiles p where p.id = auth.uid()));`
  const fine = `alter policy profiles_update on public.profiles using ((select auth.uid()) = id);`

  const bad = replayMigrations([
    { file: 'a.sql', sql: base },
    { file: 'b.sql', sql: altered },
  ])
  assert.ok(readsProfiles(bad.policies.get('profiles_update')!.sql))

  const ok = replayMigrations([
    { file: 'a.sql', sql: base },
    { file: 'b.sql', sql: fine },
  ])
  assert.ok(!readsProfiles(ok.policies.get('profiles_update')!.sql))
})

test('the live protect trigger keeps created_at, email, is_pro and progress_generation', () => {
  const body = protectTriggerBody(migrationFiles())
  assert.ok(body, 'no migration defines private.protect_profile_entitlements')
  for (const column of ['created_at', 'email', 'is_pro', 'progress_generation']) {
    assert.match(
      body,
      new RegExp(`new\\.${column}\\s*:=\\s*old\\.${column}\\b`),
      `private.protect_profile_entitlements no longer copies ${column} back from the old row`,
    )
  }
})

test('the protect trigger check fails when a column is dropped from it', () => {
  const body = `begin new.is_pro := old.is_pro; new.progress_generation := old.progress_generation; return new; end;`
  const sql = `create or replace function private.protect_profile_entitlements() returns trigger language plpgsql as $$ ${body} $$;`
  const missing = protectTriggerBody([{ file: 'x.sql', sql }])!
  assert.doesNotMatch(missing, /new\.created_at\s*:=\s*old\.created_at/)
  assert.doesNotMatch(missing, /new\.email\s*:=\s*old\.email/)
})
