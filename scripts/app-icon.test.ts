import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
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

/** Every reply that means the white icon: nil sent as null, or a reply with no value. */
const IOS_WHITE = [{ value: null }, { value: undefined }, {}] as { value: string | null }[]
const IOS_RED = { value: 'AppIconNavy' }

test('iOS launch: the icon already matches the stored choice, so nothing is changed (#640)', async () => {
  const same = [...IOS_WHITE.map((reply) => ['white', reply] as const), ['red', IOS_RED] as const]
  for (const [variant, reply] of same) {
    const plugin = fakePlugin(async () => reply)
    assert.equal(await syncNativeIconAtLaunch('ios', variant, plugin), false)
    assert.deepEqual(plugin.calls, [{ method: 'getName' }], `${variant} ${JSON.stringify(reply)}`)
  }
})

test('iOS launch: stored red but the white icon installed switches to red (#640)', async () => {
  for (const reply of IOS_WHITE) {
    const plugin = fakePlugin(async () => reply)
    assert.equal(await syncNativeIconAtLaunch('ios', 'red', plugin), true)
    assert.deepEqual(plugin.calls, [{ method: 'getName' }, { method: 'change', options: { name: 'AppIconNavy' } }])
  }
})

test('iOS launch: stored white but the red icon installed switches back to white (#640)', async () => {
  const plugin = fakePlugin(async () => IOS_RED)
  assert.equal(await syncNativeIconAtLaunch('ios', 'white', plugin), true)
  assert.deepEqual(plugin.calls, [{ method: 'getName' }, { method: 'reset', options: {} }])
})

test('iOS launch: a failing icon query leaves the icon alone and does not throw (#640)', async () => {
  for (const variant of ['white', 'red'] as const) {
    const plugin = fakePlugin(async () => {
      throw new Error('not implemented')
    })
    assert.equal(await syncNativeIconAtLaunch('ios', variant, plugin), false)
    assert.deepEqual(changes(plugin.calls), [])
  }
})

test('iOS launch: no reply, or an unknown name, leaves the icon alone (#640)', async () => {
  const odd = [undefined, null, 'AppIconNavy', 42, { value: '' }, { value: 'AppIcon' }, { value: 'navy' }, { value: 42 }, { value: {} }]
  for (const variant of ['white', 'red'] as const) {
    for (const reply of odd) {
      const plugin = fakePlugin(async () => reply as { value: string | null })
      assert.equal(await syncNativeIconAtLaunch('ios', variant, plugin), false)
      assert.deepEqual(changes(plugin.calls), [], `${variant} ${JSON.stringify(reply)}`)
    }
  }
})

test('Settings on iOS always applies the pick, without a query', async () => {
  const plugin = fakePlugin(async () => IOS_RED)
  await applyNativeIcon('ios', 'red', plugin)
  await applyNativeIcon('ios', 'white', plugin)
  assert.deepEqual(plugin.calls, [
    { method: 'change', options: { name: 'AppIconNavy' } },
    { method: 'reset', options: {} },
  ])
})

test('launch checks the icon once, from main.tsx only (#640)', () => {
  // Two checks at once could both see the old icon and both change it: two alerts.
  const callers = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file))
    .flatMap((file) => [...readFileSync(`src/${file}`, 'utf8').matchAll(/(?<!function )\binitAppIcon\(/g)].map(() => file))
  assert.deepEqual(callers, ['main.tsx'])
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
