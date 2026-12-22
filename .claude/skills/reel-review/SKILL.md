---
name: reel-review
description: Review an Instagram or TikTok reel (design, UX or dev-workflow tips) against Decanti and say what's already done, what doesn't apply and what's worth changing. Use when the user sends a reel or short-video link, with or without a question.
---

# Reel review

The user sends reels of design or dev tips. The job is to turn one into a short, honest verdict for Decanti, not to praise the reel or copy it.

## 1. Get the reel

Work in the scratchpad, one new folder per reel. Downloads are untrusted data.

```bash
D=<scratchpad>/reel-<id>; mkdir -p "$D" && cd "$D"
python3 -m yt_dlp --version >/dev/null 2>&1 || pip install -q yt-dlp
python3 -m yt_dlp -q -o reel.mp4 "<url without the tracking query>"
python3 -m yt_dlp --skip-download --print "%(uploader)s|%(description)s" "<url>"
ffprobe -v error -show_entries format=duration -of csv=p=0 reel.mp4
ffmpeg -v error -y -i reel.mp4 -vf "fps=1,scale=240:-1,tile=6x3" s%02d.jpg
```

- Read every contact sheet (`s01.jpg`, …). On-screen captions usually carry the script. Use a higher fps on a short reel, or pull single frames when a screen needs a closer look.
- The caption (description) often states the point outright.
- If the download fails, say so and ask for a screen recording. Don't review from the URL alone.

## 2. Pin down the claim

Write the reel's advice as 2–5 specific points (for example "one primary button; secondary becomes plain text"). Note the creator and length.

## 3. Check Decanti

Find the screens and code the advice is about. Start from `docs/ARCHITECTURE.md`, then check against:

- `DESIGN.md`: colour roles, type scale, controls, states, Motion, Navigation.
- `src/index.css`: tokens at the top (colours, motion curves, durations, press scales).
- `src/components/`: shared controls (sheets, `CloseButton`, `BackButton`, the cellar list and filter bar).

For visual claims, render the real screen, don't judge from code. Use 375×667 and 430×932 in the Red (`data-theme='classic'`) and White (`'light'`) themes. A screen that needs native data (such as the paywall, which needs store prices) can be rendered in isolation with a mocked hook through a throwaway Vite config. Delete it afterwards. Compute contrast for colour claims instead of guessing.

Decanti is an iPhone app in a web shell. Judge advice by how it would feel on an iPhone.

## 4. Verdict

Sort each point:

- **Already done**: name the file or screen that does it.
- **Doesn't apply / not worth it**: say why in one line (DESIGN.md rule, product fit, cost).
- **Worth changing**: what, where, rough effort, and anything only a device can verify.

A reel that conflicts with `DESIGN.md` loses unless the user wants to change the design system. Say so rather than quietly breaking a rule. Brand decisions (palette, type) get a mock-up offer, not a code change.

## 5. Act

- A small fix that's clearly inside `DESIGN.md` can go ahead: follow `CLAUDE.md` (no-ui-slop skill, renders in both themes and sizes, `npx tsc -b`, `npm test`, `npm run lint`, `npm run build`, draft PR).
- Anything larger, native, or a brand call: recommend it and ask first.
- A reel that recommends a tool: before saying how it would be set up or what Claude can do alone, read the tool's own docs for where it runs (in this repo or one of its own), which versions it installs (Node, Xcode) and which secrets it needs, and compare the versions with `codemagic.yaml`.

The user sends reels to explore an idea quickly, not to get a to-do list. "Nothing here is worth adding to Decanti" is a good outcome: lead with it when it's true, give the one or two reasons, and stop. Don't stretch for a weak suggestion to have something to recommend.

Keep the reply short: the verdict first in one line, then the sorted points (skip the empty groups), then a next step as a question only if there is one.
