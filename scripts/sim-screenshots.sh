#!/usr/bin/env bash
# Screenshots of the screenshot-mode build in the iOS simulator, for the
# "iOS simulator screenshots" workflow in codemagic.yaml, in light appearance
# (the White theme) and dark (the Red theme). No deep links: on current iOS,
# `simctl openurl` with the app's scheme stops at an "Open in Decanti?" alert.
# Instead each screen gets its own launch: the script writes the screen's name
# to Documents/screenshot-start.txt in the app's data container, and the app
# opens it at launch (src/lib/screenshotEvidence.ts). An OCR build also bakes
# in VITE_SCREENSHOT_START=ocr, so the check opens even without the file.
#
# Evidence: the app logs "DECANTI_SCREEN opened=<screen>" and, for the OCR
# check, one DECANTI_OCR_CHECK line per core, to its stdout (captured with
# simctl launch --stdout) and to Documents/screenshot-log.txt. A screen that
# never says it opened is reported in the log as a warning.
#
# SIM_DEVICES: which iPhones, matched by name. Defaults to the small one only;
# set "iPhone SE|Pro Max" to add the large one (a few more minutes). When no
# simulator matches (Codemagic's latest Xcode image ships without an SE), one
# is created from a matching device type on the newest iOS runtime; failing
# that, "iPhone SE" falls back to the smallest iPhone there is (for example
# iPhone 16e). The log says which device was used.
# SIM_SCREENS: which screens. "ocr" runs only the on-device OCR check
# (src/lib/ocrCheck.ts): the SIMD core, then the plain one, on one screen
# ("ocr-plain" runs the plain core alone). Its lines go to
# screenshots/ocr-check.log, and the run fails unless every OCR screen logged
# a PASS for each of its cores. Screenshots alone don't count.
# "launch" records two cold launches per appearance, from the home screen to
# the cellar: "-launch" right after a fresh install (so the theme is
# Automatic), then "-launch-again" of the same install, which shows whether a
# fault is only in the first launch. Each saves a video (read it with
# scripts/launch_frames.py), a still taken just after the launch ("-early.png"),
# a last screenshot, and what iOS logged about drawing the launch screen
# ("-system.log").
# SIM_STILLS: off by default. With "launch", also takes stills this many seconds
# after each launch ("3 6 9 12"), as "-t3s.png" and so on, and writes
# "-timeline.log": when each still really started and ended, and when each line
# of the app's console arrived. The video's own clock can't be trusted on a
# still screen. A still takes a second or two, so a late one runs at once.
# Each launch lasts at least until its last still. A timeline with none of the
# app's lines is listed under Warnings.
# SIM_APPEARANCES: "light dark" by default; "light" halves an OCR-only run.
set -euo pipefail

BUNDLE_ID="com.northline.decanti"
SCHEME="com.northline.decanti"
SCREENS="${SIM_SCREENS:-cellar add recap toasts}"
DEVICES="${SIM_DEVICES:-iPhone SE}"
APPEARANCES="${SIM_APPEARANCES:-light dark}"
STILLS="${SIM_STILLS:-}"
OCR_WAIT="${OCR_WAIT:-120}"
OPEN_WAIT="${OPEN_WAIT:-45}"
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
OUT="${CM_BUILD_DIR:-$PWD}/screenshots"
OCR_LOG="$OUT/ocr-check.log"
mkdir -p "$OUT"
: > "$OCR_LOG"
if [ -n "$STILLS" ]; then
  for at in $STILLS; do
    [[ "$at" =~ ^[0-9]+$ ]] || { echo "SIM_STILLS takes whole seconds, such as \"3 6 9\", not '$at'." >&2; exit 1; }
  done
  [[ " $SCREENS " == *" launch "* ]] || { echo "SIM_STILLS only works with SIM_SCREENS=launch." >&2; exit 1; }
fi

# The app's console output: Capacitor prints JS console lines to stdout in
# Debug builds; NSUnbufferedIO stops them sitting in a buffer.
export SIMCTL_CHILD_NSUnbufferedIO=YES
APP_STDOUT="$OUT/app-stdout.txt"
APP_STDERR="$OUT/app-stderr.txt"
# Every launch's stdout and stderr, kept as an artifact so a native run can show
# console errors (for example a Capacitor plugin "is not implemented" error, #348).
APP_CONSOLE="$OUT/app-console.log"
: > "$APP_CONSOLE"
EVIDENCE_LOG=""  # Documents/screenshot-log.txt, set once the app is installed

# Every evidence line from this launch, from all channels, without repeats.
evidence() {
  cat "$APP_STDOUT" "$APP_STDERR" ${EVIDENCE_LOG:+"$EVIDENCE_LOG"} 2>/dev/null \
    | grep -o 'DECANTI_[A-Z_]* .*' | tr -d '\r' | awk '!seen[$0]++' || true
}
# Waits up to $2 seconds for an evidence line matching the regex $1.
wait_for() {
  for _ in $(seq "$2"); do
    grep -qE "$1" <<< "$(evidence)" && return 0
    sleep 1
  done
  return 1
}

# The app's data container moves with every install.
find_container() {
  DATA=$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data 2>/dev/null || true)
  if [ -n "$DATA" ]; then
    mkdir -p "$DATA/Documents"
    EVIDENCE_LOG="$DATA/Documents/screenshot-log.txt"
  else
    echo "No data container for $BUNDLE_ID; screens fall back to VITE_SCREENSHOT_START and stdout only." >&2
    EVIDENCE_LOG=""
  fi
}

keep_console() {
  { echo "== $1: stdout"; cat "$APP_STDOUT"; echo "== $1: stderr"; cat "$APP_STDERR"; } >> "$APP_CONSOLE" 2>/dev/null || true
}

# Seconds since the time $1, to two places (macOS's date has no fractions).
since() {
  python3 -c 'import sys, time; print(f"{time.time() - float(sys.argv[1]):.2f}")' "$1"
}

# The stills SIM_STILLS asks for, of the launch named $1 that began at $2.
take_stills() {
  local at from
  for at in $STILLS; do
    sleep "$(python3 -c 'import sys, time; print(max(0, float(sys.argv[1]) + float(sys.argv[2]) - time.time()))' "$2" "$at")"
    from=$(since "$2")
    xcrun simctl io "$UDID" screenshot "$OUT/$1-t${at}s.png" || true
    echo "+${from}s still: $1-t${at}s.png, done at +$(since "$2")s" >> "$OUT/$1-timeline.log"
  done
}

# A cold launch in the appearance $1, recorded from the home screen until the
# first screen has replaced the launch overlay. $2 names it: "launch" reinstalls
# the app first, "launch-again" opens the same install a second time.
record_launch() {
  local label="$NAME-$1-$2" recorder began system launched timeline=""
  local log="$OUT/$label-recorder.log"
  system="$OUT/$label-system.log"
  began=$(date '+%Y-%m-%d %H:%M:%S')
  if [ "$2" = launch ]; then
    xcrun simctl uninstall "$UDID" "$BUNDLE_ID"
    xcrun simctl install "$UDID" "$APP_PATH"
    find_container
  else
    xcrun simctl terminate "$UDID" "$BUNDLE_ID" || true
  fi
  [ -n "$EVIDENCE_LOG" ] && rm -f "$EVIDENCE_LOG"
  [ -n "$DATA" ] && printf 'cellar' > "$DATA/Documents/screenshot-start.txt"
  : > "$APP_STDOUT"
  : > "$APP_STDERR"
  sleep 3  # the home screen settles after the appearance change and the install

  # Job control on, or bash starts the recorder deaf to the SIGINT that ends it.
  set -m
  xcrun simctl io "$UDID" recordVideo --codec=h264 --force "$OUT/$label.mp4" > "$log" 2>&1 &
  recorder=$!
  set +m
  for _ in $(seq 20); do
    grep -q 'Recording started' "$log" && break
    sleep 1
  done
  sleep 1

  if [ -n "$STILLS" ]; then
    launched=$(python3 -c 'import time; print(time.time())')
    python3 "$SCRIPTS/launch_timeline.py" "$APP_STDOUT" "$launched" >> "$OUT/$label-timeline.log" 2>&1 &
    timeline=$!
  fi
  xcrun simctl launch --stdout="$APP_STDOUT" --stderr="$APP_STDERR" "$UDID" "$BUNDLE_ID"
  sleep 0.3
  xcrun simctl io "$UDID" screenshot "$OUT/$label-early.png" || true
  [ -n "$STILLS" ] && take_stills "$label" "$launched"
  if ! wait_for '^DECANTI_SCREEN opened=cellar$' "$OPEN_WAIT"; then
    WARNINGS+=("$NAME $1 $2: the app never logged that the cellar opened, so the video may end early.")
  fi
  # The overlay stays up at least 3.5 s after the page loads, then fades.
  sleep 6
  kill -INT "$recorder" 2>/dev/null || true
  wait "$recorder" || true
  xcrun simctl io "$UDID" screenshot "$OUT/$label.png"
  keep_console "$NAME $1 $2"
  if [ -n "$timeline" ]; then
    kill "$timeline" 2>/dev/null || true
    wait "$timeline" 2>/dev/null || true
    echo "== $label, seconds after the launch"
    grep -E 'still:|Loading app|WebView loaded|\[error\]|SplashScreen|DECANTI_SCREEN' "$OUT/$label-timeline.log" || true
    if ! grep -qE '^\+[0-9.]+s app: ' "$OUT/$label-timeline.log"; then
      WARNINGS+=("$NAME $1 $2: NO TIMELINE. $label-timeline.log has none of the app's console lines, so this launch's timing can't be judged.")
    fi
  fi

  # iOS draws the launch screen in its own process and shows black if it can't.
  # The pictures it kept, then what it logged about drawing them.
  {
    echo "== Launch pictures iOS stored for the app"
    [ -n "$DATA" ] && find "$DATA/Library/SplashBoard" -type f 2>/dev/null
    echo "== System log since $began"
    xcrun simctl spawn "$UDID" log show --start "$began" --info --style compact --predicate \
      'process == "splashboardd" OR subsystem CONTAINS[c] "SplashBoard" OR (process == "SpringBoard" AND (eventMessage CONTAINS[c] "launch image" OR eventMessage CONTAINS[c] "XBLaunch" OR eventMessage CONTAINS[c] "denylist"))'
  } > "$system" 2>&1 || true
  if grep -qiE 'error generating launch image|bad launch image|XBLaunchStoryboardError|-67056' "$system"; then
    WARNINGS+=("$NAME $1 $2: iOS couldn't draw the launch screen, so it shows black; the reason is in $(basename "$system").")
  fi

  if [ ! -s "$OUT/$label.mp4" ]; then
    echo "$NAME $1 $2: no recording was saved." >&2
    cat "$log" >&2
    LAUNCH_FAILED=1
  fi
}

APP_PATH=$(find build/sim -type d -name 'App.app' -path '*iphonesimulator*' | head -1)
if [ -z "$APP_PATH" ]; then
  echo "No simulator build of App.app found under build/sim" >&2
  exit 1
fi

# The simulator build skips code signing, which leaves the bundle's resources
# unsealed. iOS is reported to check that seal before it draws the launch
# storyboard and to show black without it (mobile/CODEMAGIC_SETUP.md, #481); TestFlight and store builds are always sealed.
echo "== Sealing $APP_PATH with an ad-hoc signature"
xattr -cr "$APP_PATH"
codesign --force --deep --sign - "$APP_PATH"
codesign --verify --deep --verbose=2 "$APP_PATH"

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
FAILED=0
LAUNCH_FAILED=0
WARNINGS=()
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
  find_container

  for appearance in $APPEARANCES; do
    xcrun simctl ui "$UDID" appearance "$appearance"
    for screen in $SCREENS; do
      if [ "$screen" = launch ]; then
        record_launch "$appearance" launch
        record_launch "$appearance" launch-again
        continue
      fi
      [ -n "$DATA" ] && printf '%s' "$screen" > "$DATA/Documents/screenshot-start.txt"
      [ -n "$EVIDENCE_LOG" ] && rm -f "$EVIDENCE_LOG"
      : > "$APP_STDOUT"
      : > "$APP_STDERR"
      xcrun simctl launch --terminate-running-process --stdout="$APP_STDOUT" --stderr="$APP_STDERR" "$UDID" "$BUNDLE_ID"
      shot="$OUT/$NAME-$appearance-$screen.png"
      if ! wait_for "^DECANTI_SCREEN opened=$screen\$" "$OPEN_WAIT"; then
        WARNINGS+=("$NAME $appearance $screen: the app never logged that the screen opened, so $(basename "$shot") may show another screen.")
      fi
      case "$screen" in
        ocr | ocr-plain)
          cores="plain"
          [ "$screen" = ocr ] && cores="simd plain"
          # Wait for a line per core (PASS or FAIL), then let the screen settle.
          for core in $cores; do
            wait_for "^DECANTI_OCR_CHECK [A-Z]+ core=$core " "$OCR_WAIT" || true
          done
          sleep 1
          xcrun simctl io "$UDID" screenshot "$shot"
          evidence | grep '^DECANTI_OCR_CHECK' | sed "s/^/$NAME $appearance $screen: /" >> "$OCR_LOG" || true
          for core in $cores; do
            if ! grep -q "^DECANTI_OCR_CHECK PASS core=$core " <<< "$(evidence)"; then
              echo "$NAME $appearance $screen: no DECANTI_OCR_CHECK PASS for the $core core." >&2
              FAILED=1
            fi
          done
          ;;
        *)
          # Long enough for sheets and the toasts to finish arriving.
          sleep 4
          xcrun simctl io "$UDID" screenshot "$shot"
          ;;
      esac
      keep_console "$NAME $appearance $screen"
    done
    xcrun simctl terminate "$UDID" "$BUNDLE_ID" 2>/dev/null || true
  done
  [ -n "$DATA" ] && rm -f "$DATA/Documents/screenshot-start.txt"

  xcrun simctl shutdown "$UDID" || true
done

ls -1 "$OUT"

if [ "${#WARNINGS[@]}" -gt 0 ]; then
  echo "== Warnings"
  printf '%s\n' "${WARNINGS[@]}"
  echo "-- end of the app's stdout from the last launch"
  tail -40 "$APP_STDOUT" 2>/dev/null || true
fi
rm -f "$APP_STDOUT" "$APP_STDERR"

# Fail rather than pass on a run that checked nothing.
if [ "$RAN" -eq 0 ]; then
  echo "No simulator ran for SIM_DEVICES='$DEVICES'; nothing was checked." >&2
  exit 1
fi
if ! ls "$OUT"/*.png > /dev/null 2>&1; then
  echo "The screens '$SCREENS' produced no screenshots." >&2
  exit 1
fi
if [ "$LAUNCH_FAILED" -ne 0 ]; then
  echo "A cold launch wasn't recorded (above)." >&2
  exit 1
fi

case " $SCREENS " in
  *" ocr"*)
    echo "== OCR check"
    cat "$OCR_LOG"
    if grep -q 'DECANTI_OCR_CHECK FAIL' "$OCR_LOG"; then
      echo "The OCR check failed." >&2
      exit 1
    fi
    if [ "$FAILED" -ne 0 ]; then
      echo "Missing DECANTI_OCR_CHECK PASS lines (above): screenshots alone don't count." >&2
      exit 1
    fi
    ;;
esac
