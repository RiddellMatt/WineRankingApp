# Sign-in artwork

The providers' own files. Never redraw, recolour or replace them with a look-alike.

- `google-g.png`: Google's gradient "G" at 80×80 (4x of 20×20), cut from `iOS/PNG @4x/Light/Theme=Light, Show text=No, Shape=Square, Platform=iOS@4x.png` in the [branding bundle](https://developers.google.com/static/identity/images/signin-assets.zip) (files dated 2026-04-15). Pixels unchanged, on the white the button has too. The bundle's SVGs aren't used: they draw the gradient with `foreignObject`, which an iPhone may not render inside an image.
- `apple/`: Apple's left-aligned logo in black and in white (medium, SVG), byte for byte from its [Sign in with Apple download](https://developer.apple.com/design/resources/). **Git-ignored, and never to be committed**: this repo is public and Apple's licence bars passing the files on. Get them with `node scripts/fetch-apple-sign-in-logo.mjs`; `scripts/apple-sign-in-logo.json` lists the files and their hashes. The file is as tall as the button and has its own empty space around the logo, so don't crop or pad it.
