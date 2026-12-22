#!/usr/bin/env bash
# Builds Decanti for the iOS Simulator for the agent-testers trial
# (docs/team/agent-testers/README.md). The testers repo runs it on a GitHub
# Mac runner from the root of this repo, as its `ios_build` command; the app
# lands at build/sim/Build/Products/Debug-iphonesimulator/App.app.
#
# It mirrors the `ios-sim-screens` steps in codemagic.yaml. No Supabase keys
# are set, so the app runs on the phone alone and touches no real account.
#
#   DECANTI_TESTERS_MODE=seeded  (default) screenshot mode: a sample cellar
#   DECANTI_TESTERS_MODE=guest   a true first launch: welcome screen, no wines
set -euo pipefail

MODE="${DECANTI_TESTERS_MODE:-seeded}"
case "$MODE" in
  seeded) export VITE_SCREENSHOT_MODE=1 ;;
  guest) unset VITE_SCREENSHOT_MODE ;;
  *) echo "DECANTI_TESTERS_MODE must be 'seeded' or 'guest', not '$MODE'" >&2; exit 2 ;;
esac
# A key in the runner's environment would point the build at real accounts.
unset VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY

if ! command -v xcodebuild >/dev/null; then
  echo "xcodebuild not found: this script needs a Mac with Xcode." >&2
  exit 1
fi

npm ci
npx tsc -b
npx vite build --mode mobile
node scripts/patch-admob-ios-banner-z.mjs
node scripts/configure-admob-ios-app-id.mjs
npx cap sync ios
node scripts/configure-deeplinks.mjs

xcodebuild \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Debug \
  -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build/sim \
  CODE_SIGNING_ALLOWED=NO \
  build | tail -40

APP=build/sim/Build/Products/Debug-iphonesimulator/App.app
if [ ! -d "$APP" ]; then
  echo "Build finished but $APP is missing." >&2
  exit 1
fi
echo "Built $APP ($MODE)"
