// Which test files `npm test` runs, and in what order. The runner is run-tests.mjs.
//
// A few slow files test the simulator scripts, the launch screens and the website.
// A pull request, or a branch on a developer's or agent's machine, runs one only
// when something it reads has changed. main runs everything (TEST_ALL=1 forces that).
// When a slow test starts reading a new file, add it here.

// The order matters: with three files at a time, a slow one that starts late is
// the one everything waits for. The rest follow by name. Only the very long files
// are listed: starting the sign-in and ad tests together made their timed waits fail.
export const SLOW_FIRST = [
  'sim-flows-3.test.ts',
  'launch-screen.test.ts',
  'site-render.test.ts',
  'sim-flows.test.ts',
  'sim-flows-2.test.ts',
]

const ALWAYS_RELATED = [
  /^package(-lock)?\.json$/,
  /^tsconfig[^/]*\.json$/,
  /^vite\.config\.ts$/,
  /^scripts\/(run-tests|test-selection|test-parts)\./,
]

// What the simulator scripts and their stand-in server are made of or read.
const SIMULATOR = [
  /^scripts\/(sim[-_]|stand-in|launch)/,
  /^scripts\/(codemagic|harness|fixtures)\//,
  /^(mobile|ios)\//,
  /^codemagic\.yaml$/,
  /^capacitor\.config\.ts$/,
]

export const GROUPS = [
  {
    name: 'simulator script tests',
    files: /^sim-flows(-\d+)?\.test\./,
    related: [
      ...SIMULATOR,
      /^src\/screenshot\//,
      /^src\/lib\/(screenshot|testServer|ocrCheck|userGuide|aiScanConsentCopy)/,
      /^src\/(App\.tsx|config\.ts|brand\.ts)$/,
      /^src\/components\/(RankingPreferenceModal|WineForm)\.tsx$/,
      /^supabase\/functions\/_shared\/scanQuota\.ts$/,
    ],
  },
  {
    // GitHub's runners skip its slow half for want of ffmpeg, even on main: this list is its only guard.
    // CI always runs the rest.
    name: 'launch screen tests',
    files: /^launch-screen\.test\./,
    localOnly: true,
    related: [...SIMULATOR, /^android\//, /^public\/brand\//, /^src\/index\.css$/, /^src\/components\/AppLaunchOverlay\.tsx$/],
  },
  {
    // GitHub's runners have no Playwright, so these never run there: this list is their only guard.
    name: 'website page tests',
    files: /^site-render\.test\./,
    localOnly: true,
    related: [/^(site|public)\//, /^index\.html$/, /^src\/(brand|ocrAssets)\.ts$/, /^scripts\/(generate-og-image\.mjs|og-card\.html)$/],
  },
]

/**
 * `changed` is the paths this branch changes, or null when that isn't known.
 * Anything in doubt runs everything.
 */
export function selectTests(names, changed, env = process.env) {
  const order = (name) => (SLOW_FIRST.indexOf(name) + 1) || SLOW_FIRST.length + 1
  const sorted = [...names].sort((a, b) => order(a) - order(b) || a.localeCompare(b))
  const ci = Boolean(env.CI)
  const all = env.TEST_ALL === '1' || (ci && env.GITHUB_EVENT_NAME !== 'pull_request') || !changed?.length
  const left = all ? [] : GROUPS.filter((group) => !(ci && group.localOnly) && !changed.some((path) =>
    // A group whose own test file changed always runs.
    (path.startsWith('scripts/') && group.files.test(path.slice('scripts/'.length))) || [...ALWAYS_RELATED, ...group.related].some((rule) => rule.test(path))))
  return {
    files: sorted.filter((name) => !left.some((group) => group.files.test(name))),
    left: left.map((group) => ({ name: group.name, files: sorted.filter((name) => group.files.test(name)) })).filter((group) => group.files.length),
  }
}
