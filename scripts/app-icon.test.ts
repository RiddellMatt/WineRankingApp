import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  androidChangeOptions,
  applyNativeIcon,
  shouldChangeAndroidIconAtLaunch,
  syncNativeIconAtLaunch,
  type AppIconPluginLike,
} from '../src/lib/nativeAppIcon.ts'

type Call = { method: string; options?: unknown }

function fakePlugin(getName: () => Promise<{ value: string | null }>): AppIconPluginLike & { calls: Call[] } {
  const calls: Call[] = []
  return {
    calls,
    async change(options) {
      calls.push({ method: 'change', options })
    },
    async reset(options) {
      calls.push({ method: 'reset', options })
    },
    async getName() {
      calls.push({ method: 'getName' })
      return getName()
    },
  }
}

const changes = (calls: Call[]) => calls.filter((c) => c.method === 'change' || c.method === 'reset')

test('Android launch: a fresh install already showing the white icon makes no native change', async () => {
  const plugin = fakePlugin(async () => ({ value: 'white' }))
  assert.equal(await syncNativeIconAtLaunch('android', 'white', plugin), false)
  assert.deepEqual(changes(plugin.calls), [])
})

test('Android launch: red already installed makes no native change', async () => {
  const plugin = fakePlugin(async () => ({ value: 'navy' }))
  assert.equal(await syncNativeIconAtLaunch('android', 'red', plugin), false)
  assert.deepEqual(changes(plugin.calls), [])
})

test('Android launch: stored red but the default icon installed switches to navy', async () => {
  const plugin = fakePlugin(async () => ({ value: 'white' }))
  assert.equal(await syncNativeIconAtLaunch('android', 'red', plugin), true)
  assert.deepEqual(changes(plugin.calls), [{ method: 'change', options: { name: 'navy', disable: ['white'] } }])
})

test('Android launch: stored white but navy installed switches back to white', async () => {
  const plugin = fakePlugin(async () => ({ value: 'navy' }))
  assert.equal(await syncNativeIconAtLaunch('android', 'white', plugin), true)
  assert.deepEqual(changes(plugin.calls), [{ method: 'change', options: { name: 'white', disable: ['navy'] } }])
})

test('Android launch: a failing icon query leaves the icon alone and does not throw', async () => {
  const plugin = fakePlugin(async () => {
    throw new Error('not implemented')
  })
  assert.equal(await syncNativeIconAtLaunch('android', 'red', plugin), false)
  assert.deepEqual(changes(plugin.calls), [])
})

test('Android launch: null, undefined or unknown names leave the icon alone', () => {
  for (const current of [null, undefined, '', 'MainActivity', 'red', 42, {}]) {
    assert.equal(shouldChangeAndroidIconAtLaunch('white', current), false, String(current))
    assert.equal(shouldChangeAndroidIconAtLaunch('red', current), false, String(current))
  }
})

test('Android launch: an empty plugin reply leaves the icon alone', async () => {
  const plugin = fakePlugin(async () => undefined as unknown as { value: string | null })
  assert.equal(await syncNativeIconAtLaunch('android', 'red', plugin), false)
  assert.deepEqual(changes(plugin.calls), [])
})

test('Android change never disables the icon it just enabled', () => {
  for (const variant of ['white', 'red'] as const) {
    const { name, disable } = androidChangeOptions(variant)
    assert.ok(!disable.includes(name), variant)
  }
})

test('Settings on Android always applies the pick', async () => {
  const plugin = fakePlugin(async () => ({ value: 'navy' }))
  await applyNativeIcon('android', 'red', plugin)
  await applyNativeIcon('android', 'white', plugin)
  assert.deepEqual(plugin.calls, [
    { method: 'change', options: { name: 'navy', disable: ['white'] } },
    { method: 'change', options: { name: 'white', disable: ['navy'] } },
  ])
})

test('iOS is unchanged: launch and Settings apply the icon without querying it', async () => {
  for (const apply of [syncNativeIconAtLaunch, applyNativeIcon]) {
    const plugin = fakePlugin(async () => ({ value: null }))
    await apply('ios', 'red', plugin)
    await apply('ios', 'white', plugin)
    assert.deepEqual(plugin.calls, [
      { method: 'change', options: { name: 'AppIconNavy' } },
      { method: 'reset', options: {} },
    ])
  }
})

test('the web makes no native calls', async () => {
  const plugin = fakePlugin(async () => ({ value: 'white' }))
  assert.equal(await syncNativeIconAtLaunch('web', 'red', plugin), false)
  await applyNativeIcon('web', 'red', plugin)
  assert.deepEqual(plugin.calls, [])
})

test('the wiring never resolves a promise with the Capacitor plugin object', () => {
  // Capacitor's plugin object throws on `.then` ("AppIcon.then() is not implemented on android"),
  // so `async function f() { return AppIcon }` rejects. Found in the Android emulator logs of
  // #343's first run: the launch query never ran and icon changes in Settings failed silently.
  const src = readFileSync('src/lib/appIcon.ts', 'utf8')
  assert.ok(!/return\s+AppIcon\b/.test(src), 'return the plugin inside an object, not bare')
  assert.ok(!/await\s+loadPlugin\(\)\s*\)/.test(src), 'destructure { plugin } from loadPlugin()')
  assert.match(src, /return \{ plugin: AppIcon \}/)
})
