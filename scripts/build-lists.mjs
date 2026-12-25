/**
 * Builds the two lists people read, docs/OWNER_TODO.md and
 * docs/team/NATIVE_CHECKS.md, from one small file per entry, so two sessions
 * adding entries never edit the same lines. `.github/workflows/lists.yml` runs
 * it with --write on `main`; a branch never commits the built lists.
 *
 *   node scripts/build-lists.mjs            prints both lists
 *   node scripts/build-lists.mjs --write    writes them
 *   --pulls <file>                          GitHub's open pull requests, as JSON
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const TODO = { source: 'docs/owner-todo', list: 'docs/OWNER_TODO.md' }
export const NATIVE = { source: 'docs/team/native-checks', list: 'docs/team/NATIVE_CHECKS.md' }

const read = (path) => readFileSync(path, 'utf8').trim()
/** Git keeps no empty folder, so one whose last entry moved away reads as empty. */
const names = (folder, kind) => (existsSync(folder) ? readdirSync(folder, { withFileTypes: true }) : [])
  .filter((entry) => !entry.name.startsWith('_') && entry[kind]())
  .map((entry) => entry.name).sort()

/** Files named <date>-<words>.md: newest first, then by name. */
export function dated(folder) {
  return names(folder, 'isFile')
    .sort((a, b) => b.slice(0, 10).localeCompare(a.slice(0, 10)) || a.localeCompare(b))
    .map((name) => ({ path: relative(ROOT, join(folder, name)), name, text: read(join(folder, name)) }))
}

const notice = (source) => `<!-- Built from ${source}/ by scripts/build-lists.mjs. Don't edit this file: change the files in that folder. -->`
/** A finished topic keeps its file; its heading would swallow the entries below it. */
const withoutHeading = (text) => text.replace(/^### .*\n+/, '')

const anchor = (heading) => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-')
/** Links within the list whose heading is gone. */
export function deadLinks(list) {
  const headings = new Set([...list.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) => anchor(heading)))
  return [...new Set([...list.matchAll(/\]\(#([^)]+)\)/g)].map(([, link]) => link))].filter((link) => !headings.has(link))
}
/**
 * One session can finish a topic while another links to it. Neither pull
 * request is wrong alone, so the link becomes plain text instead of failing main.
 */
const withoutDeadLinks = (list) => deadLinks(list).reduce((text, link) => text.replace(new RegExp(`\\[((?:[^\\[\\]]|\\[[^\\[\\]]*\\])*)\\]\\(#${link.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`, 'g'), '$1'), list)

function startHere(folder, first = []) {
  const parts = [read(join(folder, '_intro.md')), ...first]
  let number = 0
  for (const group of names(folder, 'isDirectory')) {
    const title = read(join(folder, group, '_title.md'))
    // A new ### section counts from 1; a bold sub-title carries on counting.
    if (title.startsWith('### ')) number = 0
    const lines = names(join(folder, group), 'isFile').map((name) => read(join(folder, group, name)))
    if (lines.length) parts.push(title, lines.map((line) => (line.startsWith('- ') ? line : `${++number}. ${line}`)).join('\n'))
    else if (title.startsWith('### ')) parts.push(title.split('\n')[0])
  }
  return parts.join('\n\n')
}

/**
 * Pull requests waiting for Matt come from GitHub, not from a file: a file on
 * the pull request's own branch reaches main only once he has merged it.
 * `pulls` is GitHub's list of open pull requests, or its pages (--slurp).
 */
export function waiting(pulls = []) {
  // A title is someone else's text: its brackets and tags stay text. A bare web address still links.
  const plain = (title) => title.replace(/\s+/g, ' ').trim().replace(/[\\[\]<>]/g, '\\$&')
  const lines = pulls.flat().filter((pull) => pull.state === 'open' && pull.labels.some(({ name }) => name === 'gate:board'))
    .sort((a, b) => a.number - b.number).map((pull) => `- [ ] [#${pull.number}](${pull.html_url}): ${plain(pull.title)}`)
  return lines.length ? ['### Pull requests waiting for your decision', lines.join('\n')] : []
}

export function ownerTodo(root = ROOT, pulls = []) {
  const at = (...path) => join(root, TODO.source, ...path)
  return withoutDeadLinks([
    notice(TODO.source), read(at('_intro.md')),
    '## Start here', startHere(at('start'), waiting(pulls)),
    '## To do', ...dated(at('open')).map(({ text }) => text),
    '## Parked', ...dated(at('parked')).map(({ text }) => withoutHeading(text)),
    '## Done', dated(at('done')).map(({ text }) => withoutHeading(text)).join('\n'),
  ].join('\n\n') + '\n')
}

export function nativeChecks(root = ROOT) {
  const at = (...path) => join(root, NATIVE.source, ...path)
  const lines = (folder) => dated(at(folder)).map(({ text }) => text).join('\n')
  return [
    notice(NATIVE.source), read(at('_intro.md')),
    '## Waiting', read(at('waiting', '_next-batch.md')), lines('waiting'),
    '## Done', lines('done'),
  ].join('\n\n') + '\n'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--pulls')
  const pulls = at > 0 ? JSON.parse(readFileSync(process.argv[at + 1], 'utf8')) : []
  for (const [{ list }, text] of [[TODO, ownerTodo(ROOT, pulls)], [NATIVE, nativeChecks()]]) {
    if (process.argv.includes('--write')) writeFileSync(join(ROOT, list), text)
    else console.log(text)
  }
}
