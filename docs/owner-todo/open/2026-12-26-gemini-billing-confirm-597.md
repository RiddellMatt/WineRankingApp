### AI scan billing: two things to confirm (#597)

- [ ] **Tell Claude the monthly cap, and that billing is on the right project** (2026-12-26, issue #597). About 2 minutes, at a computer, before the photo question (#639) merges.
  1. In Google AI Studio, on the **Spend** page, read **Monthly spend cap**. If none is set, set one; $25 was suggested as a start.
  2. On the **API keys** page, check that Decanti's key belongs to the project billing is on, and that it shows a paid tier.
  3. Tell Claude both in chat. Never paste the key.
  Why: without a cap a busy day has no limit, and the wording in #639 is only true if this key is on the paid tier.
