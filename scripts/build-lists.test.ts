import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
// @ts-expect-error plain JavaScript, no types
import { dated, NATIVE, nativeChecks, ownerTodo, TODO } from './build-lists.mjs'

type Entry = { path: string; name: string; text: string }
const root = new URL('..', import.meta.url).pathname
const entries = (...path: string[]): Entry[] => dated(join(root, ...path))
const folders = { open: entries(TODO.source, 'open'), parked: entries(TODO.source, 'parked'), done: entries(TODO.source, 'done'), waiting: entries(NATIVE.source, 'waiting'), checked: entries(NATIVE.source, 'done') }

test('every entry has a dated name, so the newest comes first', () => {
  for (const { path, name } of Object.values(folders).flat()) assert.match(name, /^20\d\d-\d\d-\d\d-[a-z0-9-]+\.md$/, path)
})

test('an open to-do file is a heading with something left to do, and a finished one has nothing left', () => {
  for (const { path, text } of folders.open) {
    assert.match(text, /^### \S/, `${path} starts with a ### heading`)
    assert.match(text, /^- \[ \]/m, `${path} has nothing left to do: move it to done/`)
  }
  for (const { path, text } of [...folders.done, ...folders.checked]) {
    assert.match(text, /^- \[x\]/m, `${path} is ticked`)
    assert.doesNotMatch(text, /^- \[ \]/m, `${path} still has something to do`)
  }
})

test('a waiting native check is one unticked line', () => {
  for (const { path, text } of folders.waiting) {
    assert.match(text, /^- \[ \] /, `${path}: finished ones go in done/`)
    assert.equal(text.match(/^- \[/gm)?.length, 1, `${path} holds one check`)
  }
})

test('both lists hold every entry', () => {
  const todo: string = ownerTodo(), native: string = nativeChecks()
  const holds = (list: string, { path, text }: Entry) => assert.ok(list.includes(text.replace(/^### .*\n+/, '')), path)
  for (const entry of [...folders.open, ...folders.parked, ...folders.done]) holds(todo, entry)
  for (const entry of [...folders.waiting, ...folders.checked]) holds(native, entry)
})

test('every link in the to-do list leads to a heading that is still there', () => {
  const todo: string = ownerTodo()
  const anchors = new Set([...todo.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-')))
  for (const [, anchor] of todo.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(anchors.has(anchor), `#${anchor}: update its line in ${TODO.source}/start/`)
})

test('each UI check is a file with its own title, and a check function', () => {
  const folder = join(root, 'scripts/harness/checks')
  const titles = readdirSync(folder).map((file) => {
    const source = readFileSync(join(folder, file), 'utf8')
    assert.match(file, /^[a-z0-9-]+\.mjs$/)
    assert.match(source, /^export const check = /m, file)
    const title = source.match(/^export const name = (.+)$/m)?.[1]
    assert.ok(title, file)
    return title
  })
  assert.equal(new Set(titles).size, titles.length)
})
