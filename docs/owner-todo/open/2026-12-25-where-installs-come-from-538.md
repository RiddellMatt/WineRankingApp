### Where installs come from (#538)

- [ ] **Read the new privacy policy wording** (2026-12-25, issue #538, pull request #629). About 2 minutes. It went live when that pull request merged.
  1. Open decantiwine.com/privacy.html and read **How you found the app**. It says the app asks Apple or Google Play when it first opens, before anyone can turn usage data off, that PostHog, our analytics provider, receives the answer, and that turning usage data off stops this from the next launch.
  2. If you'd rather nothing is asked before the person can choose, tell Claude in chat, before the build with #538 goes to review. The app would then have to ask permission or wait, and some ad installs would go uncounted.
  Why: it is new public text about people's data, and it promises what the app does.
- [ ] **Match the App Privacy answer to the new data** (2026-12-25, issue #538). About 3 minutes, at a computer, before the build with #538 goes to review.
  1. App Store Connect → Decanti → App Privacy → **Usage Data → Advertising Data**. If you haven't filled in App Privacy yet, use `docs/LAUNCH_READINESS.md` section 2, which includes this.
  2. Under what it's used for, keep **Third-Party Advertising** and add **Analytics**. It stays linked to the user. Leave the tracking answer as it is.
  Why: the app now records which ad or link led to an install, next to the account. Apple can reject a build whose answers leave data out.
- [ ] **Say OK in chat to start Apple's installs report** (2026-12-25, issue #538). Once the app is on the App Store. It is one write to App Store Connect, so Claude shows you the exact request first.
  1. Reply "start the installs report". Claude sends it once; the first files come 1 to 2 days later.
  Why: installs from the website, QR codes and the Instagram bio show up only there, and Apple has nothing for the weekly brief until someone asks.
- [ ] **Turn on Apple Ads in RevenueCat** (2026-12-25, issue #538). About 5 minutes, at a computer, before the first paid ad.
  1. RevenueCat → your project → Integrations → **Apple AdServices** → Add Apple Search Ads integration.
  2. With an Apple Ads Advanced account, use the Advanced section: **Sign in with Apple**, read-only access. With Basic, step 1 is all.
  3. When you set up the ads, leave age and gender targeting off. Apple hides where those installs came from.
  Why: RevenueCat then shows revenue by campaign and keyword name. Without it, PostHog still shows the campaign, but only as a number.
- [ ] **Make the first campaign link** (2026-12-25, issue #538). About 3 minutes, at a computer, a day after the first App Store downloads.
  1. App Store Connect → Decanti → Analytics → Acquisition → Campaigns → **+**, and name it `instagram_bio`.
  2. Put the link in the Instagram bio, and send it to Claude: the number after `pt=` goes in every other link.
  Why: Apple counts installs only from links with that number. The names to use are in `docs/ANALYTICS.md`.
