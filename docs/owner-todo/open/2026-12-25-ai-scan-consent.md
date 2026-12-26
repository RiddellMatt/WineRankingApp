### The question before the first AI scan (#616)

- [ ] **Before merging, check the wording against Google's paid Gemini API terms** (2026-12-25, issue #616; billing is #597). About 5 minutes.
  1. Open https://aistudio.google.com/docs/terms and find the part on Paid Services.
  2. Confirm two things: Google doesn't use paid content to improve its products, and it logs it only for a limited time, for abuse and safety checks and for legal or regulatory disclosures. If either differs, tell Claude in chat.
  Why: the sheet, the switch and the privacy policy all promise both. Claude read the page on 2026-12-25 and added "and for legal requirements" to match it; your own read is still the check.
- [ ] **Run one real AI scan on a phone** (2026-12-25, issue #616), after the pull request for #616 is merged and billing is on ([the billing steps](#launch-plan-547-2026-12-23), #597).
  1. In the app, scan a menu, tap "Allow AI scan" and check that wines come back.
  Why: tests use a stand-in for Google, so this is the first real scan through the new question.
