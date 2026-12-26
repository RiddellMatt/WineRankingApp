/**
 * Every word the app shows about AI scan photos going to Google, in one place
 * (#616). MATT APPROVES these. They must also match `public/privacy.html`.
 *
 * Raise AI_SCAN_CONSENT_VERSION when what is shared, or with whom, changes:
 * everyone is then asked again. A clearer sentence alone doesn't need it.
 */
export const AI_SCAN_CONSENT_VERSION = 1

const DISCLOSURE =
  "AI scan sends your photo to Google (Gemini) to read the wine list, shelf or label. Google doesn't use it to improve its products, and keeps a log for a limited time for abuse and safety checks, and for legal requirements."

export const AI_SCAN_CONSENT_COPY = {
  /** The sheet before the first AI scan. */
  title: 'Send scan photos to Google?',
  body: `${DISCLOSURE} You can turn this off in More → Edit profile.`,
  privacyLink: 'Privacy policy',
  allow: 'Allow AI scan',
  decline: 'Not now',
  /** Under "Not now": what happens instead. */
  declineHint: 'Reads it on your phone instead. Less accurate.',
  declineHintShelf: 'Shelf scan needs AI scan.',

  /** Under basic scan results while AI scan is off, with a link to the sheet. */
  offLine: 'AI scan is off.',
  offLink: 'Turn on',
  /** The toast after turning it on from that link, when no photo is waiting. */
  turnedOn: 'AI scan is on. Your next scan will use it.',

  /** The card in place of a shelf scan while AI scan is off. */
  shelfOffTitle: 'Shelf scan needs AI scan',
  shelfOffDetail: "AI scan is off, so your photo wasn't sent.",
  shelfOffButton: 'Turn on AI scan',

  /** More → Edit profile → Privacy. */
  settingLabel: 'AI scan (sends photos to Google)',
  settingDetail: DISCLOSURE,
} as const
