### Apple account deletion: secrets and server function (#615)

- [x] **Add three secrets in Supabase** (2026-12-25, issue #615). Done 2026-12-26: Matt said in chat that all three are set. Claude can't read them, so whether Apple accepts them shows only in the iPhone check, under [Apple sign-in and account deletion](#apple-sign-in-and-account-deletion-615).
- [x] **Tell Claude the secrets are in** (2026-12-25, issue #615). Done 2026-12-26: `delete-account` version 11 is live from `main`, sign-in still required. Checked with a throwaway guest account: no session is refused, no confirmation is refused, and a confirmed delete removed it.
