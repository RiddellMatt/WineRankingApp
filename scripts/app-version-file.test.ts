import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { APP_STORE_LIVE, PLAY_STORE_LIVE } from '../src/brand.ts'

// The oldest build that may run, read by every installed app (#454). A mistake
// here can lock everyone out, so the site isn't deployed while this fails.
// How to change it: mobile/MINIMUM_VERSION.md.

type Live = { ios: boolean; android: boolean }

/** What is wrong with the file, in plain words. */
function problems(text: string, live: Live): string[] {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    return ['not JSON']
  }
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
  if (!isObject(file)) return ['not an object']
  const found = Object.keys(file).filter((key) => key !== 'ios' && key !== 'android').map((key) => `unknown platform "${key}"`)
  for (const platform of ['ios', 'android'] as const) {
    const entry = file[platform]
    if (!isObject(entry)) {
      found.push(`${platform}: missing`)
      continue
    }
    for (const key of Object.keys(entry)) if (key !== 'minBuild' && key !== 'testBuild') found.push(`${platform}: unknown key "${key}"`)
    const { minBuild, testBuild } = entry
    if (!Number.isSafeInteger(minBuild) || (minBuild as number) < 0) found.push(`${platform}: minBuild must be a whole number, 0 or more`)
    else if ((minBuild as number) > 0 && !live[platform]) found.push(`${platform}: a minimum needs a live store listing to update from`)
    if ('testBuild' in entry) {
      if (!Number.isSafeInteger(testBuild) || (testBuild as number) < 1) found.push(`${platform}: testBuild must be one build number`)
      if (live[platform]) found.push(`${platform}: testBuild would lock out real users once the listing is live`)
    }
  }
  return found
}

test('public/app-version.json is safe to deploy (#454)', () => {
  const text = readFileSync(new URL('../public/app-version.json', import.meta.url), 'utf8')
  assert.deepEqual(problems(text, { ios: APP_STORE_LIVE, android: PLAY_STORE_LIVE }), [])
})

test('the guard catches each mistake (#454)', () => {
  const none: Live = { ios: false, android: false }
  const both: Live = { ios: true, android: true }
  const file = (ios: unknown, android: unknown = { minBuild: 0 }) => JSON.stringify({ ios, android })
  assert.deepEqual(problems(file({ minBuild: 0 }), none), [])
  assert.deepEqual(problems(file({ minBuild: 0, testBuild: 41 }), none), [])
  assert.deepEqual(problems(file({ minBuild: 40 }, { minBuild: 7 }), both), [])
  // One store live doesn't allow a minimum on the other.
  assert.deepEqual(problems(file({ minBuild: 40 }), { ios: true, android: false }), [])
  assert.equal(problems(file({ minBuild: 40 }), { ios: false, android: true }).length, 1)
  assert.equal(problems(file({ minBuild: 0 }, { minBuild: 1 }), { ios: true, android: false }).length, 1)
  assert.equal(problems(file({ minBuild: 0, testBuild: 41 }), both).length, 1)
  assert.equal(problems(file({ minBuild: 0 }, { minBuild: 0, testBuild: 41 }), both).length, 1)
  const wrong = ['', '{', 'null', '[]', '{}', JSON.stringify({ ios: { minBuild: 0 } }), file({}), file(5), file([]), file(null), file({ minBuild: '40' }), file({ minBuild: 1.5 }),
    file({ minBuild: -1 }), file({ minBuild: null }), file({ minBuild: 0, testBuild: '41' }), file({ minBuild: 0, testbuild: 41 }), '{"ios":{"minBuild":0},"android":{"minBuild":0},"web":{"minBuild":0}}']
  for (const text of wrong) assert.notDeepEqual(problems(text, none), [], text)
})
