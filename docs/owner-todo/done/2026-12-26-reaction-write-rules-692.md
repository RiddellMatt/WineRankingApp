### Reaction rules (#692)

- [x] **Apply the reaction rules migration** (2026-12-26, #692, PR #719). Done 2026-12-26 with Matt's OK in chat ("Apply and test"): `20270102_reaction_write_rules.sql` is live, and the read-only check gave 4 rows, all true.
- [x] **One live test between the two test accounts** (2026-12-26, #692). Done 2026-12-26: Freetester reacted, changed the reaction and removed it, on a wine and on a test badge. All 6 steps passed with exactly 4 notices, and everything the test added was removed.
