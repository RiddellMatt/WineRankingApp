import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

// The store build's check that the app can load on the oldest iOS it is offered
// to (#627), on made-up programs. No real one is in the repo: they are 12 MB.

const ROOT = new URL('..', import.meta.url).pathname
const CORE = '/System/Library/Frameworks/SwiftUICore.framework/SwiftUICore'
const SWIFTUI = '/System/Library/Frameworks/SwiftUI.framework/SwiftUI'
const LOAD = 0xc
const WEAK = 0x80000018

type Link = [command: number, library: string]

/** A 64-bit program that is only a header and its load commands. */
function program(...links: Link[]): Buffer {
  const commands = links.map(([command, library]) => {
    const name = Buffer.from(`${library}\0`)
    const size = Math.ceil((24 + name.length) / 8) * 8
    const out = Buffer.alloc(size)
    out.writeUInt32LE(command, 0)
    out.writeUInt32LE(size, 4)
    out.writeUInt32LE(24, 8)
    name.copy(out, 24)
    return out
  })
  const body = Buffer.concat(commands)
  const header = Buffer.alloc(32)
  header.writeUInt32LE(0xfeedfacf, 0)
  header.writeUInt32LE(links.length, 16)
  header.writeUInt32LE(body.length, 20)
  return Buffer.concat([header, body])
}

/** A universal file of several programs. */
function universal(...slices: Buffer[]): Buffer {
  const head = Buffer.alloc(8 + 20 * slices.length)
  head.writeUInt32BE(0xcafebabe, 0)
  head.writeUInt32BE(slices.length, 4)
  let at = head.length
  slices.forEach((slice, i) => {
    head.writeUInt32BE(at, 8 + 20 * i + 8)
    head.writeUInt32BE(slice.length, 8 + 20 * i + 12)
    at += slice.length
  })
  return Buffer.concat([head, ...slices])
}

const plist = (keys: Record<string, string>) =>
  `<?xml version="1.0"?><plist version="1.0"><dict>${Object.entries(keys).map(([key, value]) => `<key>${key}</key><string>${value}</string>`).join('')}</dict></plist>`
const APP = { 'Info.plist': plist({ CFBundleExecutable: 'App', MinimumOSVersion: '15.0' }), App: program([LOAD, SWIFTUI]) }

function check(files: Record<string, string | Buffer>, ipa = false) {
  const dir = mkdtempSync(join(tmpdir(), 'ios-links-'))
  try {
    for (const [name, body] of Object.entries(files)) {
      const path = join(dir, 'Payload/App.app', name)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, body)
    }
    if (ipa) spawnSync('python3', ['-m', 'zipfile', '-c', 'App.ipa', 'Payload'], { cwd: dir })
    const done = spawnSync('python3', ['-I', join(ROOT, 'scripts/codemagic/check_ios_links.py'), join(dir, ipa ? 'App.ipa' : 'Payload/App.app')], { encoding: 'utf8' })
    return { status: done.status, output: done.stdout + done.stderr }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('an app that strongly links SwiftUICore fails; a weak link or none passes', () => {
  for (const ipa of [false, true]) {
    const bad = check({ ...APP, App: program([LOAD, SWIFTUI], [LOAD, CORE]) }, ipa)
    assert.equal(bad.status, 1, bad.output)
    assert.match(bad.output, /IOS_LINKS FAIL: App needs \S+SwiftUICore, which came with iOS 18\.0, but is offered to iOS 15\.0/)
    for (const fine of [APP, { ...APP, App: program([LOAD, SWIFTUI], [WEAK, CORE]) }]) {
      const out = check(fine, ipa)
      assert.equal(out.status, 0, out.output)
      assert.match(out.output, /IOS_LINKS PASS/)
    }
  }
})

test('a store build with any part of a simulator build fails, by name', () => {
  const security = (inside: string) => APP['Info.plist'].replace('</dict>', `<key>NSAppTransportSecurity</key><dict>${inside}</dict></dict>`)
  const bad: [Record<string, string | Buffer>, RegExp][] = [
    [{ 'public/assets/index.js': 'x="http://127.0.0.1:8787"' }, /public\/assets\/index\.js has the stand-in server's address/],
    [{ 'public/assets/index.js': 'k="sb_publishable_decanti-stand-in"' }, /public\/assets\/index\.js has the stand-in server's key/],
    [{ 'Info.plist': security('<key>NSAllowsLocalNetworking</key><true/>') }, /App Transport Security exception: .*NSAllowsLocalNetworking/],
    [{ 'Info.plist': security('<key>NSAllowsArbitraryLoads</key><true/>') }, /App Transport Security exception: .*NSAllowsArbitraryLoads/],
  ]
  for (const ipa of [false, true]) {
    for (const [files, says] of bad) {
      const out = check({ ...APP, ...files }, ipa)
      assert.equal(out.status, 1, out.output)
      assert.match(out.output, says)
      assert.ok(!out.output.includes('PASS'))
    }
    // PostHog has the bare address, Supabase another one, and a program may have any text.
    const fine = check({ ...APP, 'public/assets/index.js': '"127.0.0.1" "http://localhost:9999"', App: Buffer.concat([APP.App, Buffer.from('http://127.0.0.1')]) }, ipa)
    assert.equal(fine.status, 0, fine.output)
  }
})

test('every kind of strong link counts, in every slice', () => {
  for (const command of [0x8000001f, 0x80000023, 0x20]) assert.equal(check({ ...APP, App: program([command, CORE]) }).status, 1)
  assert.equal(check({ ...APP, App: universal(program([LOAD, SWIFTUI]), program([LOAD, CORE])) }).status, 1)
  assert.equal(check({ ...APP, App: universal(program([LOAD, SWIFTUI]), program([WEAK, CORE])) }).status, 0)
})

test('frameworks and loose libraries inside the app are checked too', () => {
  const framework = (body: Buffer) => ({ ...APP, 'Frameworks/Kit.framework/Info.plist': plist({ CFBundleExecutable: 'Kit', MinimumOSVersion: '100.0' }), 'Frameworks/Kit.framework/Kit': body })
  const bad = check(framework(program([LOAD, CORE])))
  assert.equal(bad.status, 1)
  assert.match(bad.output, /Frameworks\/Kit\.framework\/Kit needs/)
  assert.equal(check(framework(program())).status, 0)
  assert.equal(check({ ...APP, 'App.debug.dylib': program([LOAD, CORE]) }).status, 1)
})

test('what counts as too new follows the minimum iOS, and an extension has its own', () => {
  assert.equal(check({ 'Info.plist': plist({ CFBundleExecutable: 'App', MinimumOSVersion: '18.0' }), App: program([LOAD, CORE]) }).status, 0)
  const extension = (minimum: string) => check({ ...APP, 'PlugIns/W.appex/Info.plist': plist({ CFBundleExecutable: 'W', MinimumOSVersion: minimum }), 'PlugIns/W.appex/W': program([LOAD, CORE]) }).status
  assert.equal(extension('18.0'), 0)
  assert.equal(extension('17.0'), 1)
})

test('an app it cannot read fails', () => {
  const whole = program([LOAD, SWIFTUI])
  const cases: Record<string, Record<string, string | Buffer>> = {
    'no program': { 'Info.plist': APP['Info.plist'] },
    'not a program': { ...APP, App: 'text' },
    'cut off': { ...APP, App: whole.subarray(0, whole.length - 8) },
    'a header alone': { ...APP, App: whole.subarray(0, 10) },
    'no Info.plist': { App: whole },
    'no minimum': { ...APP, 'Info.plist': plist({ CFBundleExecutable: 'App' }) },
    'a framework with no program': { ...APP, 'Frameworks/Kit.framework/Info.plist': plist({ CFBundleExecutable: 'Kit' }) },
  }
  for (const [name, files] of Object.entries(cases)) {
    const out = check(files)
    assert.equal(out.status, 2, `${name}: ${out.output}`)
    assert.match(out.output, /IOS_LINKS FAIL: couldn't check the app/, name)
  }
  const script = join(ROOT, 'scripts/codemagic/check_ios_links.py')
  assert.equal(spawnSync('python3', ['-I', script, join(ROOT, 'package.json')]).status, 2)
  assert.equal(spawnSync('python3', ['-I', script, '/nowhere/*.ipa']).status, 2)
  assert.equal(spawnSync('python3', ['-I', script]).status, 2)
})

test('the store build runs the check after the app is built, and a bad one leaves no .ipa to upload', () => {
  const yaml = readFileSync(join(ROOT, 'codemagic.yaml'), 'utf8')
  const store = yaml.slice(yaml.indexOf('\n  ios-testflight:'), yaml.indexOf('\n  asc-ops:'))
  const built = store.indexOf('xcode-project build-ipa')
  const at = store.indexOf('- name: Check the app can load')
  assert.ok(built > 0 && at > built && store.indexOf('\n    publishing:') > at)
  const script = store.slice(store.indexOf('script: |', at) + 'script: |'.length, store.indexOf('\n    artifacts:', at))
  assert.match(script, /^ +python3 scripts\/codemagic\/check_ios_links\.py build\/ios\/ipa\/\*\.ipa \|\|/m)
  for (const [app, status, left] of [[APP.App, 0, 'ipa'], [program([LOAD, CORE]), 1, '']] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'ios-links-step-'))
    try {
      for (const folder of ['Payload/App.app', 'build/ios/ipa', 'scripts/codemagic']) mkdirSync(join(dir, folder), { recursive: true })
      writeFileSync(join(dir, 'scripts/codemagic/check_ios_links.py'), readFileSync(join(ROOT, 'scripts/codemagic/check_ios_links.py')))
      writeFileSync(join(dir, 'Payload/App.app/Info.plist'), APP['Info.plist'])
      writeFileSync(join(dir, 'Payload/App.app/App'), app)
      spawnSync('python3', ['-m', 'zipfile', '-c', 'build/ios/ipa/App.ipa', 'Payload'], { cwd: dir })
      const done = spawnSync('bash', ['-e', '-c', script], { cwd: dir, encoding: 'utf8' })
      assert.equal(done.status, status, done.stdout + done.stderr)
      const found = spawnSync('ls', ['build/ios/ipa'], { cwd: dir, encoding: 'utf8' }).stdout.trim()
      assert.equal(found, left && 'App.ipa')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})
