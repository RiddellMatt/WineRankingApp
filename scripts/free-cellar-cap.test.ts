import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { FREE_WINE_LIMIT } from '../src/config.ts'

/** The newest migration that defines the cap trigger function wins. */
function newestCapMigration(): { file: string; sql: string } {
  const dir = 'supabase/migrations'
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .reverse()
  for (const file of files) {
    const sql = readFileSync(`${dir}/${file}`, 'utf8')
    if (/create or replace function private\.enforce_free_cellar_cap\(\)/.test(sql)) return { file, sql }
  }
  throw new Error('No migration defines private.enforce_free_cellar_cap()')
}

test('the database free cellar cap matches FREE_WINE_LIMIT', () => {
  const { file, sql } = newestCapMigration()
  const match = sql.match(/tried_count >= (\d+) then/)
  assert.ok(match, `${file} has no tried_count check`)
  assert.equal(Number(match[1]), FREE_WINE_LIMIT, `${file} caps at ${match[1]}, config says ${FREE_WINE_LIMIT}`)
})
