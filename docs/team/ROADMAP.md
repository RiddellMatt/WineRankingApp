# Roadmap

What's planned, in progress and recently shipped for Decanti. The CEO updates it every Friday. Newest first in each section; link the issue or pull request. Release-prep history before 2026-12-18 is in `docs/DEVELOPMENT_PLAN.md`.

## Now (this cycle): release by 2027-01-31

- #324 Basic scan works offline (OCR engine ships with the app, no jsDelivr): PR #333, reviewed (QA and UX pass after one round), waiting on Matt (`gate:board`: native-shell offline check unverified; +5.9 MB compressed download). Follow-ups filed: #334, #335.
- #325 A failed menu scan offers a next step: PR #331, reviewed (QA and UX pass after one round), waiting on Matt (`gate:board`: touches free-scan counting and the paywall trigger).
- Code items blocking release are GitHub issues labelled `p0`. Steps only Matt can do (company accounts, store listing, Sandbox purchase, device pass) stay in `docs/OWNER_TODO.md` and `docs/LAUNCH_READINESS.md` section (b).

## Next: the first 90 days after release (toward 500 new users)

- Growth plan in `docs/LAUNCH_READINESS.md` ("Growth: five changes for the first 90 days").

## Later

- Decide on "bottles at home" about 4 weeks after launch (`docs/COLLECTOR_SPEC.md`).

## Shipped

- 2026-12-18: Decanti put on the Lowcountry Labs agent system (this pull request).
