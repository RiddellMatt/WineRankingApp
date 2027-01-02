// No test or sample screen ever reaches a released app. Every run includes this one:
// it builds from src/, so it stays out of sim-flows.test.ts, which is often left out.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const ROOT = new URL('..', import.meta.url).pathname

test('the sample screens are in a screenshot bundle and never in a release one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'decanti-samples-'))
  const bundle = (name: string, env: Record<string, string>) => {
    const out = join(dir, name)
    execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'mobile', '--outDir', out, '--logLevel', 'error'], {
      cwd: ROOT, env: { ...process.env, VITE_SCREENSHOT_MODE: '', VITE_TEST_SERVER: '', ...env }, stdio: 'pipe',
    })
    return readdirSync(join(out, 'assets')).filter((file) => file.endsWith('.js')).map((file) => `${file}\n${readFileSync(join(out, 'assets', file), 'utf8')}`).join('\n')
  }
  try {
    // A wine on the sample menu, MenuScan's way in, the evidence lines and the module itself.
    const marks = ['stand-in-launches', 'saved-here', 'Quarry Lane Number Seven', 'decanti:screenshot-menu', 'DECANTI_TEXT', 'DECANTI_SCREEN', 'sampleScreens', 'share-closed-by-', 'reminders-', 'decanti.screenshot-launch', 'DECANTI_DATA', 'start-empty', 'photo-picked', 'menu-read', 'friend-reply', 'friend-refused', 'way-in-said', 'email-said', 'photo-said', 'after-background', 'pretends to be ', 'stands in for the App Store', 'welcome-offline', 'guide-offline', 'badge-toast:', 'pro-parts', 'Moth and Lantern Merlot', 'Réserve Spéciale']
    const release = bundle('release', {})
    for (const mark of marks) assert.ok(!release.includes(mark), `${mark} is in a release bundle`)
    const screenshots = bundle('screenshots', { VITE_SCREENSHOT_MODE: '1' })
    // The stand-in server (#648) is in neither, and takes both flags: its address, its key and what asks for it.
    const ADDRESS = 'http://127.0.0.1:8787'
    const stand = ['http://127.0.0.1', 'decanti-stand-in']
    for (const mark of [...stand, 'server-reached']) assert.ok(!release.includes(mark), `${mark} is in a release bundle`)
    assert.ok(!screenshots.includes(stand[0]), 'the ordinary screenshot bundle has the address')
    const served = bundle('served', { VITE_SCREENSHOT_MODE: '1', VITE_TEST_SERVER: ADDRESS })
    for (const mark of [ADDRESS, ...stand, 'server-reached']) assert.ok(served.includes(mark), `${mark} isn't in the bundle for the stand-in server, so the check above proves nothing`)
    // Were the address set for a release by mistake, nothing would use it, and check_ios_links.py would stop the .ipa.
    const mistake = bundle('mistake', { VITE_TEST_SERVER: ADDRESS })
    for (const mark of [stand[1], 'server-reached']) assert.ok(!mistake.includes(mark), `${mark} is in a release bundle built with VITE_TEST_SERVER`)
    // The menu's picture is only ever in the simulator's photo library.
    for (const name of ['release', 'screenshots']) assert.deepEqual((readdirSync(join(dir, name), { recursive: true }) as string[]).filter((file) => /sample-menu/.test(file)), [])
    for (const mark of marks) assert.ok(screenshots.includes(mark), `${mark} isn't in the screenshot bundle, so the check above proves nothing`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
