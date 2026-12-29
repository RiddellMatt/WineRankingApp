#!/usr/bin/env bash
# The web part of the app that talks to the stand-in server (#648), in
# build/stand-in/web, when a flow of this run needs it. scripts/sim-screenshots.sh
# puts it into a copy of the simulator app, so the app every other flow and screen
# uses is built without it, and nothing under ios/ or dist/ ever has it.
set -euo pipefail
. "$(dirname "$0")/sim-options.sh"

[ -n "$SERVER_FLOWS" ] || exit 0
echo "== A second web bundle, for:$SERVER_FLOWS"
# A flow with "# store: yes" also gets a stand-in for the App Store (src/screenshot/standInPhone.ts), by a made-up key.
VITE_REVENUECAT_IOS_API_KEY="${STORE_FLOWS:+appl_decanti-stand-in}" VITE_SCREENSHOT_MODE=1 VITE_SCREENSHOT_START=welcome VITE_TEST_SERVER="$SERVER_URL" \
  npx vite build --mode mobile --outDir "$SERVER_WEB" --emptyOutDir
grep -rqF "$SERVER_URL" "$SERVER_WEB/assets" || stop "The second web bundle doesn't have the stand-in server's address, so it would test nothing."
