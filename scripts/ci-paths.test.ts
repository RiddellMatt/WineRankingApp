/** The website publishes only when a file listed in deploy.yml changes, so the list must cover what the site is built from. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const paths = read('.github/workflows/deploy.yml').match(/^ {4}paths:\n((?: {6}- .+\n)+)/m)![1].trim().split('\n').map((line) => line.replace(/^\s*- /, ''))
const covered = (file: string) => paths.some((path) => (/\*+$/.test(path) ? file.startsWith(path.replace(/\*+$/, '')) : file === path))

/** What vite.config.ts loads for the app's own builds. Nothing from them reaches the site. */
const APP_ONLY = ['scripts/apple-sign-in-logo.ts', 'scripts/harness/env.ts']

test('every file the site is built from starts a deploy', () => {
  const config = read('vite.config.ts')
  const imports = [...config.matchAll(/from '\.\/([^']+)'/g)].map((match) => match[1])
  assert.ok(imports.length >= 4, imports.join())
  const site = imports.filter((file) => !APP_ONLY.includes(file))
  for (const file of ['site/index.html', 'site/badges/app-store.svg', 'public/privacy.html', 'vite.config.ts', 'index.html', 'package-lock.json', 'scripts/store-badges.json', ...site]) {
    assert.ok(covered(file), `${file} is not in deploy.yml's paths`)
  }
  assert.equal(covered('src/App.tsx'), false)
})
