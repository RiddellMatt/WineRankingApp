import { isNativeApp } from '../lib/platform'
import { readStartScreen, logEvidence } from '../lib/screenshotEvidence'
import { findCopies, onSharedFile, receiveSharedFile, waitingSharedFile } from '../lib/sharedFile'
import { hasCompletedRankingPreferenceSetup, saveLocalRankingPreference } from '../lib/ranking'
import { testServer } from '../lib/testServer'
import { loadWines, SAMPLE_WINES, saveWines } from '../storage'
import { probeServer } from './serverProbe'
import { pretendConnection, pretendStore } from './standInPhone'

/**
 * Screenshot builds only: what the phone holds before the app draws anything.
 * Every start gets the sample cellar and an answer to the ranking question,
 * except `first-run`, `welcome` and `welcome-offline`, which find the app as a new person does (#519).
 * With a stand-in server nothing is ever seeded: the cellar is the account's (#648).
 */

let firstRun = false
export const isFirstRun = () => firstRun

const LAUNCHES_KEY = 'decanti.stand-in-launches'
/** The wine a form was saving, until that form has closed. */
export const SAVING_KEY = 'decanti.stand-in-saving'
let launch = 1
/** With a stand-in server, which launch of this install this is. A flow that closes the app opens it again as 2 and up. */
export const launchNumber = () => launch

/**
 * A flow opened the app again, so somebody has to be signed in already. Never clears or seeds anything.
 * Only `mayBeNobody` (`welcome-offline`) may open on the welcome screen again, and that has a line of its own.
 */
async function reopened(mayBeNobody: boolean): Promise<void> {
  // From before the first screen is drawn, as a welcome screen that goes by itself is wrong too.
  const watch = new MutationObserver(() => {
    if (!document.querySelector('.auth-welcome')) return
    watch.disconnect()
    void logEvidence(`DECANTI_DATA FAIL check=reopened:${launch}: the welcome screen was shown`)
  })
  if (!mayBeNobody) watch.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  const cutOff = localStorage.getItem(SAVING_KEY)
  localStorage.removeItem(SAVING_KEY)
  if (cutOff) void logEvidence(`DECANTI_DATA PASS check=cut-off:${cutOff.replace(/\s+/g, '-')}`)
  const { getSavedAccount, tokenHolds } = await import('../lib/supabase')
  const account = await getSavedAccount()
  if (!account && mayBeNobody) return void logEvidence(`DECANTI_DATA PASS check=reopened:${launch}:signed-out`)
  void logEvidence(account
    ? `DECANTI_DATA PASS check=reopened:${launch}:${tokenHolds(account.token) ? 'signed-in' : 'expired'}`
    : `DECANTI_DATA FAIL check=reopened:${launch}: nobody is signed in on this phone`)
}

/** The types of the test files handed over to this install, so a second delivery shows in a later launch too. */
const HANDED_KEY = 'decanti.stand-in-shared'
/** By then the app has read a copy and deleted it, and no flow has closed the app yet. */
const COPY_GONE_MS = 1500

/** The copies still in the Inbox, looked at before a later launch could clear them away. */
async function inboxCheck(type: string): Promise<void> {
  const { App } = await import('@capacitor/app')
  const { length } = await findCopies((await App.getInfo()).id)
  void logEvidence(`DECANTI_DATA ${length ? 'FAIL' : 'PASS'} check=shared-${type}:inbox-empty${length ? `: ${length} still there` : ''}`)
}

/**
 * Each file another app hands over (#940): a second delivery of one fails the run,
 * and so does a copy left behind. Only a test file's type is ever logged, no name.
 */
function watchSharedFiles(): void {
  let last = 0
  const look = () => {
    const shared = waitingSharedFile()
    if (!shared || shared.id === last) return
    last = shared.id
    if (!('file' in shared)) return void logEvidence('DECANTI_DATA FAIL check=shared:unopened: a file was handed over that could not be read')
    const type = /^shared-([a-z]+)/.exec(shared.file.name)?.[1]
    if (!type) return
    const handed = (localStorage.getItem(HANDED_KEY) ?? '').split(' ')
    const again = handed.includes(type)
    localStorage.setItem(HANDED_KEY, [...handed, type].join(' ').trim())
    void logEvidence(again ? `DECANTI_DATA FAIL check=shared-${type}:delivered-again: handed over twice` : `DECANTI_DATA PASS check=shared-${type}:delivered`)
    window.setTimeout(() => void inboxCheck(type).catch((err) => console.warn('screenshot evidence: could not look in the Inbox', err)), COPY_GONE_MS)
  }
  onSharedFile(look)
  // The file that opened the app may be here already: nothing takes it before the app is drawn.
  look()
}

/** scripts/sim-share.sh writes it when no app could hand Decanti a file (#940). */
const SHARE_FILE = 'screenshot-share.txt'

/**
 * Stands in for iOS handing over a file: takes the address of a copy already in
 * the app's Inbox. It skips iOS and Capacitor's own part, so it never shows that
 * sharing works: only what the app does with a file it was given.
 */
async function standInShare(): Promise<void> {
  if (!isNativeApp()) return
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
  const file = { path: SHARE_FILE, directory: Directory.Documents }
  const data = await Filesystem.readFile({ ...file, encoding: Encoding.UTF8 }).then((read) => read.data, () => null)
  if (typeof data !== 'string') return
  await Filesystem.deleteFile(file)
  // Each file it hands over is its first delivery, whatever a failed flow did before.
  localStorage.removeItem(HANDED_KEY)
  void receiveSharedFile(data.trim())
}

export async function prepareStart(): Promise<void> {
  watchSharedFiles()
  await standInShare().catch((err) => console.warn('screenshot start: no stand-in share', err))
  const server = testServer()
  const start = await readStartScreen()
  const offline = start === 'welcome-offline'
  firstRun = start === 'first-run' || start === 'welcome' || offline
  if (server) pretendStore()
  // Before the app draws anything, so it can open without a connection.
  if (server && offline) await pretendConnection(server)
  if (server && (start === 'welcome' || offline)) {
    launch = Number(localStorage.getItem(LAUNCHES_KEY) ?? 0) + 1
    localStorage.setItem(LAUNCHES_KEY, String(launch))
    if (launch > 1) return reopened(offline)
  }
  if (server) void probeServer(server)
  if (firstRun) {
    // Nothing is cleared: anything found here means this isn't a first run.
    const wines = loadWines().length
    const problems = [wines > 0 && `${wines} wines are here already`, hasCompletedRankingPreferenceSetup() && 'the ranking question is answered already'].filter(Boolean)
    void logEvidence(`DECANTI_DATA ${problems.length ? 'FAIL' : 'PASS'} check=start-empty wines=${wines}${problems.length ? `: ${problems.join('; ')}` : ''}`)
    return
  }
  if (server) return
  if (loadWines().length === 0) saveWines(SAMPLE_WINES)
  // Answer the one-time ranking question so it doesn't cover every screen.
  if (!hasCompletedRankingPreferenceSetup()) saveLocalRankingPreference('balanced')
}
