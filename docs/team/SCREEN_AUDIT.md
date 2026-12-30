# Screen-by-screen design audit

Matt, in chat, 2026-12-30: one `p1` item per screen, worked by the shifts, and a clearer way to see "what's current, what's Hallmark recommending" so he can sign off. In order: Passport #1013, Cellar #1014, wine details #1015, Add #1016, scan results #1017, Social #1018. Stats was the trial (#994, #1005). Example page: https://claude.ai/artifact/6u45bsr3rrCXmB66wD7ek1 (Matt answered it "Stats: 1B, 2B, 3B").

## One item, one screen

1. **Look first.** Render the screen as it is (`docs/RENDER_HARNESS.md`) and write down what is wrong. A choice isn't right because `DESIGN.md` allows it or a review passed it.
2. **One brief:** who opens the screen, what they came to do, the faults, what must stay (every fact and action, both themes, the empty and error states). Include the open issues named on the item.
3. **Two versions, built separately** in scratch copies of the repo, neither shown the other: one with Hallmark's app-screen guidance ("App screens" in its `references/flow.md`; MIT, `github.com/Nutlope/hallmark`), one with `no-ui-slop` and `DESIGN.md`. Both run in the real app, not as drawings. A version may break a `DESIGN.md` rule if it says which and why.
4. **Check both:** 375×667 and 430×932, Red and White, 150% text, an empty and a full cellar, 4.5:1 text contrast, 44px targets, and no sentence that disagrees with the numbers beside it.
5. **Make the sign-off page** (below), publish it as a private artifact, and link it on the issue. Keep both patches with it under `source/`.
6. **Stop there.** Set `stage:needs-board` and `next:matt`. No app code merges until Matt has picked. His picks then go through `ship-feature` as one pull request for that screen, with `gate:board`.

**Starting points from Stats, to try, not rules:** open with what the person came for; use a box only for something that can be tapped; say how many wines a claim rests on. Before building Matt's picks, compare them with the screens already done, so the app keeps one look, and say so if a pick would clash.

One screen per shift: on Stats, the two builds alone used about 560,000 agent tokens.

## The sign-off page

`node scripts/render-compare.mjs <spec.json> <out folder>` builds it, and refuses a spec with anything missing. It always shows the same three, in the same order and colour: **A Today** (grey), **B Hallmark** (blue), **C Ours** (rust). Matt goes through the screen part by part, sees my suggestion and why, picks one for each part, and copies a reply such as "Passport: 1B, 2A, 3C".

- **3 to 5 parts,** each one decision he can see, such as "What you see first". Crop the same part from each version, at the same scale and theme.
- **`says`:** one plain sentence on what that version does. No praise, and no file names.
- **`pick` and `why`:** a suggestion for every part. "Today" is a fair answer.
- **`full`:** the whole screen for each theme, so he can judge the parts together.
- **`limits`:** the phone size, that the cellar is made up, and what wasn't checked.

```json
{
  "screen": "Passport",
  "purpose": "What the screen is for, in a sentence.",
  "recommendation": "The mix I'd build, in a sentence or two.",
  "limits": "The real app on a small iPhone (375 wide) with a made-up cellar. Not checked on a real phone.",
  "parts": [{
    "name": "What you see first", "pick": "hallmark", "why": "…",
    "today": { "image": "1-today.png", "says": "…" },
    "hallmark": { "image": "1-hallmark.png", "says": "…" },
    "ours": { "image": "1-ours.png", "says": "…" }
  }],
  "full": [{ "theme": "Red", "today": "red-today.png", "hallmark": "red-hallmark.png", "ours": "red-ours.png" }]
}
```
