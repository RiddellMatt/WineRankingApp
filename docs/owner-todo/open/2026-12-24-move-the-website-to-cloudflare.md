### Move the website to Cloudflare, then make the repo private

- [ ] **Move decantiwine.com's DNS to Cloudflare** (2026-12-24, from [claude-roles #3](https://github.com/RiddellMatt/claude-roles/issues/3), open since 2026-12-18). About 15 minutes at a computer.
  1. In Cloudflare, add `decantiwine.com` as a site. It copies the domain's existing DNS records.
  2. Before switching, compare Cloudflare's list with GoDaddy's DNS page. Every record must be there, above all the email ones (MX and TXT): info@decantiwine.com runs on them. If one is missing, add it, or send Claude a screenshot of both lists.
  3. At GoDaddy, change the domain's nameservers to the two Cloudflare gives you. The domain stays registered at GoDaddy. If you set up [Google Search Console](#launch-plan-547-2026-12-23) after this, add its TXT record in Cloudflare instead.
  4. Send a test email to info@decantiwine.com and check that it arrives.
  5. In Cloudflare, make an API token with **Cloudflare Pages: Edit**, and save it in this repo under Settings → Secrets and variables → Actions as `CLOUDFLARE_API_TOKEN`. Never paste it in chat.
  6. Tell Claude in chat. Claude moves the website's deploy and checks that the site loads, then goes through switching the repo to private with you.
  Why: this repo is public, and the website can't stay on GitHub's free hosting once it's private.
