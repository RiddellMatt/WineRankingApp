import { readStartScreen, logEvidence } from '../lib/screenshotEvidence'
import { hasCompletedRankingPreferenceSetup, saveLocalRankingPreference } from '../lib/ranking'
import { testServer } from '../lib/testServer'
import { loadWines, SAMPLE_WINES, saveWines } from '../storage'
import { probeServer } from './serverProbe'

/**
 * Screenshot builds only: what the phone holds before the app draws anything.
 * Every start gets the sample cellar and an answer to the ranking question,
 * except `first-run` and `welcome`, which find the app as a new person does (#519).
 * With a stand-in server nothing is ever seeded: the cellar is the account's (#648).
 */

let firstRun = false
export const isFirstRun = () => firstRun

export async function prepareStart(): Promise<void> {
  const server = testServer()
  if (server) void probeServer(server)
  const start = await readStartScreen()
  firstRun = start === 'first-run' || start === 'welcome'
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
