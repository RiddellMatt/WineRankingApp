import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'

const root = resolve(import.meta.dirname, '..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')
const installed: Record<string, { version: string }> = JSON.parse(read('package-lock.json')).packages
const version = (name: string) => installed[`node_modules/@capacitor/${name}`].version

test('Capacitor core, CLI, iOS and Android are one 8.x version with the 2026 security fixes (#592)', () => {
  const core = version('core')
  for (const name of ['cli', 'ios', 'android']) assert.equal(version(name), core, `@capacitor/${name}`)
  // 8.7.0 is the first 8.5+ release with all four fixes: GHSA-rvm3-566m-v7fv (8.5.1),
  // GHSA-jjx3-p5hf-mvvc and GHSA-2wpp-cw6c-mj9q (8.6.3), GHSA-7h4g-wwcm-g79w (8.7.0).
  const [major, minor] = core.split('.').map(Number)
  assert.equal(major, 8)
  assert.ok(minor >= 7, `${core} is older than 8.7.0`)
})

test('the iPhone app pins the same Capacitor as package-lock.json (#592)', () => {
  // Xcode takes Capacitor's native code from this pin, not from node_modules.
  const pin = /capacitor-swift-pm\.git", exact: "([^"]+)"/.exec(read('ios/App/CapApp-SPM/Package.swift'))?.[1]
  assert.equal(pin, version('ios'))
})
