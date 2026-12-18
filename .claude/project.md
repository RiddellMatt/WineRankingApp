# Project facts

Read by the claude-roles plugins (template: RiddellMatt/claude-roles `templates/project.md`).

## App
- Name: Decanti
- One-line pitch: Rank, remember and share every wine you've tried, with AI label, menu and shelf scanning.
- Platforms: iOS first, Android second. The website is a landing page only.
- Store links: not public yet; send people to the landing page, which routes to the right store.
- Download link for bios and posts (tracked): https://decantiwine.com/?utm_source=<platform>&utm_medium=social&utm_campaign=<brief id>
- Free vs Pro: README.md "Monetization". Don't promise Pro features as free.

## Audience
- Who it's for: people who drink wine regularly and forget what they liked; restaurant and wine-shop shoppers; friends who share bottles. Not experts first.
- Niche keywords (for content research): wine, wine tasting, cheap vs expensive wine, blind tasting, wine for beginners, sommelier tips, ordering wine at a restaurant, wine list, wine shop haul, natural wine, wine pairing.
- Competitors or adjacent apps: Vivino, CellarTracker, Delectable.

## Brand
- Voice (3 words): warm, knowing, plain.
- Design system file (colours, type): DESIGN.md; tokens at the top of src/index.css.
- Social render theme: .claude/social/theme.json (Red theme).
- Logo and asset paths: public/brand/ (wordmark-red.png, logo-red.png, decanti-glass.png).
- Never say / never show: developer words (Supabase, Gemini, edge function); "AI sommelier" or claims of expert accuracy; drinking games, heavy drinking or anyone who looks under 25; health claims; features the app doesn't have (bottle counts, drink windows).

## Accounts and tools
- Social accounts: not set up yet.
- Posting route: not chosen yet (platform APIs or a scheduling service).
- Analytics: PostHog (docs/ANALYTICS.md). Installs attributed by the UTM tags on the download link.
- Content research connector: not chosen yet (trial two of Klint, Virlo, Viral Outliers).

## Approval
- Posts need approval before publishing: yes, until the first two weeks of results are in.
- Who approves: the owner.
