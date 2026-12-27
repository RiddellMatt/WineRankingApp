### decantiwine.com's DNS on Cloudflare, and the deploy token

- [x] **Move the DNS to Cloudflare** (2026-12-24, from [claude-roles #3](https://github.com/RiddellMatt/claude-roles/issues/3)). Done 2026-12-26: all 24 records were copied, and the public registry lists Cloudflare's nameservers. A test email to info@decantiwine.com arrived. The domain stays registered at GoDaddy.
- [x] **Save the `CLOUDFLARE_API_TOKEN` secret in this repo** (2026-12-24). Matt said in chat on 2026-12-26 that it's in. It works: the first deploy with it succeeded the same day (#736).
