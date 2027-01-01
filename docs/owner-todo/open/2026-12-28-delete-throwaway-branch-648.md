### Delete a throwaway branch (#648)

- [ ] **Delete the branch `claude/648-negative-throwaway` on GitHub** (2026-12-28, day shift, #648). On the repository's Branches page, find it and press the bin. It holds one commit that breaks the app on purpose (the save wait set to 14 seconds) for the simulator run that had to fail; the run is done and a session can't delete branches from here. Can wait. Why: nobody should ever build or merge from it.
- [ ] **Delete the branch `claude/debug-name-load-556` as well** (2027-01-01, night shift of 2026-12-31, #556). Same page, same button. It only added logging to find out why a test failed. Can wait. Why: it is never to be merged.
