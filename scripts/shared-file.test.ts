import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'
import type { AppMoment, ImportMoment } from '../src/lib/sharedFile'

/** The phone's files, in place of the Filesystem plugin and only for this test (#940). */
type Phone = { platform: string; files: Map<string, string>; reads: string[]; held: Map<string, Promise<void>> }
const phone: Phone = { platform: 'ios', files: new Map(), reads: [], held: new Map() }
;(globalThis as unknown as { sharedFilePhone: Phone }).sharedFilePhone = phone

const standIns: Record<string, string> = {
  '@capacitor/filesystem': `
    const phone = globalThis.sharedFilePhone
    const at = (path) => { if (!phone.files.has(path)) throw new Error('no file at ' + path); return phone.files.get(path) }
    export const Directory = { Documents: 'DOCUMENTS', Temporary: 'TEMPORARY' }
    export const Filesystem = {
      stat: async ({ path }) => ({ size: path.includes('huge') ? 20 * 1024 * 1024 + 1 : at(path).length }),
      readFile: async ({ path }) => { phone.reads.push(path); await phone.held.get(path); return { data: btoa(at(path)) } },
      deleteFile: async ({ path }) => { at(path); phone.files.delete(path) },
      readdir: async ({ path, directory }) => {
        const folder = (directory === 'DOCUMENTS' ? '/Documents/' : '/tmp/') + path + '/'
        const files = [...phone.files.keys()].filter((uri) => uri.includes(folder)).map((uri) => ({ type: 'file', uri }))
        if (files.length === 0) throw new Error('no folder')
        return { files }
      },
    }`,
  './platform': 'export const nativePlatform = () => globalThis.sharedFilePhone.platform',
}
const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  ssr: { noExternal: ['@capacitor/filesystem'] },
  plugins: [{
    name: 'shared-file-phone',
    enforce: 'pre',
    resolveId: (id) => (id in standIns ? `\0phone:${id}` : undefined),
    load: (id) => (id.startsWith('\0phone:') ? standIns[id.slice('\0phone:'.length)] : undefined),
  }],
})
const shared = (await server.ssrLoadModule('/src/lib/sharedFile.ts')) as typeof import('../src/lib/sharedFile')
test.after(() => server.close())

const INBOX = 'file:///private/var/mobile/Containers/Data/Application/A1/Documents/Inbox/'
const put = (address: string, text = 'Wine name\nBarolo\n') => {
  phone.files.set(address, text)
  return address
}

test('a shared file is read whole, and its copy deleted before anything shows it', async () => {
  const address = put(`${INBOX}My%20wines%20%231%3F.csv`)
  await shared.receiveSharedFile(address)
  assert.equal(phone.files.size, 0)
  const taken = shared.takeSharedFile()
  assert.ok(taken && 'file' in taken)
  assert.deepEqual([taken.file.name, await taken.file.text()], ['My wines #1?.csv', 'Wine name\nBarolo\n'])
  assert.equal(shared.takeSharedFile(), null, 'given twice')
})

test('the last file shared is the one that waits, even when the first is slower to read', async () => {
  const slow = Promise.withResolvers<void>()
  const first = put(`${INBOX}first.csv`, 'one')
  phone.held.set(first, slow.promise)
  const reading = shared.receiveSharedFile(first)
  await shared.receiveSharedFile(put(`${INBOX}second.csv`, 'two'))
  slow.resolve()
  await reading
  const taken = shared.takeSharedFile()
  assert.ok(taken && 'file' in taken)
  assert.equal(taken.file.name, 'second.csv')
  assert.equal(phone.files.size, 0, 'the first copy is deleted too')
})

test('too big is found without reading it, and a file that is gone says so', async () => {
  phone.reads = []
  await shared.receiveSharedFile(put(`${INBOX}huge.csv`))
  assert.deepEqual([shared.takeSharedFile()], [{ id: 4, problem: 'too_big' }])
  assert.deepEqual([phone.reads, phone.files.size], [[], 0])
  await shared.receiveSharedFile(`${INBOX}gone.csv`)
  assert.deepEqual(shared.takeSharedFile(), { id: 5, problem: 'unopened' })
})

test('only copies made for Decanti are ever deleted', async () => {
  const own = 'file:///private/var/mobile/Library/Mobile%20Documents/iCloud/wines.csv'
  await shared.receiveSharedFile(put(own))
  assert.ok(shared.takeSharedFile())
  assert.ok(phone.files.delete(own), 'the person\'s own file was deleted')
})

test('leftovers go at launch, but not the file the launch is for', async () => {
  const temporary = 'file:///private/var/mobile/Containers/Data/Application/A1/tmp/com.northline.decanti-Inbox/old.zip'
  put(`${INBOX}old.csv`)
  put(temporary)
  // iOS writes the same folder as /var or /private/var.
  const opened = put(`${INBOX}Caf%C3%A9.csv`)
  const found = await shared.findCopies('com.northline.decanti')
  assert.equal(found.length, 3)
  const hold = Promise.withResolvers<void>()
  phone.held.set(opened, hold.promise)
  const reading = shared.receiveSharedFile(opened)
  await shared.clearLeftoverCopies([opened.replace('/private/var', '/var')])
  await shared.clearLeftoverCopies(found)
  assert.deepEqual([...phone.files.keys()], [opened])
  hold.resolve()
  await reading
  assert.equal(phone.files.size, 0)
  assert.ok(shared.takeSharedFile())
})

test('nothing is read off an iPhone', async () => {
  phone.platform = 'android'
  await shared.receiveSharedFile(put(`${INBOX}a.csv`))
  assert.equal(shared.waitingSharedFile(), null)
  assert.deepEqual(await shared.findCopies('com.northline.decanti'), [])
  phone.platform = 'ios'
  phone.files.clear()
})

test('a dropped file is gone, one still being read too, and its copy with it', async () => {
  await shared.receiveSharedFile(put(`${INBOX}waiting.csv`))
  shared.dropSharedFile()
  assert.equal(shared.waitingSharedFile(), null)
  const slow = Promise.withResolvers<void>()
  const address = put(`${INBOX}slow.csv`)
  phone.held.set(address, slow.promise)
  const reading = shared.receiveSharedFile(address)
  shared.dropSharedFile()
  slow.resolve()
  await reading
  assert.equal(shared.waitingSharedFile(), null)
  assert.equal(phone.files.size, 0)
})

test('the app opens the file only when the person is in, nothing covers the screen and the cellar is there', () => {
  const ready: AppMoment = { launched: true, account: 'in', held: false, importOpen: false, screen: 'clear', cellarSettled: true }
  const step = (more: Partial<AppMoment>) => shared.sharedFileInApp({ ...ready, ...more })
  assert.equal(step({}), 'open')
  for (const more of [{ launched: false }, { held: true }, { account: 'loading' }, { importOpen: true }, { screen: 'settling' }, { cellarSettled: false }] as const) assert.equal(step(more), 'wait', JSON.stringify(more))
  for (const more of [{ account: 'out' }, { account: 'password' }, { screen: 'covered' }, { screen: 'covered', cellarSettled: false }] as const) assert.equal(step(more), 'say', JSON.stringify(more))
  assert.equal(step({ held: true, account: 'out' }), 'wait', '"Time to update" comes first')
})

test('the open import loads it, asks, or waits', () => {
  const open: ImportMoment = { step: 'pick', between: false, arriving: false, covered: false }
  const step = (more: Partial<ImportMoment>) => shared.sharedFileInImport({ ...open, ...more })
  assert.deepEqual((['pick', 'columns', 'preview', 'saving', 'done'] as const).map((each) => step({ step: each })), ['load', 'ask', 'ask', 'say', 'say'])
  assert.deepEqual([step({ between: true }), step({ step: 'preview', covered: true }), step({ step: 'preview', arriving: true })], ['wait', 'say', 'say'])
})

test('a file address is never taken for a link, and links never for a file', () => {
  for (const url of ['file:///a/Inbox/x.csv?code=1#access_token=2', 'FILE:///a.csv']) assert.ok(shared.isFileAddress(url))
  for (const url of ['com.northline.decanti://login-callback?code=1', 'https://decanti.app/?ref=file:', 'content://x']) assert.ok(!shared.isFileAddress(url))
  const shell = readFileSync('src/mobile/initNativeShell.ts', 'utf8')
  assert.match(shell, /launch\?\.url && !isFileAddress\(launch\.url\)/)
  assert.match(shell, /if \(isFileAddress\(url\)\) void receiveSharedFile\(url\)\s+else void handleDeepLink\(url\)/)
})

test('iOS offers Decanti for zip, csv, tsv and xlsx, and nothing else', () => {
  const plist = readFileSync('ios/App/App/Info.plist', 'utf8')
  const types = plist.slice(plist.indexOf('<key>CFBundleDocumentTypes</key>'))
  const list = types.slice(types.indexOf('<key>LSItemContentTypes</key>'), types.indexOf('</array>'))
  assert.deepEqual([...list.matchAll(/<string>([^<]+)<\/string>/g)].map(([, type]) => type).sort(), [
    'org.openxmlformats.spreadsheetml.sheet',
    'public.comma-separated-values-text',
    'public.tab-separated-values-text',
    'public.zip-archive',
  ])
  assert.equal(plist.split('<key>LSItemContentTypes</key>').length, 2)
  // Never the first choice for a zip, and always a copy of our own.
  assert.match(types, /<key>LSHandlerRank<\/key>\s*<string>Alternate<\/string>/)
  assert.match(plist, /<key>LSSupportsOpeningDocumentsInPlace<\/key>\s*<false\/>/)
})
