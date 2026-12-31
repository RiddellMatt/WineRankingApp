import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

export const name = 'closed: an unmocked request fails the run and is named'

export const check = async () => {
  const script = `
    import { openApp } from ${JSON.stringify(new URL('../index.mjs', import.meta.url).href)}
    const page = await openApp()
    await page.evaluate(() => Promise.allSettled([
      fetch('https://decanti-harness.supabase.co/rest/v1/table_nobody_mocked'), fetch('https://example.com/away'),
      // The place search has an answer of its own: no places (#556).
      fetch('https://photon.komoot.io/api/?q=Zq&limit=8&lang=en')]))
    await page.close()
    process.exitCode = 0`
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' })
  assert.equal(run.status, 1, run.stderr)
  assert.match(run.stderr, /HARNESS FAIL: 2 unmocked/)
  assert.match(run.stderr, /GET https:\/\/decanti-harness\.supabase\.co\/rest\/v1\/table_nobody_mocked/)
  assert.match(run.stderr, /GET https:\/\/example\.com\/away/)
}
