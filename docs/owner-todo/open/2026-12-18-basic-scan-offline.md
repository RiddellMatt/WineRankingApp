### Basic scan offline

- [ ] **Check the basic (non-AI) scan works offline on your phone** (2026-12-18, issue #324, bundled OCR engine PR)
  1. On a TestFlight build with this change, use an account with no AI scans left, so scans use the basic scan: a free account that has used its 5 free AI scans, or a guest ("Try it first, no account needed") that has used its 2. Not the test account: it's Pro, so it always uses the AI scan. The scan button says "Scan the label" without "(AI)" once you're there.
  2. Turn on Airplane Mode. Add a wine → scan a label: the progress bar should run and fill in fields. Then Add → Scan a menu: it should read the menu text.
  3. If you can, do the same on an Android phone (internal track build).
  Why: the engine used to download from cdn.jsdelivr.net and now ships inside the app. Claude ran it offline in Chrome, but couldn't check the iOS WebView loading its worker from `capacitor://localhost` or an older iPhone without WebAssembly SIMD.
  **So far (2026-12-30, build 131, iPhone):** the menu part runs offline (Matt), so the bundled reader loads. It read that page badly, which is #1038, not this check. Left: which fields the label scan filled in, and Android.
