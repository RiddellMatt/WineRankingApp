/**
 * The stand-in server a simulator build may use instead of Supabase
 * (scripts/harness/standIn.mjs, #648). Only a build with both VITE_SCREENSHOT_MODE=1
 * and VITE_TEST_SERVER has it, and only at 127.0.0.1, the machine the app itself
 * runs on. Any other build has neither the address nor the key: scripts/stand-in.test.ts
 * reads the bundle, and scripts/codemagic/check_ios_links.py the finished store app.
 */

/** Made up. The stand-in refuses any other. */
export const TEST_SERVER_KEY = 'sb_publishable_decanti-stand-in'
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{4,5}$/

export function testServer(): { url: string; anonKey: string } | null {
  if (import.meta.env.VITE_SCREENSHOT_MODE !== '1') return null
  const url = import.meta.env.VITE_TEST_SERVER as string | undefined
  return url && LOOPBACK.test(url) ? { url, anonKey: TEST_SERVER_KEY } : null
}

export function isTestServer(url: string, anonKey: string): boolean {
  const test = testServer()
  return test !== null && url === test.url && anonKey === test.anonKey
}
