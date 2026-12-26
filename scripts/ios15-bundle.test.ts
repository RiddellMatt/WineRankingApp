import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { parseAst } from 'vite'

/**
 * The app runs from iOS 16.4 (#652, #704). A WebView that can't parse one line
 * of newer syntax, such as a lookbehind before 16.4, never opens the app. The
 * build doesn't rewrite all of it, so this reads what actually ships. The list
 * of script features is still the one for iOS 15.0, the old minimum (#519).
 */

const root = new URL('..', import.meta.url).pathname

type Node = { type: string } & Record<string, unknown>
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && typeof (value as Node).type === 'string'

/** Whether a regular expression's source looks behind: not `\(?<=`, nor inside `[...]`. */
function looksBehind(source: string): boolean {
  return /\(\?<[=!]/.test(source.replace(/\\[^]/g, '').replace(/\[[^\]]*\]/g, ''))
}

/** Array and other methods Safari got after 15.0. `.at` counts only when called: apps have fields named `at`. */
const NEW_METHODS = new Set(['findLast', 'findLastIndex', 'toSorted', 'toReversed', 'structuredClone'])

/** A property's name in `a.name`, `a?.name` or `a['name']`. */
function memberName(node: unknown): string | null {
  if (!isNode(node) || node.type !== 'MemberExpression') return null
  const property = node.property as Node
  if (!node.computed) return String(property.name)
  return property.type === 'Literal' ? String(property.value) : null
}

/** What in this code iOS 15.0 can't read or doesn't have. */
function tooNewFor15(code: string): string[] {
  const found = new Set<string>()
  const visit = (node: Node, inFunction: boolean) => {
    const regex = node.regex as { pattern: string; flags: string } | undefined
    if (regex) {
      if (looksBehind(regex.pattern)) found.add('lookbehind')
      if (regex.flags.includes('v')) found.add('regex v flag')
    }
    // Any string: a pattern can reach RegExp through a variable.
    if (typeof node.value === 'string' && node.type === 'Literal' && looksBehind(node.value)) found.add('lookbehind')
    if (node.type === 'TemplateElement' && looksBehind(String((node.value as { cooked?: string }).cooked))) found.add('lookbehind')
    if (node.type === 'NewExpression' || node.type === 'CallExpression') {
      const callee = node.callee as Node
      const flags = (node.arguments as Node[])[1]
      // The build writes the flags as a template literal (RegExp(`a`,`v`)), so read both forms.
      const flagText =
        flags?.type === 'TemplateLiteral'
          ? (flags.quasis as { value: { cooked?: string } }[]).map((quasi) => quasi.value.cooked ?? '').join('')
          : typeof flags?.value === 'string'
            ? flags.value
            : ''
      if ((callee.name === 'RegExp' || memberName(callee) === 'RegExp') && flagText.includes('v')) found.add('regex v flag')
      if (memberName(callee) === 'at') found.add('.at()')
    }
    if (node.type === 'StaticBlock') found.add('static block')
    if (!inFunction && (node.type === 'AwaitExpression' || (node.type === 'ForOfStatement' && node.await))) found.add('top-level await')
    const name = memberName(node)
    if (name && NEW_METHODS.has(name)) found.add(name)
    if (name === 'timeout' && ((node.object as Node).name === 'AbortSignal' || memberName(node.object) === 'AbortSignal')) found.add('AbortSignal.timeout')
    if (node.type === 'Identifier' && node.name === 'structuredClone') found.add('structuredClone')

    const inner = inFunction || /Function/.test(node.type)
    for (const [key, value] of Object.entries(node)) {
      // A name after a dot or before a colon isn't a use of the global.
      if ((key === 'property' || key === 'key') && !node.computed && isNode(value) && value.type === 'Identifier' && !node.shorthand) continue
      for (const child of Array.isArray(value) ? value : [value]) if (isNode(child)) visit(child, inner)
    }
  }
  visit(parseAst(code) as unknown as Node, false)
  return [...found].sort()
}

/** The scripts written into a page, not the ones it links to. */
const inlineScripts = (html: string) => [...html.matchAll(/<script>([^]*?)<\/script>/g)].map((match) => match[1])

test('the guard names each thing iOS 15.0 lacks', () => {
  const cases: [string, string][] = [
    ['x.split(/(?<=\\.)\\s/)', 'lookbehind'],
    ['x.replace(/(?<![a-z])1/gu, "")', 'lookbehind'],
    ['new RegExp("(?<!a)b")', 'lookbehind'],
    ['RegExp(`(?<=${x})b`)', 'lookbehind'],
    ['const p = "(?<=a)b"; new RegExp(p)', 'lookbehind'],
    ['/[a--b]/v', 'regex v flag'],
    ['new RegExp("a", "gv")', 'regex v flag'],
    ['RegExp(`a`,`v`)', 'regex v flag'],
    ['new RegExp(`a`, `gv`)', 'regex v flag'],
    ['class A { static { go() } }', 'static block'],
    ['await go()', 'top-level await'],
    ['export {}; for await (const x of y) go(x)', 'top-level await'],
    ['list.at(-1)', '.at()'],
    ['list?.at(-1)', '.at()'],
    ['list.findLast(f)', 'findLast'],
    ['list.findLastIndex(f)', 'findLastIndex'],
    ['list.toSorted()', 'toSorted'],
    ['list.toReversed()', 'toReversed'],
    ['structuredClone(x)', 'structuredClone'],
    ['window.structuredClone(x)', 'structuredClone'],
    ['AbortSignal.timeout(5)', 'AbortSignal.timeout'],
  ]
  for (const [code, name] of cases) assert.deepEqual(tooNewFor15(code), [name], code)
})

test('the guard lets lookalikes through', () => {
  const fine = [
    'e.at > x.at', '({ at: 1, structuredClone: 2 })', 'o.timeout(5)', 'async () => { await go(); for await (const x of y) go(x) }',
    '/(?=a)(?!b)(?<year>\\d)/u', '/\\(?<=/', '/[(?<=]/', 'class A { static b = 1; #c = 2 }', '"// list.at(-1), toSorted"',
  ]
  for (const code of fine) assert.deepEqual(tooNewFor15(code), [], code)
})

/** The `@media` conditions Safari before 16.4 can't read; it drops every rule inside one (#704). */
const rangeQueries = (css: string) => [...css.matchAll(/@media([^{;]*[<>][^{;]*)\{/g)].map((match) => match[1].trim())

test('the style guard finds range queries, and only in @media', () => {
  assert.deepEqual(rangeQueries('@media (width<=719px){a{b:c}}@media screen and (400px <= width < 720px){a{b:c}}'), ['(width<=719px)', 'screen and (400px <= width < 720px)'])
  // Safari 16.0 has container queries, ranges included.
  assert.deepEqual(rangeQueries('@media (max-width:719px){a>b{c:d}}@container (width<=320px){a{b:c}}@media print{a{b:c}}'), [])
})

// execFileSync throws when the build fails, which fails this test.
test('every script in the mobile app runs on iOS 15.0, and its screen-size styles work before 16.4', () => {
  const out = mkdtempSync(join(tmpdir(), 'decanti-ios15-'))
  try {
    execFileSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'mobile', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], {
      cwd: root, stdio: 'pipe', env: { ...process.env, VITE_SUPABASE_URL: 'https://fakeproj.supabase.co', VITE_SUPABASE_ANON_KEY: 'eyJfake.eyJmYWtl.sig' },
    })
    const files = (readdirSync(out, { recursive: true }) as string[]).filter((name) => /\.m?js$/.test(name))
    assert.ok(files.some((name) => /^assets\/index-.*\.js$/.test(name)), 'the app is in the build')
    for (const name of ['ocr/worker.min.js', 'ocr/tesseract-core-lstm.wasm.js']) assert.ok(files.includes(name), `${name} is in the build`)

    const styles = (readdirSync(out, { recursive: true }) as string[]).filter((name) => name.endsWith('.css')).map((name) => readFileSync(join(out, name), 'utf8')).join('\n')
    assert.match(styles, /@media \(max-width:719px\)/, 'the phone rules are in the build')
    assert.deepEqual(rangeQueries(styles), [], 'Safari before 16.4 drops these')
    for (const style of ['-webkit-mask:', '-webkit-mask-image:', '-webkit-background-clip:']) assert.ok(styles.includes(style), `an Android WebView before 120 needs ${style}`)

    const page = readFileSync(join(out, 'index.html'), 'utf8')
    const scripts = [
      ...files.map((name) => [name, readFileSync(join(out, name), 'utf8')]),
      ...inlineScripts(page).map((code) => ['index.html', code]),
    ]
    const problems = scripts.flatMap(([name, code]) => {
      try {
        return tooNewFor15(code).map((what) => `${name}: ${what}`)
      } catch (error) {
        return [`${name}: can't be parsed (${error})`]
      }
    })
    assert.deepEqual(problems, [], 'iOS 15.0 can’t run these')

    const standIns = page.indexOf('Object.hasOwn')
    assert.ok(standIns > 0 && standIns < page.indexOf('<script type="module"'), 'the stand-ins come before the app’s code')
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('no lookbehind in src, shipped or not', () => {
  const files = (readdirSync(join(root, 'src'), { recursive: true }) as string[]).filter((name) => /\.[jt]sx?$/.test(name) && !name.endsWith('.d.ts'))
  assert.ok(files.length > 100)
  const found = files.filter((name) => /\(\?<[=!]/.test(readFileSync(join(root, 'src', name), 'utf8')))
  assert.deepEqual(found, [])
})

/** Runs the page's stand-ins against these globals. */
function runStandIns(globals: Record<string, unknown>): Record<string, any> {
  const code = inlineScripts(readFileSync(join(root, 'index.html'), 'utf8')).filter((script) => /randomUUID/.test(script))
  assert.equal(code.length, 1)
  const context = vm.createContext(globals)
  vm.runInContext(String(globals.before ?? ''), context)
  vm.runInContext(code[0], context)
  return context
}

const withoutBoth = () => runStandIns({ before: 'delete Object.hasOwn', crypto: { getRandomValues: (bytes: Uint8Array) => crypto.getRandomValues(bytes) } })

test('the crypto.randomUUID stand-in makes valid, unique v4 ids', () => {
  const { crypto: old } = withoutBoth()
  const ids = Array.from({ length: 5000 }, () => old.randomUUID() as string)
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(new Set(ids).size, ids.length)
  // All four variant digits turn up, and every other digit is random.
  assert.equal(new Set(ids.map((id) => id[19])).size, 4)
  assert.equal(new Set(ids.map((id) => id[0])).size, 16)
})

test('the crypto.randomUUID stand-in writes the bytes in order', () => {
  const { crypto: old } = runStandIns({ crypto: { getRandomValues: (bytes: Uint8Array) => bytes.map((_, i) => (bytes[i] = i)) } })
  assert.equal(old.randomUUID(), '00010203-0405-4607-8809-0a0b0c0d0e0f')
})

test('the Object.hasOwn stand-in sees own properties only', () => {
  const context = withoutBoth()
  const hasOwn = vm.runInContext('Object.hasOwn', context) as typeof Object.hasOwn
  assert.notEqual(hasOwn, Object.hasOwn)
  const parent = { inherited: 1 }
  const child = Object.assign(Object.create(parent) as object, { own: undefined })
  const cases: [object, PropertyKey][] = [
    [child, 'own'], [child, 'inherited'], [child, 'toString'], [{}, 'constructor'], [{}, '__proto__'], [['a'], 0], [['a'], 1],
    [Object.assign(Object.create(null) as object, { a: 1 }), 'a'], [{ hasOwnProperty: () => true }, 'b'], ['text' as unknown as object, 'length'],
  ]
  for (const [object, key] of cases) assert.equal(hasOwn(object, key), Object.hasOwn(object, key), String(key))
  assert.throws(() => hasOwn(null as unknown as object, 'a'), { name: 'TypeError' })
  assert.equal(vm.runInContext('Object.keys(Object).length', context), 0)
})

test('neither stand-in replaces the real thing', () => {
  const randomUUID = () => 'real'
  const context = runStandIns({ before: 'realHasOwn = Object.hasOwn', crypto: { randomUUID } })
  assert.equal(context.crypto.randomUUID, randomUUID)
  assert.equal(vm.runInContext('Object.hasOwn === realHasOwn', context), true)
})
