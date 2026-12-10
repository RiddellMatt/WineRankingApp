# Decanti: working notes for Claude

## UI work: always use the no-ui-slop skill

Before you build, restyle, polish or review any screen, sheet, component or stylesheet, invoke the `no-ui-slop` skill (`/no-ui-slop`) and follow it. This applies even when the request doesn't mention it, and even for small visual changes.

- Read `DESIGN.md` first and stay inside it: its tokens, type scale, icon set and states.
- For iPhone screens and flows, also use the iOS design and review skills when they're available.
- Render the change before you call it done: 375×667 and 430×932, in the Red and White themes. Report what you checked and what you couldn't, such as native-only purchases, the camera or a real device.

## Checks before a pull request

- `npx tsc -b`, `npm test`, `npm run lint` (warnings shouldn't go up) and `npm run build`.
- Work on a branch, and open the pull request as a draft.
