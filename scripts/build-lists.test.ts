import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
// @ts-expect-error plain JavaScript, no types
import { dated, deadLinks, NATIVE, nativeChecks, ownerTodo, TODO, waiting } from './build-lists.mjs'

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
  // A dead link loses its brackets in the list, so compare the words.
  const words = (text: string) => text.replace(/\[((?:[^[\]]|\[[^[\]]*\])*)\]\(#[^)]+\)/g, '$1')
  const holds = (list: string, { path, text }: Entry) => assert.ok(words(list).includes(words(text.replace(/^### .*\n+/, ''))), path)
  for (const entry of [...folders.open, ...folders.parked, ...folders.done]) holds(todo, entry)
  for (const entry of [...folders.waiting, ...folders.checked]) holds(native, entry)
})

test('a link to a topic that was finished meanwhile becomes plain text, and an emptied folder is fine', () => {
  const copy = mkdtempSync(join(tmpdir(), 'decanti-lists-'))
  try {
    cpSync(join(root, TODO.source), join(copy, TODO.source), { recursive: true })
    rmSync(join(copy, TODO.source, 'parked'), { recursive: true, force: true })
    writeFileSync(join(copy, TODO.source, 'start/6-can-wait/999-late.md'), '- See [the late [#1] one](#finished-by-someone-else) and [the parked ones](#parked).')
    const list: string = ownerTodo(copy)
    assert.ok(list.includes('- See the late [#1] one and [the parked ones](#parked).'))
    assert.deepEqual(deadLinks(list), [])
    assert.match(list, /^## Parked$/m)
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
})

test('the to-do list names the open pull requests labelled gate:board, and only those', () => {
  const pull = (number: number, labels: string[], state = 'open', title = `Change ${number}`) =>
    ({ number, state, title, html_url: `https://github.com/o/r/pull/${number}`, labels: labels.map((name) => ({ name })) })
  const pulls = [pull(7, ['gate:board']), pull(3, ['bug', 'gate:board']), pull(4, ['gate:auto']), pull(5, []), pull(6, ['gate:board'], 'closed')]
  assert.deepEqual(waiting(pulls), ['### Pull requests waiting for your decision',
    '- [ ] [#3](https://github.com/o/r/pull/3): Change 3\n- [ ] [#7](https://github.com/o/r/pull/7): Change 7'])
  assert.deepEqual(waiting([pull(4, ['gate:auto'])]), [])
  assert.deepEqual(waiting(), [])
  // GitHub's pages (gh api --paginate --slurp) read the same as one list.
  assert.deepEqual(waiting([[pull(7, ['gate:board'])], [pull(3, ['gate:board'])]]), waiting([pull(3, ['gate:board']), pull(7, ['gate:board'])]))
  // A title is someone else's text: its brackets and tags stay text, and it stays on one line.
  assert.deepEqual(waiting([pull(9, ['gate:board'], 'open', 'Fix [x](http://e.vil) <Sheet>\n cellar[0] a\\[b')])[1],
    '- [ ] [#9](https://github.com/o/r/pull/9): Fix \\[x\\](http://e.vil) \\<Sheet\\> cellar\\[0\\] a\\\\\\[b')
  const list: string = ownerTodo(root, pulls)
  // After the line that says how Start here is ranked, before its first group.
  const block = list.indexOf('### Pull requests waiting for your decision')
  const intro = readFileSync(join(root, TODO.source, 'start/_intro.md'), 'utf8').trim()
  assert.ok(block > list.indexOf(intro) && list.indexOf(intro) > list.indexOf('## Start here'))
  assert.equal(list.slice(list.indexOf(intro) + intro.length, block).trim(), '', 'nothing sits between the intro and the block')
  assert.deepEqual(deadLinks(list), [])
  assert.equal(ownerTodo(root, []), ownerTodo(root), 'with none waiting the list is as it was')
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
