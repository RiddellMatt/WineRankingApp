# Decanti: working notes for Claude

## Finding your way

`docs/ARCHITECTURE.md` maps the folders, the app shell, Supabase tables, auth, Pro and purchases, AI scans, edge functions and native vs web. Read it before exploring, and update the line you make stale when you move something.

## UI work: always use the no-ui-slop skill

Before you build, restyle, polish or review any screen, sheet, component or stylesheet, invoke the `no-ui-slop` skill (`/no-ui-slop`) and follow it. This applies even when the request doesn't mention it, and even for small visual changes.

- Read `DESIGN.md` first and stay inside it: its tokens, type scale, icon set and states.
- For iPhone screens and flows, also use the iOS design and review skills when they're available.
- Render the change before you call it done: 375×667 and 430×932, in the Red and White themes. Report what you checked and what you couldn't, such as native-only purchases, the camera or a real device.

## Reviewing design and dev reels

When reviewing a reel or video, use the `reel-review` skill (`.claude/skills/reel-review/`). Check it against:

- `DESIGN.md`: colour roles, type scale, controls, states and the Motion section.
- `src/index.css`: the design tokens at the top, including the motion curves, durations and press scales.
- `src/components/`: shared controls such as sheets, `CloseButton`, `BackButton` and the cellar list and filter bar.

Decanti is an iPhone-first app built with React and Capacitor (web code in a native shell), so judge suggestions by how they'd feel on an iPhone.

## Checks before a pull request

- `npx tsc -b`, `npm test`, `npm run lint` (warnings shouldn't go up) and `npm run build`.
- Work on a branch, and open the pull request as a draft.
