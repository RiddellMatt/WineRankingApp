import assert from 'node:assert/strict'
import { after, before, mock, test } from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

// The keyboard plugin's events, on a page with one field and nothing else (#890).
const hears: Record<string, (info: { keyboardHeight: number }) => void> = {}
const style = new Map<string, string>()
class Field {
  type = 'password'
  disabled = false
  readOnly = false
  parentElement = null
  closest = () => null
  getBoundingClientRect = () => ({ top: 100, bottom: 140 })
  blur() { page.activeElement = null }
}
const page = {
  activeElement: null as Field | null,
  body: { style: { height: '' } },
  documentElement: {
    style: { getPropertyValue: (name: string) => style.get(name) ?? '', setProperty: (name: string, value: string) => void style.set(name, value) },
    classList: { contains: () => false, toggle: () => true },
  },
  addEventListener: () => {},
}
const inset = () => style.get('--keyboard-inset')

let server: ViteDevServer
before(async () => {
  Object.assign(globalThis, {
    window: globalThis,
    document: page,
    innerHeight: 667,
    addEventListener: () => {},
    requestAnimationFrame: (run: () => void) => setTimeout(run, 16),
    getComputedStyle: () => ({ getPropertyValue: (name: string) => style.get(name) ?? '', overflowY: 'visible' }),
    MutationObserver: class { observe() {} },
    HTMLElement: Field,
    HTMLInputElement: Field,
    HTMLTextAreaElement: class {},
    HTMLSelectElement: class {},
    webkit: { messageHandlers: { bridge: { postMessage() {} } } },
    Capacitor: {
      PluginHeaders: [{ name: 'Keyboard', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'setScroll', rtype: 'promise' }] }],
      nativePromise: async () => ({}),
      nativeCallback: (_plugin: string, _method: string, options: { eventName: string }, callback: (info: { keyboardHeight: number }) => void) => {
        hears[options.eventName] = callback
        return '1'
      },
    },
  })
  server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  const { installKeyboardInset } = await server.ssrLoadModule('/src/lib/keyboardInset.ts')
  installKeyboardInset()
  await new Promise((done) => setImmediate(done))
  assert.deepEqual(Object.keys(hears).sort(), ['keyboardDidHide', 'keyboardDidShow', 'keyboardWillHide', 'keyboardWillShow'])
  mock.timers.enable({ apis: ['setTimeout'] })
})
after(async () => {
  mock.timers.reset()
  await server.close()
})

const show = () => {
  page.activeElement = new Field()
  hears.keyboardWillShow({ keyboardHeight: 260 })
  mock.timers.tick(250)
  hears.keyboardDidShow({ keyboardHeight: 260 })
}
const hide = () => {
  hears.keyboardWillHide({ keyboardHeight: 0 })
  mock.timers.tick(250)
  hears.keyboardDidHide({ keyboardHeight: 0 })
}

test('a keyboard put away and called back within a second still counts as up', () => {
  show()
  assert.equal(inset(), '260px')
  hide()
  assert.equal(inset(), '0px')
  mock.timers.tick(300)
  show()
  mock.timers.tick(2000)
  assert.equal(inset(), '260px')
})

test('a height the plugin sets after the keyboard has gone is still cleared', () => {
  show()
  hide()
  page.body.style.height = '407px'
  mock.timers.tick(1000)
  assert.equal(page.body.style.height, '')
  assert.equal(inset(), '0px')
})

test('a keyboard that comes up once its field is gone is still let go', () => {
  hears.keyboardWillShow({ keyboardHeight: 260 })
  page.activeElement = null
  page.body.style.height = '407px'
  hears.keyboardDidShow({ keyboardHeight: 260 })
  mock.timers.tick(1000)
  assert.equal(inset(), '0px')
  assert.equal(page.body.style.height, '')
})
