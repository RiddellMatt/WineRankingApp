#!/usr/bin/env bash
# Screenshots of the screenshot-mode build in the iOS simulator, for the
# "iOS simulator screenshots" workflow in codemagic.yaml. Each screen is opened
# with a com.northline.decanti://screenshot/<screen> deep link, in light
# appearance (the White theme) and dark (the Red theme).
#
# SIM_DEVICES: which iPhones, matched by name. Defaults to the small one only;
# set "iPhone SE|Pro Max" to add the large one (a few more minutes). When no
# simulator matches (Codemagic's latest Xcode image ships without an SE), one
# is created from a matching device type on the newest iOS runtime; failing
# that, "iPhone SE" falls back to the smallest iPhone there is (for example
# iPhone 16e). The log says which device was used.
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

echo "== Available iPhone device types and iOS runtimes"
xcrun simctl list devicetypes | grep -i 'iphone' || true
xcrun simctl list runtimes | grep -i 'ios' || true

# Prints the UDID of a simulator for the wanted name, creating one if needed;
# notes go to stderr. Empty output: nothing usable.
pick_device() {
  python3 - "$1" <<'PY'
import json, re, subprocess, sys

want = sys.argv[1]
def simctl(*args):
    return json.loads(subprocess.run(["xcrun", "simctl", "list", *args, "-j"],
                                     check=True, capture_output=True, text=True).stdout)
def note(msg):
    print(msg, file=sys.stderr)

devices = simctl("devices", "available")["devices"]
def version(runtime_id):
    return [int(n) for n in re.findall(r"\d+", runtime_id.split("iOS")[-1])]
ios = sorted((r for r in devices if "iOS" in r), key=version)
found = [d for r in ios for d in devices[r] if want in d["name"]]
if found:
    print(found[-1]["udid"])
    sys.exit()

runtimes = [r for r in simctl("runtimes")["runtimes"]
            if r.get("platform", "iOS") == "iOS" and "iOS" in r.get("name", "")
            and r.get("isAvailable", True)]
runtimes.sort(key=lambda r: [int(n) for n in re.findall(r"\d+", r.get("version", "0"))])
types = [t for t in simctl("devicetypes")["devicetypes"] if t["name"].startswith("iPhone")]
if not runtimes:
    note("No available iOS runtime")
    sys.exit()
runtime = runtimes[-1]
supported = {t["identifier"] for t in runtime.get("supportedDeviceTypes", [])}
usable = [t for t in types if not supported or t["identifier"] in supported]

def create(t):
    note(f"No simulator matching '{want}'; creating {t['name']} on {runtime['name']}")
    out = subprocess.run(["xcrun", "simctl", "create", t["name"], t["identifier"], runtime["identifier"]],
                         capture_output=True, text=True)
    if out.returncode == 0 and out.stdout.strip():
        print(out.stdout.strip())
        sys.exit()
    note(f"simctl create failed: {out.stderr.strip()}")

matching = [t for t in usable if want in t["name"]]
if matching:
    create(matching[-1])  # the newest generation, listed last

if "SE" in want:
    # The smallest iPhone instead: the "e" models and minis share the SE's
    # narrow width more closely than anything else.
    small = [r"iPhone \d+e$", r"mini", r"^iPhone \d+$"]
    for pattern in small:
        cands = [d for r in ios for d in devices[r] if re.search(pattern, d["name"])]
        if cands:
            note(f"No usable '{want}'; falling back to {cands[-1]['name']}")
            print(cands[-1]["udid"])
            sys.exit()
        cands = [t for t in usable if re.search(pattern, t["name"])]
        if cands:
            create(cands[-1])
note(f"No simulator or device type for '{want}'")
PY
}

RAN=0
IFS='|' read -ra WANTED <<< "$DEVICES"
for want in "${WANTED[@]}"; do
  UDID=$(pick_device "$want")
  if [ -z "$UDID" ]; then
    echo "No simulator for '$want'; skipping" >&2
    continue
  fi
  NAME=$(xcrun simctl list devices | grep "$UDID" | sed -E 's/^ *(.*) \(.*\) \(.*$/\1/' | tr ' ' '-' | tr -cd '[:alnum:]-')
  echo "== $NAME ($UDID), for '$want'"
  RAN=$((RAN + 1))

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

# Fail rather than pass on a run that checked nothing.
if [ "$RAN" -eq 0 ]; then
  echo "No simulator ran for SIM_DEVICES='$DEVICES'; nothing was checked." >&2
  exit 1
fi
if ! ls "$OUT"/*.png > /dev/null 2>&1; then
  echo "The screens '$SCREENS' produced no screenshots." >&2
  exit 1
fi

case " $SCREENS " in
  *" ocr"*)
    echo "== OCR check"
    cat "$OCR_LOG"
    if grep -q 'DECANTI_OCR_CHECK FAIL' "$OCR_LOG"; then
      exit 1
    elif [ ! -s "$OCR_LOG" ]; then
      if ! ls "$OUT"/*-ocr*.png > /dev/null 2>&1; then
        echo "No DECANTI_OCR_CHECK line and no OCR screenshots; nothing was checked." >&2
        exit 1
      fi
      # The simulator doesn't always forward the app's console; the screen
      # itself shows PASS or FAIL.
      echo "No DECANTI_OCR_CHECK line in the app's console; read the OCR screenshots." >&2
    fi
    ;;
esac
