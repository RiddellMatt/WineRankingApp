#!/usr/bin/env bash
# Screenshots of the screenshot-mode build in the iOS simulator, for the
# "iOS simulator screenshots" workflow in codemagic.yaml. Each screen is opened
# with a com.northline.decanti://screenshot/<screen> deep link, in light
# appearance (the White theme) and dark (the Red theme).
#
# SIM_DEVICES: which iPhones, matched by name. Defaults to the small one only;
# set "iPhone SE|Pro Max" to add the large one (a few more minutes).
# SIM_SCREENS: which screens. "ocr ocr-plain" runs only the on-device OCR
# check (src/lib/ocrCheck.ts); its DECANTI_OCR_CHECK lines go to
# screenshots/ocr-check.log, and the run fails if any line says FAIL.
# SIM_APPEARANCES: "light dark" by default; "light" halves an OCR-only run.
set -euo pipefail

BUNDLE_ID="com.northline.decanti"
SCHEME="com.northline.decanti"
SCREENS="${SIM_SCREENS:-cellar add recap toasts}"
DEVICES="${SIM_DEVICES:-iPhone SE}"
APPEARANCES="${SIM_APPEARANCES:-light dark}"
OCR_WAIT="${OCR_WAIT:-90}"
OUT="${CM_BUILD_DIR:-$PWD}/screenshots"
OCR_LOG="$OUT/ocr-check.log"
mkdir -p "$OUT"
: > "$OCR_LOG"

# The app's console output: Capacitor prints JS console lines to stdout in
# Debug builds; NSUnbufferedIO stops them sitting in a buffer.
export SIMCTL_CHILD_NSUnbufferedIO=YES
APP_STDOUT="$OUT/app-stdout.txt"
APP_STDERR="$OUT/app-stderr.txt"

ocr_lines() { cat "$APP_STDOUT" "$APP_STDERR" 2>/dev/null | grep -c 'DECANTI_OCR_CHECK' || true; }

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

  for appearance in $APPEARANCES; do
    xcrun simctl ui "$UDID" appearance "$appearance"
    xcrun simctl terminate "$UDID" "$BUNDLE_ID" 2>/dev/null || true
    : > "$APP_STDOUT"
    : > "$APP_STDERR"
    xcrun simctl launch --stdout="$APP_STDOUT" --stderr="$APP_STDERR" "$UDID" "$BUNDLE_ID"
    sleep 8
    for screen in $SCREENS; do
      before=$(ocr_lines)
      xcrun simctl openurl "$UDID" "$SCHEME://screenshot/$screen"
      case "$screen" in
        ocr*)
          # Wait for the check's console line, then let the screen settle.
          for _ in $(seq "$OCR_WAIT"); do
            [ "$(ocr_lines)" -gt "$before" ] && break
            sleep 1
          done
          sleep 1
          ;;
        # Long enough for sheets and the toasts to finish arriving.
        *) sleep 3 ;;
      esac
      xcrun simctl io "$UDID" screenshot "$OUT/$NAME-$appearance-$screen.png"
    done
    cat "$APP_STDOUT" "$APP_STDERR" | grep -o 'DECANTI_OCR_CHECK.*' | sed "s/^/$NAME $appearance: /" >> "$OCR_LOG" || true
  done

  xcrun simctl shutdown "$UDID" || true
done

rm -f "$APP_STDOUT" "$APP_STDERR"
ls -1 "$OUT"

case " $SCREENS " in
  *" ocr"*)
    echo "== OCR check"
    cat "$OCR_LOG"
    if [ ! -s "$OCR_LOG" ]; then
      echo "No DECANTI_OCR_CHECK line in the app's console; read the screenshots." >&2
    elif grep -q 'DECANTI_OCR_CHECK FAIL' "$OCR_LOG"; then
      exit 1
    fi
    ;;
esac
