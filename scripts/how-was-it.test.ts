import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  cancelAllHowWasIt,
  cancelHowWasItExcept,
  howWasItCopy,
  howWasItFireAt,
  reminderIdForWine,
  scheduleHowWasIt,
  setNotificationsLoaderForTest,
} from '../src/lib/howWasIt.ts'

test('an evening save is asked about the next morning at 10', () => {
  const at = howWasItFireAt(new Date(2026, 11, 12, 20, 30))
  assert.deepEqual([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()], [2026, 11, 13, 10, 0])
})

test('a save after midnight is asked about the same morning', () => {
  const at = howWasItFireAt(new Date(2026, 11, 13, 1, 15))
  assert.deepEqual([at.getDate(), at.getHours()], [13, 10])
})

test('month ends roll over', () => {
  const at = howWasItFireAt(new Date(2026, 11, 31, 21, 0))
  assert.deepEqual([at.getFullYear(), at.getMonth(), at.getDate()], [2027, 0, 1])
})

test('reminder ids are stable positive ints', () => {
  const id = reminderIdForWine('3f2b8c1e-4a5d-4e6f-9a0b-1c2d3e4f5a6b')
  assert.equal(id, reminderIdForWine('3f2b8c1e-4a5d-4e6f-9a0b-1c2d3e4f5a6b'))
  assert.ok(Number.isInteger(id) && id > 0 && id <= 2_000_000_000)
  assert.notEqual(id, reminderIdForWine('another-wine'))
})

test('copy names the wine, or falls back', () => {
  assert.equal(howWasItCopy('Barolo Riserva').body, 'Rate the Barolo Riserva while you remember it.')
  assert.equal(howWasItCopy('  ').body, 'Rate last night’s wine while you remember it.')
})

// #348: Capacitor's plugin object throws on `.then`, so an async function that
// returns it bare rejects, and the reminder was never scheduled on a phone.

type Call = [string, unknown]

/** A fake LocalNotifications that, like Capacitor's proxy, throws when treated as a thenable. */
function capacitorLikeNotifications(display = 'prompt') {
  const calls: Call[] = []
  const impl: Record<string, (arg?: unknown) => Promise<unknown>> = {
    checkPermissions: async () => (calls.push(['checkPermissions', null]), { display }),
    requestPermissions: async () => (calls.push(['requestPermissions', null]), { display: 'granted' }),
    cancel: async (arg) => (calls.push(['cancel', arg]), undefined),
    schedule: async (arg) => (calls.push(['schedule', arg]), undefined),
  }
  const plugin = new Proxy(impl, {
    get(target, prop) {
      if (prop === 'then') throw new Error('"LocalNotifications.then()" is not implemented on android')
      return target[prop as string]
    },
  })
  return { calls, plugin }
}

function withMemoryStorage(): void {
  const store = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
}

test('a menu save asks for permission once and schedules the next 10:00', async (t) => {
  withMemoryStorage()
  const { calls, plugin } = capacitorLikeNotifications()
  setNotificationsLoaderForTest(async () => ({ notifications: plugin as never }))
  t.after(() => setNotificationsLoaderForTest(null))
  const warn = t.mock.method(console, 'warn', () => {})

  await scheduleHowWasIt({ id: 'wine-1', name: 'Barolo' }, new Date(2026, 11, 12, 20, 30))

  assert.equal(warn.mock.callCount(), 0, 'no swallowed error')
  assert.deepEqual(
    calls.map(([name]) => name),
    ['checkPermissions', 'requestPermissions', 'cancel', 'schedule'],
  )
  const scheduled = calls[3][1] as { notifications: { id: number; schedule: { at: Date }; extra: unknown }[] }
  const [n] = scheduled.notifications
  assert.equal(n.id, reminderIdForWine('wine-1'))
  assert.deepEqual(n.schedule.at, new Date(2026, 11, 13, 10, 0))
  assert.deepEqual(n.extra, { kind: 'how_was_it', wineId: 'wine-1' })
})

test('leaving Want to try cancels that reminder, and cancel all cancels the rest', async (t) => {
  withMemoryStorage()
  const { calls, plugin } = capacitorLikeNotifications('granted')
  setNotificationsLoaderForTest(async () => ({ notifications: plugin as never }))
  t.after(() => setNotificationsLoaderForTest(null))
  const warn = t.mock.method(console, 'warn', () => {})

  await scheduleHowWasIt({ id: 'a', name: 'A' })
  await scheduleHowWasIt({ id: 'b', name: 'B' })
  calls.length = 0

  await cancelHowWasItExcept(new Set(['b']))
  assert.deepEqual(calls, [['cancel', { notifications: [{ id: reminderIdForWine('a') }] }]])

  calls.length = 0
  await cancelAllHowWasIt()
  assert.deepEqual(calls, [['cancel', { notifications: [{ id: reminderIdForWine('b') }] }]])
  assert.equal(warn.mock.callCount(), 0, 'no swallowed error')
})

test('no Capacitor plugin is returned bare (it would reject the promise)', () => {
  const howWasIt = readFileSync('src/lib/howWasIt.ts', 'utf8')
  assert.ok(!/return\s+LocalNotifications\b/.test(howWasIt), 'return the plugin inside an object')
  assert.match(howWasIt, /return \{ notifications: LocalNotifications \}/)

  // The same bug hit the app icon (#343). Guard every plugin name the app imports or registers.
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (/\.tsx?$/.test(name)) files.push(path)
    }
  }
  walk('src')
  const offenders: string[] = []
  for (const file of files) {
    const src = readFileSync(file, 'utf8')
    const names = new Set<string>()
    for (const m of src.matchAll(/\{([^{}]*)\}\s*(?:=\s*await\s+import\(|from\s+)['"]@capacitor(?:-community)?\/(?!core)[^'"]+['"]/g)) {
      for (const part of m[1].split(',')) {
        const local = part.trim().split(/\s+as\s+/).pop()?.trim()
        if (local && /^[A-Z]\w*$/.test(local)) names.add(local)
      }
    }
    for (const m of src.matchAll(/const\s+(\w+)\s*=\s*registerPlugin\b/g)) names.add(m[1])
    for (const name of names) {
      if (new RegExp(`return\\s+${name}\\s*(?:;|\\n|$)`).test(src)) offenders.push(`${file}: return ${name}`)
    }
  }
  assert.deepEqual(offenders, [])
})
