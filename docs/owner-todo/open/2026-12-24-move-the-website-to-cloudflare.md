### Move the website to Cloudflare, then make the repo private

- [ ] **Point decantiwine.com at the Cloudflare copy, then make the repo private** (2026-12-24, from [claude-roles #3](https://github.com/RiddellMatt/claude-roles/issues/3)). About 10 minutes at a computer, after Claude says the Cloudflare copy works.
  1. In Cloudflare, open Workers & Pages → `decanti-site` → Custom domains. Add `decantiwine.com`, then `www.decantiwine.com`, and accept the DNS change it offers. Leave every other DNS record alone.
  2. Tell Claude in chat. Claude checks the site, the sign-in pages and email records.
  3. Go through switching the repo to private with Claude. Codemagic and Claude's GitHub app need to keep their access.
  Why: this repo is public, and the website can't stay on GitHub's free hosting once it's private.
