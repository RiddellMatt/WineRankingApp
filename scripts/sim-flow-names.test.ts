/** The flow files against the app and the guide. Apart from sim-flows.test.ts, which is slow, because it reads the docs. */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const ROOT = new URL('..', import.meta.url).pathname
const FLOWS = readdirSync(join(ROOT, 'mobile/flows')).map((file) => file.replace(/\.yaml$/, ''))

test('every flow names a screen the app has, never lets Maestro grant permissions, and is documented', () => {
  const mode = readFileSync(join(ROOT, 'src/lib/screenshotMode.ts'), 'utf8')
  const guide = readFileSync(join(ROOT, 'mobile/CODEMAGIC_SETUP.md'), 'utf8')
  for (const flow of FLOWS) {
    const body = readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')
    const screen = body.match(/^# screen: (.+)$/m)?.[1]
    assert.ok(screen && mode.includes(`'${screen}'`), flow)
    assert.match(body, /- launchApp:\n {4}stopApp: false\n {4}permissions: \{\}\n/, flow)
    assert.ok(guide.includes(`\`${flow}\``), `${flow} isn't in mobile/CODEMAGIC_SETUP.md`)
  }
})
