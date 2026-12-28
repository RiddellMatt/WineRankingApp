### Merge #852: test server modes for the simulator checks (#648)

Added 2026-12-28 by the day shift (pull request #852, issue #648).

- [x] **Say "merge #852" in the day shift's chat or the Decisions chat** (2026-12-28, #852 at `d088441`). It is test tooling only: the stand-in server's hang, drop, error and short-token modes and three simulator flows. QA passed the final commit and the gate labelled it `gate:auto`; it is left for you only because it changes `mobile/CODEMAGIC_SETUP.md` and `scripts/sim-screenshots.sh`, which no session may merge. Nothing changes for users. Why: until it is on `main`, the next simulator batch can't run the three flows that take save-while-unreachable checks off your phone list. Done 2026-12-28: merged as `de9963c4` after Matt said "Yes" in the day shift's chat.
