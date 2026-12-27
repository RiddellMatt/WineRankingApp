import { logEvidence } from '../lib/screenshotEvidence'

const WAIT_MS = 5000

/**
 * Builds with the stand-in server only (src/lib/testServer.ts, #648): whether
 * this phone's web view may talk to it at all, asked the way the app asks, and
 * if not, what a page can tell about why. The server's own record says the rest.
 */
export async function probeServer({ url, anonKey }: { url: string; anonKey: string }): Promise<void> {
  const ask = (options: RequestInit) => {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), WAIT_MS)
    return fetch(`${url}/auth/v1/settings`, { cache: 'no-store', signal: abort.signal, ...options }).finally(() => clearTimeout(timer))
  }
  let problem = ''
  try {
    const { status } = await ask({ headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } })
    if (status !== 200) problem = `it answered ${status}`
  } catch (err) {
    // Asked again in the one way that needs no permission from the server.
    const plain = await ask({ mode: 'no-cors' }).then(() => true, () => false)
    problem = `${plain ? 'it can be reached, but the web view keeps its answers from the app (CORS)' : 'no answer: the web view or iOS blocked the request, or nothing is listening'} (${String(err)})`
  }
  void logEvidence(`DECANTI_DATA ${problem ? 'FAIL' : 'PASS'} check=server-reached page=${location.origin} server=${url}${problem ? `: ${problem}` : ''}`)
}
