# How to raise the minimum version

An iPhone or Android build that is too old shows one screen, "Time to update", with a button to its store. The oldest build that still works is in `public/app-version.json`, which the site publishes at `https://decantiwine.com/app-version.json`:

```json
{ "ios": { "minBuild": 0 }, "android": { "minBuild": 0 } }
```

`minBuild` is a **build number** (iOS `CFBundleVersion`, Android `versionCode`), not the version name. The two platforms number separately. A build below it is blocked; the build itself and newer ones open. The app asks at launch, on return and when the connection comes back (`src/lib/minVersion.ts`). If it can't get a clear answer, it opens as usual.

**A wrong number locks out everyone on that platform**, so:

1. Only with Matt's OK for that exact number. Merging deploys the site, and the change is live.
2. Only to a build that has been public in that store for at least 24 hours. Never one still in review or in a phased rollout: people would be locked out with nothing to update to. Read the live build number from App Store Connect or the Play Console, not from the version name.
3. One platform at a time.
4. After the deploy, open the live file and check it. Phones follow within about 10 minutes, the site's cache time.
5. **To undo it, lower the number and merge.** That also takes about 10 minutes to reach phones; a blocked app comes back by itself when it is opened again.

**Two warnings:**

- Never raise the minimum to a build that drops an OS version some people are on. Their Update button can't help them.
- Deleting the file, or a platform's entry, does not release a blocked app that is still running. Only lowering the number does (or, for a `testBuild` block, removing `testBuild`).

`scripts/app-version-file.test.ts` stops the deploy if the file is malformed, or if a minimum is above 0 while that store's switch in `src/brand.ts` is off. It can't know which build is live.

Local developer builds have low build numbers (Android: 1), so they are blocked once a minimum is raised.

## Trying the screen on a phone

`testBuild` blocks one exact build, for a TestFlight or Play internal build before that store's listing is live:

```json
{ "ios": { "minBuild": 0, "testBuild": 41 }, "android": { "minBuild": 0 } }
```

Adding it and removing it are two merges, each with Matt's OK. Remove it before that same build goes to the store; the test fails once the listing's switch is on. What to look for is in `docs/team/NATIVE_CHECKS.md` (#454).
