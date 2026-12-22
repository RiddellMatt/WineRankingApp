#!/usr/bin/env bash
# Builds Decanti for the iOS Simulator for the agent-testers trial
# (docs/team/agent-testers/README.md). The testers repo runs it on a GitHub
# Mac runner from the root of this repo, as its `ios_build` command; the app
# lands at build/sim/Build/Products/Debug-iphonesimulator/App.app.
#
# It mirrors the `ios-sim-screens` steps in codemagic.yaml. No Supabase or
# PostHog keys reach the build, so the app runs on the phone alone, touches no
# real account and sends no analytics.
#
#   DECANTI_TESTERS_MODE=seeded  (default) screenshot mode: a sample cellar
#   DECANTI_TESTERS_MODE=guest   nothing saved yet: an empty cellar with an
#                                example wine (no welcome screen: that needs
#                                Supabase)
set -euo pipefail

MODE="${DECANTI_TESTERS_MODE:-seeded}"
case "$MODE" in
  seeded | guest) ;;
  *) echo "DECANTI_TESTERS_MODE must be 'seeded' or 'guest', not '$MODE'" >&2; exit 2 ;;
esac

# A key from the environment or a .env file would point the build at real
# accounts or analytics. Vite reads the files itself, so `unset` can't stop them.
for name in $(compgen -v VITE_ || true); do unset "$name"; done
for file in .env .env.local .env.mobile .env.mobile.local; do
  if [ -e "$file" ]; then
    echo "$file found: Vite would build its keys into the app. Use a clean checkout, or move the file aside." >&2
    exit 1
  fi
done
if [ "$MODE" = seeded ]; then export VITE_SCREENSHOT_MODE=1; fi

if ! command -v xcodebuild >/dev/null; then
  echo "xcodebuild not found: this script needs a Mac with Xcode." >&2
  exit 1
fi

# The Capacitor CLI needs Node 22 (`node: v22` in codemagic.yaml), but the
# testers repo's build job installs Node 20. GitHub's Mac images keep Node 22
# in the runner's tool cache, so switch to it.
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if [ "$(node_major)" -lt 22 ]; then
  for dir in "${HOMEBREW_PREFIX:-/opt/homebrew}/opt/node@22/bin" \
    $(ls -d "${RUNNER_TOOL_CACHE:-/nonexistent}"/node/22.*/*/bin 2>/dev/null | sort -V); do
    if [ -x "$dir/node" ]; then NODE22="$dir"; fi
  done
  if [ -n "${NODE22:-}" ]; then export PATH="$NODE22:$PATH"; fi
fi
if [ "$(node_major)" -lt 22 ]; then
  echo "Node 22 or later is needed, found $(node -v 2>/dev/null || echo none), and no Node 22 in the runner's tool cache or Homebrew." >&2
  exit 1
fi
echo "Node $(node -v)"

node scripts/fetch-apple-sign-in-logo.mjs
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
