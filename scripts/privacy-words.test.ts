import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

// Issue #642: the privacy manifest, the planned App Privacy answers, the policy, the
// delete-account page and the app say the same thing. Apple compares the first two.

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

/** Data type -> [linked to the person, used for tracking, purposes], as the manifest declares it. */
function manifest(): Record<string, [boolean, boolean, string[]]> {
  const xml = read('ios/App/App/PrivacyInfo.xcprivacy').split('NSPrivacyCollectedDataTypes</key>')[1]
  return Object.fromEntries(
    [...xml.matchAll(/<dict>([\s\S]*?)<\/dict>/g)].map(([, entry]) => {
      const flag = (name: string) => new RegExp(`<key>NSPrivacyCollectedDataType${name}</key>\\s*<true/>`).test(entry)
      const type = entry.match(/<string>NSPrivacyCollectedDataType(\w+)<\/string>/)?.[1] ?? ''
      const purposes = [...entry.matchAll(/DataTypePurpose([A-Z]\w+)<\/string>/g)].map((m) => m[1]).sort()
      return [type, [flag('Linked'), flag('Tracking'), purposes]]
    }),
  )
}

/** Apple's name for each type, as the planned answers write it. */
const NAMES: Record<string, string> = {
  EmailAddress: 'Email Address',
  Name: 'Name',
  UserID: 'User ID',
  Contacts: 'Contacts',
  PhotosorVideos: 'Photos or Videos',
  OtherUserContent: 'Other User Content',
  PurchaseHistory: 'Purchase History',
  PreciseLocation: 'Precise Location',
  ProductInteraction: 'Product Interaction',
  CrashData: 'Crash Data',
  DeviceID: 'Device ID',
  AdvertisingData: 'Advertising Data',
}

const PURPOSES = { AppFunctionality: 'App Functionality', Analytics: 'Analytics', ThirdPartyAdvertising: 'Third-Party Advertising' }

test('the privacy manifest and the planned App Privacy answers match', () => {
  const declared = manifest()
  assert.deepEqual(Object.keys(declared).sort(), Object.keys(NAMES).sort())

  const answers = read('docs/LAUNCH_READINESS.md').match(/\*\*App Privacy\*\* answers:\n([\s\S]*?)\n- \[/)?.[1].split('\n') ?? []
  for (const [type, [linked, tracking, purposes]] of Object.entries(declared)) {
    const lines = answers.filter((line) => line.includes(`*${NAMES[type]}*`) || line.includes(`*${NAMES[type]}:`))
    assert.equal(lines.length, 1, `one planned answer for ${NAMES[type]}`)
    const [line] = lines
    assert.equal(/(?<!not )linked to the user/.test(line), linked, `${NAMES[type]}: linked`)
    assert.equal(/used for tracking/.test(line), tracking, `${NAMES[type]}: tracking`)
    const planned = Object.entries(PURPOSES).filter(([, words]) => line.includes(words)).map(([key]) => key).sort()
    assert.deepEqual(planned, purposes, `${NAMES[type]}: purposes`)
  }
})

test('the policy and the delete-account page say the same about a guest account left behind (#1030, #1023)', () => {
  const words = (path: string) => read(path).replaceAll('’', "'").replace(/\s+/g, ' ')
  const policy = words('public/privacy.html')
  assert.match(policy, /That includes a guest account you stop using\./)
  const promise = "If you bring all of a guest account's wines into another account, we delete the guest account, and any link it shared, 30 days later"
  const unless = "We keep it if we can't confirm that every wine and photo is still in the other account, if the guest account has Pro or is used again, or if a report or a suspension is involved."
  assert.ok(policy.includes(`${promise}. ${unless}`))
  assert.ok(words('public/delete-account.html').split('id="what-stays"')[1]?.includes(`${promise}. ${unless}`))
})

test('the policy and the delete-account page give the 90 days the database keeps a report (#1138)', () => {
  const words = (path: string) => read(path).replaceAll('’', "'").replace(/\s+/g, ' ')
  assert.match(read('supabase/migrations/20270118_report_holds.sql'), /delete_after timestamptz not null default now\(\) \+ interval '90 days'/)
  assert.ok(words('public/privacy.html').includes("we keep the report and its note, the reported account's name and profile photo, and the reported wine (or all of that account's wines, if the report is about the account) for 90 days in a restricted store, then delete it."))
  assert.ok(words('public/delete-account.html').split('id="what-stays"')[1]?.includes('the report and the content it is about, for 90 days.'))
})

test('the policy names the usage switch as the app does', () => {
  const label = read('src/components/AccountPanel.tsx').match(/<span>(Share [^<]*usage stats)[^<]*<\/span>/)?.[1]
  assert.ok(label)
  // The events carry the account ID.
  assert.doesNotMatch(label, /anonymous/i)
  assert.ok(read('public/privacy.html').includes(`“${label}”`))
})

test('the delete-account page says what stays, and the policy links to it', () => {
  const page = read('public/delete-account.html')
  assert.match(page, /<h2 id="what-stays">/)
  assert.doesNotMatch(page, /None of it stays/)
  assert.match(read('public/privacy.html'), /href="\.\/delete-account\.html#what-stays"/)
})

test('the analytics doc gives usage events and crash reports the manifest’s purposes', () => {
  const labels = read('docs/ANALYTICS.md').split('## Store privacy labels')[1]?.split('**Google Play')[0] ?? ''
  const sentence = labels.match(/\*Usage Data → Product Interaction\*[^.]*\./)?.[0] ?? ''
  assert.match(sentence, /\*Diagnostics → Crash Data\*/)
  const declared = manifest()
  for (const type of ['ProductInteraction', 'CrashData']) {
    const [linked, tracking, purposes] = declared[type]
    assert.equal(/(?<!not )linked to the user/.test(sentence), linked, `${type}: linked`)
    assert.equal(!/\*\*not\*\* used for tracking/.test(sentence), tracking, `${type}: tracking`)
    const said = Object.entries(PURPOSES).filter(([, words]) => sentence.includes(`*${words}*`)).map(([key]) => key).sort()
    assert.deepEqual(said, purposes, `${type}: purposes`)
  }
})

test('no page or screen says friends see less than the policy says they do (#926)', () => {
  const flat = (path: string) => read(path).replace(/\s+/g, ' ')
  const whole = /whole cellar and wish list, including/
  assert.match(flat('public/privacy.html'), whole)

  const pages = ['site', 'public'].flatMap((folder) =>
    readdirSync(new URL(`../${folder}`, import.meta.url), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.html'))
      .map((file) => `${folder}/${file}`),
  )
  const about = /\b(notes?|bottles?|wines?|cellar|wish list)\b/i
  const promise = /\bprivate\b|choose to share|until you share/i
  for (const page of pages.filter((path) => path !== 'public/privacy.html')) {
    const claims = flat(page).split(/[.<>"]/).filter((sentence) => about.test(sentence) && promise.test(sentence))
    assert.deepEqual(claims, [], page)
  }
  for (const page of ['site/index.html', 'public/cellar-tracker.html']) assert.match(flat(page), whole, page)

  const preview = read('src/components/ProfilePublicPreview.tsx')
  assert.doesNotMatch(preview, /only see/i)
  assert.match(preview, /Friends can see your whole cellar and wish list\./)
})
