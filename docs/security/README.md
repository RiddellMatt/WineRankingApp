# Security documents

Five short pages for launch (issue #594), plus the list of privacy mismatches. Each says what is true today, with proof. They link to the longer documents instead of repeating them.

| Page | What it answers |
|---|---|
| [1. Security rules](1-security-rules.md) | What the app accepts and refuses, where secrets live, limits on repeated tries, updates |
| [2. Login rules](2-login-rules.md) | Ways to sign in, guests, sessions, and who can see what |
| [3. Data rules](3-data-rules.md) | What is kept, for how long, who receives it, what deletion removes, and privacy laws |
| [4. Threat map](4-threat-map.md) | Every way in, its risk, its protection and how that was tested |
| [5. Launch checklist](5-launch-checklist.md) | Each protection with its proof, what is open, and Matt's sign-off |
| [6. Privacy mismatches](6-privacy-mismatches.md) | Where the app and its public promises differ, for Matt to decide |

## How to read the proof

Everything was checked on the night of 2026-12-24 against `main` at `ddd8587`; corrections after review were checked on 2026-12-25. Lines that changed since were checked on 2026-12-29 and 2026-12-30, against GitHub, the live migration and function lists, and the settings Matt read out. Each proof starts with one of these words:

- **Code:** read in the named file, or shown by the named test.
- **Live:** read that night from the running service, without changing anything: the Supabase project, the PostHog project settings or GitHub.
- **Record:** a dated note in this repository says it was checked then. It wasn't checked again.
- **Not checked:** nobody could check it from here. The reason is given, and Matt's steps are in his [to-do list](../OWNER_TODO.md).

"Code" shows what the code says, not that someone tried to break it. No outside security test has been done.

## Rules for these pages

- This repository is public. Name an open weakness by its issue number only, and never write a secret here.
- When a fix ships, update the line, its proof and the open list in page 5.
- Background: [security audit](../SECURITY_AUDIT.md), [architecture map](../ARCHITECTURE.md), [launch readiness](../LAUNCH_READINESS.md) (release steps), [privacy policy](../../public/privacy.html).
