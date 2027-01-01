### Private place for reported files (#828)

Added 2027-01-01 by the day shift of 2026-12-31, 7:10pm ET (issue #828, pull request #1067). Required before launch: the law asks that what we report to NCMEC is kept for a year where only people who need it can open it. The database change is live and checked since 2027-01-01 and nothing uses it yet. The order matters: the secret before the merge, because the merge publishes the privacy sentence.

- [ ] **1. Save the function's secret** (2026-12-31, #828). Let your password manager make a password of 40 letters and digits, and keep it there as "Decanti hold-evidence". Then Supabase > Edge Functions > Secrets > add `HOLD_EVIDENCE_SECRET` with that value. Never paste it in chat. Why: without it, or with one under 32 characters, the function refuses every call.
- [ ] **2. Read the new privacy sentence** (2026-12-31, #828), at https://decantiwine.com/privacy.html under "How long we keep it": "If we report content to NCMEC, we keep a copy of it and related account details for 1 year in a restricted store, even if the account or content is deleted." It goes live when the pull request merges (until then it is in the pull request), so say so before the merge if you want other words. Why: it is a public promise.
- [ ] **3. Merge, then deploy** (2026-12-31, #828). Reply "the evidence secret is saved, merge and deploy #1067" in a new chat. Claude brings the pull request up to date with `main`, merges it, deploys `hold-evidence` straight after in the same chat, and reports the version. Why: from the merge on, the privacy policy promises a store that only works once the function is live.
- [ ] **4. Test it with harmless files** (2026-12-31, #828), on the test account only, about 10 minutes.
  1. In Supabase > SQL Editor, run this and copy the ID it prints. You also get the usual report email.

     ```sql
     insert into public.user_reports (reporter_id, target_user_id, reason, note)
     select r.id, t.id, 'other', 'evidence test, harmless' from auth.users r, auth.users t
     where r.email = 'testdecanti+free@gmail.com' and t.email = 'testdecanti@gmail.com'
     returning id, target_user_id;
     ```

  2. Storage > `wine-photos` > the folder named with the `target_user_id` it printed (create it if it isn't there): upload any harmless picture as `evidence-test.jpg`.
  3. Edge Functions > `hold-evidence` > Test: method POST, header `x-evidence-secret` with the secret, body `{"report_id": "THE ID", "remove": ["wine-photos/THE TARGET_USER_ID/evidence-test.jpg"]}`. If that page has no place for a header, stop and tell Claude.
  4. Expect `"ok": true` and `"removed": 1`. Send Claude the answer: it holds counts only. `"ok": false` with only `missing` above zero, and `"run_again": false`, is fine here too: it means a wine on the test account names a photo that no longer exists. Look yourself that `evidence-test.jpg` is gone from `wine-photos` and that `evidence` has a folder named with the report ID.
  5. Run the same once more: the same answer again.
  6. Clean up: delete that folder in Storage > `evidence`, and the row in Table Editor > `user_reports`.

  Why: it has run against a local copy of Supabase, never against the real one.
- [ ] **5. Check two-factor sign-in on your Supabase login** (2026-12-31, #828). Supabase > your picture > Account preferences > Security: an authenticator app should be listed. If not, add one. Check too that nobody else is a member of the organization. Why: whoever can open the dashboard can open the evidence.
