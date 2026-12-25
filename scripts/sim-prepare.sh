#!/usr/bin/env bash
# First step of the iOS simulator workflows: checks the options, then installs
# what they need, so a typo, a failed download or a missing iPhone costs
# seconds, not a build. With no SIM_FLOWS and no SIM_RUNTIME it installs nothing.
set -euo pipefail
. "$(dirname "$0")/sim-options.sh"

# The version and the checksum change together. The checksum is the publisher's
# own, from https://github.com/mobile-dev-inc/homebrew-tap (Formula/maestro.rb).
MAESTRO_VERSION=2.14.0
MAESTRO_SHA256=8ec4d45b57d8fe1cabac5063fba93fe8badd1b0768a01918be2c192b28b96500
MAESTRO_URL="https://github.com/mobile-dev-inc/maestro/releases/download/cli-$MAESTRO_VERSION/maestro.zip"

if [ -n "$FLOWS" ]; then
  echo "== Maestro $MAESTRO_VERSION, for: $FLOWS"
  java -version 2>&1 || stop "Maestro needs Java 17 or later, and this machine has none."
  mkdir -p "$MAESTRO_DIR"
  zip="$MAESTRO_DIR/maestro.zip"
  curl --fail --location --silent --show-error --retry 2 --max-time 300 -o "$zip" "$MAESTRO_URL" \
    || stop "Maestro couldn't be downloaded from $MAESTRO_URL."
  got=$( (shasum -a 256 "$zip" 2>/dev/null || sha256sum "$zip") | cut -d' ' -f1)
  if [ "$got" != "$MAESTRO_SHA256" ]; then
    rm -f "$zip"
    stop "Maestro's download has the wrong checksum, so it wasn't used: got ${got:-none}, expected $MAESTRO_SHA256."
  fi
  unzip -q -o "$zip" -d "$MAESTRO_DIR" || stop "Maestro's download couldn't be unzipped."
  rm -f "$zip"
  [ -x "$MAESTRO_DIR/maestro/bin/maestro" ] || stop "Maestro's download has no maestro/bin/maestro."
  # Start it once: an older Java, or a broken download, shows here.
  MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true MAESTRO_DISABLE_UPDATE_CHECK=true \
    "$MAESTRO_DIR/maestro/bin/maestro" --version || stop "Maestro doesn't start (above). It needs Java 17 or later."
fi

if [ -n "$RUNTIME" ]; then
  if has_runtime; then
    echo "== iOS $RUNTIME is already installed"
  else
    echo "== Installing the iOS $RUNTIME simulator (several GB)"
    xcodebuild -version || true  # For the log.
    xcodebuild -downloadPlatform iOS -buildVersion "$RUNTIME" \
      || echo "xcodebuild couldn't download iOS $RUNTIME (above)." >&2
    # simctl can take a moment to list it.
    for _ in 1 2 3 4 5 6; do
      has_runtime && break
      sleep 10
    done
    has_runtime || stop "iOS $RUNTIME couldn't be installed, so nothing was checked. No other iOS version is used in its place."
  fi
fi

# Now, before the app is built: the iPhone itself, when no other will do.
if exact_device; then
  IFS='|' read -ra WANTED <<< "$DEVICES"
  for want in "${WANTED[@]}"; do
    [ -n "$(pick_device "$want")" ] || no_exact_device "$want"
  done
fi
