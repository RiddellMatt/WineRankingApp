### Reactions to badges and journeys send a notice (#622)

- [x] **OK the migration `20261231_milestone_reaction_notifications.sql`** (2026-12-25, #622). Done 2026-12-26, after Matt's approval in the night shift's chat: applied before #693 merged. One trigger calls the private function; nothing is left in `public`.
- [x] **OK a live check between the two test accounts** (2026-12-25, #622). Done 2026-12-26: Freetester reacted to a test badge event on Testuser, Testuser got exactly one notice, and the push function (version 23, with #691's wording) answered 200 and sent to Testuser's Android token. The reaction, both notices, the test event and the friendship were removed afterwards. Not seen: the push arriving on a phone.
