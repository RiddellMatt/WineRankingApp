#!/usr/bin/env bash
# Screenshots of the screenshot-mode build in the iOS simulator, for the
# "iOS simulator screenshots" workflow in codemagic.yaml. Each screen is opened
# with a com.northline.decanti://screenshot/<screen> deep link, in light
# appearance (the White theme) and dark (the Red theme).
#
# SIM_DEVICES: which iPhones, matched by name. Defaults to the small one only;
# set "iPhone SE|Pro Max" to add the large one (a few more minutes).
set -euo pipefail

BUNDLE_ID="com.northline.decanti"
SCHEME="com.northline.decanti"
SCREENS="${SIM_SCREENS:-cellar add recap toasts}"
DEVICES="${SIM_DEVICES:-iPhone SE}"
OUT="${CM_BUILD_DIR:-$PWD}/screenshots"
mkdir -p "$OUT"

APP_PATH=$(find build/sim -type d -name 'App.app' -path '*iphonesimulator*' | head -1)
if [ -z "$APP_PATH" ]; then
  echo "No simulator build of App.app found under build/sim" >&2
  exit 1
fi

IFS='|' read -ra WANTED <<< "$DEVICES"
for want in "${WANTED[@]}"; do
  # The newest available device whose name contains the wanted text.
  UDID=$(xcrun simctl list devices available -j | python3 -c "
import json, sys
want = sys.argv[1]
devices = json.load(sys.stdin)['devices']
found = [d for runtime in sorted(devices) if 'iOS' in runtime for d in devices[runtime] if want in d['name']]
print(found[-1]['udid'] if found else '')
" "$want")
  if [ -z "$UDID" ]; then
    echo "No simulator matching '$want'; skipping" >&2
    continue
  fi
  NAME=$(xcrun simctl list devices | grep "$UDID" | sed -E 's/^ *(.*) \(.*\) \(.*$/\1/' | tr ' ' '-' | tr -cd '[:alnum:]-')
  echo "== $NAME ($UDID)"

  xcrun simctl boot "$UDID" || true
  xcrun simctl bootstatus "$UDID" -b
  xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 || true
  xcrun simctl install "$UDID" "$APP_PATH"

  for appearance in light dark; do
    xcrun simctl ui "$UDID" appearance "$appearance"
    xcrun simctl terminate "$UDID" "$BUNDLE_ID" 2>/dev/null || true
    xcrun simctl launch "$UDID" "$BUNDLE_ID"
    sleep 8
    for screen in $SCREENS; do
      xcrun simctl openurl "$UDID" "$SCHEME://screenshot/$screen"
      # Long enough for sheets and the toasts to finish arriving.
      sleep 3
      xcrun simctl io "$UDID" screenshot "$OUT/$NAME-$appearance-$screen.png"
    done
  done

  xcrun simctl shutdown "$UDID" || true
done

ls -1 "$OUT"
