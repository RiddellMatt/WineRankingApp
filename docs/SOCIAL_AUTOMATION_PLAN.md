# Social video automation: plan

Written 2026-12-14. Goal: a loop that makes short videos for Decanti, posts them to Instagram and TikTok, measures what brings installs, and makes the next batch from what worked, with as little of your time as possible.

## Tooling decision

A hybrid: build the parts where we have an edge, and pay for the one part we can't build cheaply.

| Job | Tool | Cost | Why |
|---|---|---|---|
| Make the videos | Our own pipeline in `marketing/`: Playwright records the real app, **HyperFrames** assembles vertical videos from HTML templates, free stock clips and captions. **You film nothing** | Free (Apache 2.0, any company size) | Real app footage is honest and is the demo. HTML templates can use the app's own tokens and fonts from `src/index.css`, so videos match the app. Built for coding agents. Needs Node 22+ and FFmpeg |
| Stock footage | Pexels and Pixabay videos, chosen by Claude: hands-only, nobody drinking, no identifiable faces | Free (both licences allow commercial use without credit) | Replaces filming. Each clip's source link is logged so it can be traced |
| AI presenter (test format) | **HeyGen API**, pay as you go, a stock avatar (never a likeness of a real person) | Roughly $1–4 per minute of video; 3–4 clips of about 30 seconds a week is under $10 a month (confirm on HeyGen's API pricing page) | A face holds attention better than screens alone, and you film nothing. Kept only if it wins on installs (see Content formats) |
| Post to TikTok | **Postiz Cloud**, Standard plan | About $29 a month (confirm at postiz.com/pricing) | TikTok keeps API posts private until an app passes its audit. Postiz has passed it, and has a public API |
| Post to Instagram | Postiz, the same API | Included | One posting path, one daily cap, one kill switch |
| Instagram stats | Meta's Graph API with a system user token | Free | The most detailed numbers (reach, watch time, shares, saves) for every Reel |
| TikTok stats | Postiz analytics | Included | Avoids a second TikTok developer app. If its numbers are too thin, add TikTok's Display API later |
| Installs | App Store Connect **campaign links** (`ct=` per format or week), plus an optional "How did you hear about us?" question | Free | Organic posts pass no click attribution, so tag the bio link and ask |
| After install | PostHog (already set up) and RevenueCat | Free tier | Wine #3, trial and paid by channel |
| The weekly loop | A scheduled Claude Code session, every Monday | Your Claude plan | It has the repo, Playwright, and the credentials on this environment |
| Memory between weeks | A private `marketing` schema in Supabase (posts, variants, metrics, decisions) | Free tier | Each weekly session starts fresh; this is what it learns from. Never readable by the app |

**Not chosen:** Ayrshare (from $149 a month, built for agencies with many clients); passing TikTok's audit ourselves (weeks of review for a $29 saving; revisit if Postiz falls short); Remotion (source-available and paid above 3 people; HyperFrames does the same job under Apache 2.0); voice clones or a digital twin of you or anyone real.

**Total:** about $29 a month for Postiz plus under $10 a month of HeyGen usage, plus your time: half a day of account setup once, then about 10 minutes a week. No filming.

**Trade-off of no filming:** stock clips and app screens look more like an ad than your own footage would, so expect fewer views per post. The weekly numbers will show how much. Filming stays an option you can choose later, never a requirement.

## Content rules (alcohol)

TikTok and Instagram treat alcohol as restricted, not banned. Organic posts on our own account are allowed; paid creator posts are not practical on TikTok. Every draft is held to the stricter ad standard, so a good post can later become an ad. The pipeline checks each draft against this list and refuses to queue one that fails.

1. The app is the subject: screens, bottles, labels, wine lists. Nobody drinking on camera; no drunk or "need a drink" jokes; nothing about excess.
2. No real people's faces. Stock clips are hands, phones and tables only. The one exception is the AI presenter (rule 12).
3. Nothing that appeals to minors: no school jokes, teen slang or teen trend formats.
4. No health claims.
5. No wine as a prize. Pro as a prize is fine.
6. No links to buy or deliver wine.
7. Bio on both accounts: "21+. Please enjoy responsibly."
8. Every TikTok post is marked as promoting our own business (its disclosure setting).
9. Instagram account minimum age: 21.
10. No paid creators on TikTok. On Instagram, only later, with the Paid partnership label and 21+ on the post.
11. No made-up users, reviews or testimonials. Numbers in captions must be real. (The FTC's fake reviews rule, in effect since 2024-10-21, covers AI-generated testimonials from people who don't exist.)
12. **AI presenter:** labelled as AI on every post (TikTok's AI-generated label, Instagram's AI info); clearly 30 or older; never drinks or holds a glass to drink; speaks as a host explaining or demoing the app ("here's how to pick from a wine list"), never as a customer ("I've used it for a year"); never says it's a real person; script and on-screen numbers follow rule 11.

Sources: TikTok community guidelines (in effect 2026-09-24), TikTok branded content policy (in effect 2026-10-30), TikTok and Meta alcohol ad policies, Meta restricted goods standard, TikTok's AI-generated content rules, the FTC rule on consumer reviews and testimonials.

## Content formats to start with

1. **Wine list scan:** a sample wine list that Claude designs (a made-up restaurant, never a real one's list or name) → the app scanning it → "which one would I like?" The core demo, made entirely from screen recordings.
2. **Ranking slideshow:** "I ranked every wine I drank this year": the rank reveal and top-10 screens from the seeded test account.
3. **Taste answer:** a hook text ("Why do I like this $14 wine more than the $60 one?") → the app's taste and value screens.

4. **AI presenter (test):** a labelled AI host, clearly over 30, explains one feature in 20–30 seconds over app screens ("Out to dinner and the wine list is 80 bottles long? Here's the trick."). Runs alongside the others for 4–6 weeks; if it loses on installs per 1,000 views, the loop drops it on its own.

Each week the loop keeps the best format, tries new hooks on it, and gives about one slot in four to something new.

## Phases

### Phase 0: accounts (you, about half a day)

Steps are in `docs/OWNER_TODO.md` under "Social video automation". In short:
1. Instagram professional account, linked to a Facebook Page and a Meta Business portfolio; system user token; minimum age 21.
2. TikTok business account.
3. Postiz Cloud trial; connect both accounts; create an API key.
4. Give Claude the two keys through the secure credential form (never in chat).

### Phase 1: build the pipeline (Claude, about 3 sessions, one PR)

- `marketing/rules.md` and an automatic check against the content rules
- `marketing/record/`: Playwright scripts that record app screens on the test account (Red theme, phone size), including scans of the sample wine lists
- `marketing/stock/`: finds and downloads stock clips that pass the content rules, with a log of each clip's source and licence
- `marketing/render/`: HyperFrames templates (one per format) using the app's CSS tokens and fonts, captions, safe areas for each platform
- `marketing/presenter/`: HeyGen API client that turns a script into a presenter clip, with the AI label and rule 12 checks
- `marketing/hooks.json`: hook bank, tagged by format and result
- `marketing/post/`: Postiz client with a daily cap (2 per platform), a kill switch (`MARKETING_PAUSED`) and drafts-only mode
- `marketing/measure/`: Instagram Graph and Postiz stats readers; writes to the Supabase `marketing` schema
- Migration for the `marketing` schema (applied with your approval)

You: review and merge the PR, and approve the migration.

### Phase 2: dry run (2 weeks, before launch)

- Claude renders a first batch of 6 videos; you review and give notes.
- Post 3–4 a week with approval on every batch. Followers build before launch; installs can't be measured yet.
- Check that TikTok posts are public and get For You views. If alcohol topics are being held back, shift the weight to Instagram.

### Phase 3: launch day

- App Store links go into `src/brand.ts` (already on your list).
- Claude makes campaign links (`ct=ig-bio`, `ct=tt-bio`, and per-format variants) for the bio links.
- "How did you hear about us?" ships with the launch build if you want it.

### Phase 4: the weekly loop

Every Monday a scheduled session:
1. Pulls last week's numbers: views, watch time, shares and saves per post; installs by campaign link; sign-ups, wine #3 and trials from PostHog.
2. Scores formats and hooks, writes a short report and saves decisions to Supabase.
3. Renders next week's batch (3–4 posts per platform) and checks it against the rules.
4. **Weeks 1–6:** creates the posts as drafts and sends you a preview. You approve in Postiz. **After week 6, if you agree:** it schedules them at least 24 hours ahead, and you can delete any you don't like.

## Success measures and checkpoints

- Leading: watch time and shares per post; follower growth.
- What counts: installs per 1,000 views by campaign link; the share of those installs that reach wine #3; trials.
- **Week 8 checkpoint:** keep, change or stop each platform. Consider Instagram ads at 21+ only if the trial-to-paid rate is known.

## Risks

- **TikTok reach on alcohol topics** may be limited. Measured in Phase 2; Instagram is the fallback.
- **Postiz** is a third party: if it fails or changes its TikTok access, posting stops until we switch tools. The pipeline keeps the videos, so switching means changing one client.
- **Approval fatigue:** the switch to veto mode after week 6 is there for this.
- **Policy changes:** re-check both platforms' alcohol rules at the week 8 checkpoint.
