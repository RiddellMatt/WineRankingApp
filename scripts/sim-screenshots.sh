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
# never says it opened fails the run ("launch" only warns, for the crash check).
# The app also has to be still running after each screen, and the same process
# before and after each flow, or the run fails. If it quit, at any point, the
# reason is given, from its stderr or, failing that, from iOS's crash report
# (kept as "-crash.log").
#
# SIM_DEVICES: which iPhones, matched by name. Defaults to the small one only;
# set "iPhone SE|Pro Max" to add the large one (a few more minutes). When no
# simulator matches (Codemagic's latest Xcode image ships without an SE), one
# is created from a matching device type on the newest iOS runtime. Failing
# that, a run of only the older screens, "ocr" or "launch" falls back from
# "iPhone SE" to the smallest iPhone there is (for example iPhone 16e) and says
# so. Flows, text sizes and the sample screens stop instead. screenshots/
# devices.log and every DECANTI_FLOW line name the device.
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
#
# Off unless asked for (scripts/sim-options.sh reads them, and
# scripts/sim-prepare.sh, an earlier step, installs what they need):
# SIM_TEXT_SIZES: the phone's text size, as simctl names it; several take turns.
# The app logs "DECANTI_TEXT root=<px>", and the run fails unless it is above
# 16 for a size above the default, 16 for "large", and below 16 for a smaller one.
# SIM_FLOWS: real taps, by Maestro (mobile/flows/*.yaml), in the first
# appearance, at each text size. Each flow ends in exactly one line here and in
# screenshots/flows.log, "DECANTI_FLOW PASS|FAIL name=<flow> size=<size>
# device=<iPhone>", and
# the run fails on a FAIL or a missing line. A screenshot never counts as a pass.
# A flow can ask for more, in the comments at its top:
#   # needs: <check> ...          PASS lines the app has to log (src/screenshot/evidenceWatch.ts)
#   # resize: <text size>         once the taps are done, change the text size with the app open
#   # needs resized: <check> ...  the same, measured again at that size
#   # photo: <file>               a picture from scripts/fixtures, put in the photo library first
#   # files: <file> ..., # share: yes   files put in the Files app, and shared with the app (sim-share.sh)
#   # relaunches: <n>             the flow itself restarts the app exactly n times
#   # server: yes                 an app of its own that talks to the stand-in server
#                                 (scripts/harness/standIn.mjs). Before anything else, the run
#                                 shows that this phone can reach it, or names why not, and
#                                 fails these flows unrun. Afterwards the server has to log
#                                 "DECANTI_SERVER_CHECK PASS name=<flow>" as well. Such a flow can make
#                                 the server hang, drop, err or give out short sessions:
#                                   - assertTrue: ${http.get(SERVER + '/stand-in/mode?set=hang').ok}
#   # store: yes                  with "server: yes": a stand-in for the App Store too, so the Pro
#                                 sheet has prices. Can't be mixed with other server flows.
# A flow whose screen is "welcome-offline" can also set the mode "offline", and the app then
# believes the phone has no connection. That checks layout, never what a phone does.
# Any DECANTI_LAYOUT, DECANTI_NATIVE or DECANTI_DATA FAIL fails a flow or a screen. A sample
# screen with a measurement of its own also has to log its PASS.
# SIM_RUNTIME: run on this iOS version (16.2) and no other.
# SIM_CONFIGURATION: Debug by default. Release is the store's configuration: a
# Debug build keeps the app's code in App.debug.dylib, which can link to other
# libraries than the store build (#627). Capacitor prints nothing to stdout in
# Release, so the evidence comes from Documents/screenshot-log.txt alone.
set -euo pipefail

BUNDLE_ID="com.northline.decanti"
SCHEME="com.northline.decanti"
APPEARANCES="${SIM_APPEARANCES:-light dark}"
STILLS="${SIM_STILLS:-}"
OCR_WAIT="${OCR_WAIT:-120}"
OPEN_WAIT="${OPEN_WAIT:-45}"
BOOT_WAIT="${BOOT_WAIT:-300}"
FLOW_WAIT="${FLOW_WAIT:-240}"  # Maestro may take 2 minutes just to start its driver
PHOTO_WAIT="${PHOTO_WAIT:-90}"
REACH_WAIT="${REACH_WAIT:-40}"
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
. "$SCRIPTS/sim-options.sh"
. "$SCRIPTS/sim-share.sh"
OUT="${CM_BUILD_DIR:-$PWD}/screenshots"
OCR_LOG="$OUT/ocr-check.log"
mkdir -p "$OUT"
FLOW_LOG="$OUT/flows.log"
: > "$OCR_LOG"
if [ -n "$FLOWS" ]; then
  # What was asked for, so native_checks.py can tell a flow that never ran.
  for size in $TEXT_SIZES; do
    for flow in $FLOWS; do echo "requested name=$flow size=$size"; done
  done > "$FLOW_LOG"
  for flow in $SERVER_FLOWS; do echo "needs-server name=$flow"; done >> "$FLOW_LOG"
fi
if [ -n "$STILLS" ]; then
  for at in $STILLS; do
    [[ "$at" =~ ^[0-9]+$ ]] || { echo "SIM_STILLS takes whole seconds, such as \"3 6 9\", not '$at'." >&2; exit 1; }
  done
  [[ " $SCREENS " == *" launch "* ]] || { echo "SIM_STILLS only works with SIM_SCREENS=launch." >&2; exit 1; }
fi

# The app's console output: Capacitor prints JS console lines to stdout, in
# Debug builds only; NSUnbufferedIO stops them sitting in a buffer.
export SIMCTL_CHILD_NSUnbufferedIO=YES
APP_STDOUT="$OUT/app-stdout.txt"
APP_STDERR="$OUT/app-stderr.txt"
# Every launch's stdout and stderr, kept as an artifact so a native run can show
# console errors (for example a Capacitor plugin "is not implemented" error, #348).
APP_CONSOLE="$OUT/app-console.log"
: > "$APP_CONSOLE"
DATA=""          # The app's data container, set once the app is installed
EVIDENCE_LOG=""  # Documents/screenshot-log.txt in it

# Every evidence line from this launch, from all channels, without repeats.
evidence() {
  cat "$APP_STDOUT" "$APP_STDERR" ${EVIDENCE_LOG:+"$EVIDENCE_LOG"} 2>/dev/null \
    | grep -o 'DECANTI_[A-Z_]* .*' | tr -d '\r' | awk '!seen[$0]++' || true
}
# Waits up to $2 seconds for an evidence line matching the regex $1, or until
# the app has quit.
wait_for() {
  local quit=0
  for _ in $(seq "$2"); do
    grep -qE "$1" <<< "$(evidence)" && return 0
    # Two looks in a row, so a line written just before the end still counts.
    if app_quit; then quit=$((quit + 1)); else quit=0; fi
    [ "$quit" -lt 2 ] || return 1
    sleep 1
  done
  return 1
}

# Whether the app has quit since launch_app. A simulator's apps are ordinary
# processes of this Mac, and one behind another app or a system prompt is still
# running. With no process id, only the loader's message counts.
APP_PID=""
app_quit() {
  if [ -z "$APP_PID" ]; then
    grep -q '^dyld\[' "$APP_STDERR" 2>/dev/null
    return
  fi
  case "$(ps -o stat= -p "$APP_PID" 2>/dev/null || true)" in
    "" | Z*) return 0 ;;
    *) return 1 ;;
  esac
}

# Why the app quit, in words. Keeps iOS's crash report as "$1-crash.log".
why_quit() {
  local said report
  report=$(crash_report "$OUT/$1-crash.log" || true)
  # "dyld[1]: Library not loaded: ...", then "Referenced from: ...".
  said=$(awk '/^dyld\[/ { found = 1 } found && lines++ < 2' "$APP_STDERR" | tr -s ' \n' ' ' || true)
  [ -n "$said" ] || said="$report"
  if [ -z "$said" ] && [ -s "$OUT/$1-crash.log" ]; then said="the crash report gives no reason"; fi
  echo "${said:-no reason in its stderr, and no crash report}"
}

# Why the screen $1 never opened, in words. $2 names the crash report's copy.
why_not_opened() {
  if app_quit; then
    echo "the app quit before the screen '$1' opened: $(why_quit "$2")"
  else
    echo "the screen '$1' never opened within $OPEN_WAIT seconds"
  fi
}

# Fails, adding the reason to PROBLEM, unless the process launch_app started is
# still running. An app that was started again has another process id, so a
# restart can't hide a crash. $1 names the crash report's copy, $2 says when.
still_running() {
  local said
  if [ -z "$APP_PID" ]; then
    said="simctl gave no process id, so nothing shows that the app kept running"
  elif app_quit; then
    said="the app quit $2: $(why_quit "$1")"
  else
    return 0
  fi
  PROBLEM="${PROBLEM:+$PROBLEM; }$said"
  return 1
}

# iOS's crash report for the last launch, which can take a few seconds to
# appear: prints its reason and copies it to $1.
crash_report() {
  python3 - "$1" "$APP_PID" "$LAUNCHED" "${CRASH_DIR:-$HOME/Library/Logs/DiagnosticReports}" "${CRASH_WAIT:-15}" <<'PY'
import glob, json, os, shutil, sys, time

copy, pid, launched, folder, wait = sys.argv[1:]
end = time.time() + float(wait)
while True:
    for path in glob.glob(os.path.join(folder, "App-*.ips")):
        try:
            if os.path.getmtime(path) < float(launched):
                continue
            # One line about the report, then the report.
            report = json.loads(open(path, encoding="utf-8").read().split("\n", 1)[1])
        except (OSError, ValueError, IndexError):
            continue  # Still being written.
        if pid and str(report.get("pid")) != pid:
            continue
        shutil.copy(path, copy)
        ended, error = report.get("termination") or {}, report.get("exception") or {}
        said = ended.get("reasons") or [ended.get("indicator") or "", error.get("type") or "", error.get("signal") or ""]
        said += [line for lines in (report.get("asi") or {}).values() if isinstance(lines, list) for line in lines]
        print(" ".join(" ".join(str(s) for s in said if s).split())[:600])
        sys.exit()
    if time.time() >= end:
        sys.exit(1)
    time.sleep(1)
PY
}

# Runs a command for at most $1 seconds: 124 if it had to be stopped. macOS has
# no timeout(1). Job control gives it a process group, so its children stop too.
run_limited() {
  local limit="$1" pid waited=0
  shift
  set -m
  "$@" &
  pid=$!
  set +m
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$limit" ]; then
      kill -TERM -- "-$pid" 2>/dev/null || true
      sleep 3
      kill -KILL -- "-$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      return 124
    fi
    sleep 1
    waited=$((waited + 1))
  done
  wait "$pid"
}

# Launches the app, with any extra simctl options, and notes its process id.
launch_app() {
  local said code=0
  : > "$APP_STDOUT"
  : > "$APP_STDERR"
  LAUNCHED=$(date +%s)
  said=$(xcrun simctl launch "$@" --stdout="$APP_STDOUT" --stderr="$APP_STDERR" "$UDID" "$BUNDLE_ID") || code=$?
  echo "$said"
  APP_PID=$(sed -n "s/^$BUNDLE_ID: \([0-9][0-9]*\)\$/\1/p" <<< "$said")
  return "$code"
}

# Opens the app on the screen $1, from cold.
open_app() {
  [ -n "$DATA" ] && printf '%s' "$1" > "$DATA/Documents/screenshot-start.txt"
  [ -n "$EVIDENCE_LOG" ] && rm -f "$EVIDENCE_LOG"
  launch_app --terminate-running-process
}

# Whether the app's text is the size $1 asks for. Sets PROBLEM.
check_text() {
  local root want
  [ "$1" = default ] && return 0
  wait_for '^DECANTI_TEXT root=' 5 || true
  root=$(evidence | sed -n 's/^DECANTI_TEXT root=//p' | tail -1)
  echo "$NAME text size $1: root font size ${root:-unknown} px (16 is the default)" | tee -a "$OUT/text-size.log"
  case "$1" in
    extra-small | small | medium) want='root < 16' ;;
    large) want='root == 16' ;;
    *) want='root > 16' ;;
  esac
  if ! awk -v root="${root:-0}" "BEGIN { exit !(root > 0 && $want) }"; then
    PROBLEM="text size $1 was asked for, but the app's text is not that size (root ${root:-unknown} px, expected $want)"
    return 1
  fi
}

# Fails, adding to PROBLEM, unless the app logged a PASS for each of the checks
# $1 (at the root font size $2, if given) and no measurement failed.
measured() {
  local check missing="" failed
  for check in $1; do
    wait_for "^DECANTI_[A-Z]+ PASS check=$(sed 's/[$|.+]/\\&/g' <<< "$check")${2:+ root=$2}( |\$)" "${MEASURE_WAIT:-10}" || missing="$missing $check"
  done
  failed=$(evidence | grep -E '^DECANTI_(LAYOUT|NATIVE|DATA) FAIL ' | tr '\n' ' ' || true)
  [ -z "$missing" ] || PROBLEM="${PROBLEM:+$PROBLEM; }the app never logged a PASS${2:+ at root $2} for:$missing"
  [ -z "$failed" ] || PROBLEM="${PROBLEM:+$PROBLEM; }$failed"
  [ -z "$missing$failed" ]
}

# What the sample screen $1 has to have measured.
screen_needs() {
  case "$1" in
    menu) echo menu-cards ;;
    share) echo share-open ;;
    after-save | rank) echo saved-buttons ;;
    wine) echo wine-details ;;
    shop) echo shop-age ;;
    badge-tiers) echo badge-tiers ;;
    quiz) echo quiz-grapes ;;
    first-run) echo empty-cellar ;;
    welcome | welcome-offline) echo welcome ;;
  esac
}

flow_header() {
  sed -n "s/^# $1: //p" "$2"
}

# Changes the text size to $1 the way a person does, in another app, and comes
# back. The app reads the size again when it returns. $2 is the size to restore,
# $3 the checks to repeat. Sets PROBLEM.
resize_open_app() {
  local old root code=0
  old=$(evidence | sed -n 's/^DECANTI_TEXT root=//p' | tail -1)
  xcrun simctl launch "$UDID" com.apple.Preferences > /dev/null || true
  sleep 2
  xcrun simctl ui "$UDID" content_size "$1"
  sleep 2
  xcrun simctl launch "$UDID" "$BUNDLE_ID" > /dev/null || true
  for _ in $(seq 15); do
    root=$(evidence | sed -n 's/^DECANTI_TEXT root=//p' | tail -1)
    [ "$root" = "$old" ] || break
    sleep 1
  done
  if [ "$root" = "$old" ]; then
    PROBLEM="${PROBLEM:+$PROBLEM; }the text was to change to $1 with the app open, but stayed at root ${old:-unknown} px"
    code=1
  else
    check_text "$1" && measured "$3" "$root" || code=1
  fi
  xcrun simctl ui "$UDID" content_size "$([ "$2" = default ] && echo large || echo "$2")"
  return "$code"
}

# For a flow that restarts the app itself, in place of still_running: it opened
# exactly $2 more times, never crashed, and is running now. $1 names the report.
relaunched() {
  local opened first="$APP_PID" said=""
  # The app says so a few seconds after its last start, which can be after the last tap.
  for _ in $(seq "$OPEN_WAIT"); do
    opened=$(grep -c '^DECANTI_SCREEN opened=' "${EVIDENCE_LOG:-/dev/null}" || true)
    [ "$opened" -le "$2" ] || break
    sleep 1
  done
  APP_PID=""  # a crash of any of its processes counts
  if CRASH_WAIT=5 crash_report "$OUT/$1-crash.log" > /dev/null; then
    said="the app crashed during the flow ($1-crash.log)"
  elif [ -z "$first" ] || [ "$opened" -ne "$(($2 + 1))" ]; then
    said="the app opened $opened times, not once and then $2 more"
  elif ! pgrep -f "$UDID.*/App\.app/App" > /dev/null; then
    said="the app wasn't running at the end of the flow"
  fi
  [ -n "$said" ] || return 0
  PROBLEM="${PROBLEM:+$PROBLEM; }$said"
  return 1
}

# Puts the app $1 on the phone, as a fresh install. Sets PROBLEM if it can't.
INSTALLED=""
install_fresh() {
  INSTALLED=""
  # simctl may call an app that was never there an error. What counts is that
  # none is left, with its data: asked of the simulator, not read from the error.
  xcrun simctl uninstall "$UDID" "$BUNDLE_ID" || true
  if xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" app > /dev/null 2>&1; then
    PROBLEM="the app that was on the simulator couldn't be removed, so this wouldn't be a fresh install"
    return 1
  fi
  if ! xcrun simctl install "$UDID" "$1"; then
    PROBLEM="the simulator didn't install $(basename "$1")"
    return 1
  fi
  INSTALLED="$1"
  find_container
}

SERVER_PID=""
SERVER_LOG="$OUT/server.log"
stop_server() {
  [ -n "$SERVER_PID" ] || return 0
  kill "$SERVER_PID" 2>/dev/null || true
  wait "$SERVER_PID" 2>/dev/null || true
  SERVER_PID=""
}
# With an EXIT trap, macOS's bash 3.2 can end with exit code 0 after an error
# such as an unset variable. Only the script's last line sets FINISHED.
FINISHED=""
trap 'stop_server; [ -n "$FINISHED" ] || exit 1' EXIT

# A new stand-in server, with nobody in it, for $1. Sets PROBLEM.
start_server() {
  local from said=""
  stop_server
  echo "== $1" >> "$SERVER_LOG"
  from=$(wc -l < "$SERVER_LOG")
  (cd "$SCRIPTS/.." && exec node --import tsx scripts/harness/standIn.mjs --port "$SERVER_PORT") >> "$SERVER_LOG" 2>&1 &
  SERVER_PID=$!
  local began=$SECONDS
  while [ $((SECONDS - began)) -lt 20 ]; do
    said=$(tail -n "+$((from + 1))" "$SERVER_LOG")
    if grep -q '^DECANTI_SERVER ready at 127\.0\.0\.1:' <<< "$said"; then return 0; fi
    kill -0 "$SERVER_PID" 2>/dev/null || break
    sleep 1
  done
  PROBLEM="the stand-in server didn't start on this Mac: $(grep -m1 'Error' <<< "$said" || echo 'see server.log')"
  return 1
}

# The server's own verdict on $1, after at most $2 seconds.
ask_server() {
  curl --silent --show-error --noproxy '*' --max-time "$(($2 + 10))" "$SERVER_URL/stand-in/check?name=$1&wait=$2" 2>&1 || true
}

# The same, kept in flows.log, and a FAIL or no answer added to PROBLEM.
server_check() {
  local said
  said=$(ask_server "$1" "$2")
  if grep -q '^DECANTI_SERVER_CHECK ' <<< "$said"; then echo "$said" | tee -a "$FLOW_LOG"; fi
  if grep -q "^DECANTI_SERVER_CHECK PASS name=$1 " <<< "$said"; then return 0; fi
  PROBLEM="${PROBLEM:+$PROBLEM; }the server says: ${said:-nothing}"
  return 1
}

# A copy of the app with the second web bundle, at $SERVER_APP. $1 is the App
# Transport Security key to allow, or "none". Never touches ios/.
make_server_app() {
  local web="$SERVER_APP/public" plist="$SERVER_APP/Info.plist"
  if grep -rqF "$SERVER_URL" "$APP_PATH/public" 2>/dev/null; then stop "The ordinary simulator app has the stand-in server's address, so it isn't the app without one."; fi
  rm -rf "$SERVER_APP"
  mkdir -p "$(dirname "$SERVER_APP")"
  cp -R "$APP_PATH" "$SERVER_APP"
  # Capacitor adds its own cordova files; the rest is the web part.
  find "$web" -mindepth 1 -maxdepth 1 ! -name 'cordova*' -exec rm -rf {} +
  cp -R "$SERVER_WEB/." "$web/"
  if [ "$1" != none ]; then
    python3 -c '
import plistlib, sys
path, key = sys.argv[1:]
with open(path, "rb") as f: info = plistlib.load(f)
info.setdefault("NSAppTransportSecurity", {})[key] = True
with open(path, "wb") as f: plistlib.dump(info, f)' "$plist" "$1"
  fi
  codesign --force --deep --sign - "$SERVER_APP"
}

# Whether the app on this phone can talk to the server on this Mac, tried first
# because it decides everything else (#648). Apple's documentation says iOS 10
# to 16 allow plain HTTP to an IP address, and that iOS 17 and later need an
# exception, so that is tried second. Sets SERVER_BLOCKED to the cause if not.
SERVER_BLOCKED=""
prove_server() {
  local exception label began
  SERVER_BLOCKED=""
  for exception in none NSAllowsLocalNetworking; do
    label="$NAME-server-reached-$exception"
    PROBLEM=""
    began=$(date '+%Y-%m-%d %H:%M:%S')
    echo "== Can the app reach the stand-in server? App Transport Security exception: $exception"
    make_server_app "$exception"
    if ! install_fresh "$SERVER_APP"; then
      :  # PROBLEM says why
    elif ! start_server "server-reached, exception $exception"; then
      :  # PROBLEM says why
    elif ! open_app welcome; then
      PROBLEM="the app didn't launch"
    else
      wait_for '^DECANTI_DATA [A-Z]+ check=server-reached ' "$REACH_WAIT" || true
      evidence | tee "$OUT/$label-evidence.log"
      grep -q '^DECANTI_DATA PASS check=server-reached ' <<< "$(evidence)" \
        || PROBLEM="$(evidence | grep '^DECANTI_DATA FAIL check=server-reached ' || echo 'the app never said whether it reached the server')"
      server_check connection 1 || true
      still_running "$label" "while it tried to reach the server" || true
      keep_console "$label"
    fi
    if [ -z "$PROBLEM" ]; then
      echo "DECANTI_SERVER_REACH PASS exception=$exception device=$NAME" | tee -a "$FLOW_LOG"
      SERVER_BLOCKED=""
      stop_server
      return 0
    fi
    # iOS's own words, if it has any.
    run_limited 60 xcrun simctl spawn "$UDID" log show --start "$began" --style compact --predicate \
      'eventMessage CONTAINS[c] "App Transport Security" OR eventMessage CONTAINS "-1022" OR eventMessage CONTAINS[c] "insecure content" OR eventMessage CONTAINS "'"$SERVER_URL"'"' \
      > "$OUT/$label-system.log" 2>&1 || true
    echo "DECANTI_SERVER_REACH FAIL exception=$exception device=$NAME: $PROBLEM" | tee -a "$FLOW_LOG"
    grep -m3 -iE 'App Transport Security|-1022|insecure content' "$OUT/$label-system.log" || true
    SERVER_BLOCKED="$PROBLEM"
    # The server never ran: an exception can't help.
    [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null || break
  done
  stop_server
}

# Puts the picture $1 in the simulator's photo library, once however many flows
# or text sizes use it. A simulator that has just booted can refuse at first.
# One that doesn't answer at all is stopped, and not asked again. Sets PROBLEM.
PHOTOS_ADDED=""
add_photo() {
  local code
  [[ " $PHOTOS_ADDED " != *" $UDID/$1 "* ]] || return 0
  for _ in 1 2 3 4 5; do
    code=0
    run_limited "$PHOTO_WAIT" xcrun simctl addmedia "$UDID" "$PHOTOS_DIR/$1" || code=$?
    if [ "$code" -eq 0 ]; then
      PHOTOS_ADDED="$PHOTOS_ADDED $UDID/$1"
      return 0
    elif [ "$code" -eq 124 ]; then
      PROBLEM="the simulator's photo library didn't answer within $PHOTO_WAIT seconds, so the picture $1 isn't in it"
      return 1
    fi
    sleep 5
  done
  PROBLEM="the simulator didn't take the picture $1 into its photo library"
  return 1
}

# Keeps what Maestro could see, from its folder $1, as $OUT/$2, and says so in
# PROBLEM: another run costs more than this file. Maestro 2.14.0 writes
# <run>/<flow>/screen-hierarchy/step-<n>-<step>.json at the moment a step misses,
# so after a time-out only earlier misses are there, not the step it was stuck on.
keep_hierarchy() {
  local found path
  found=$(find "$1" -path '*/screen-hierarchy/*.json' | sort)
  if [ -z "$found" ]; then
    PROBLEM="$PROBLEM; no view of the screen was saved"
    return 0
  fi
  while IFS= read -r path; do
    printf '== %s\n' "$(basename "$path")"
    cat "$path"
    echo
  done <<< "$found" > "$OUT/$2"
  PROBLEM="$PROBLEM; what was on screen when a step missed is in $2"
}

# A simulator that has never typed puts iOS's slide-to-type introduction over its
# first keyboard, and no key can be tapped (build 6b3308fb3bb6ddfaccf4b96e, iOS 16.4).
# Before any launch: mark it as shown, and turn slide-to-type off (the setting
# fastlane's "disable_slide_to_type" writes). Apple documents neither, so this says
# what it set and goes on: a flow that meets it anyway dismisses it, or names it.
quiet_keyboard() {
  local setting domain key value got
  for setting in "com.apple.keyboard.preferences DidShowContinuousPathIntroduction true" \
    "com.apple.keyboard.ContinuousPath KeyboardContinuousPathEnabled false"; do
    read -r domain key value <<< "$setting"
    if run_limited 60 xcrun simctl spawn "$UDID" defaults write "$domain" "$key" -bool "$value"; then
      got=$(run_limited 60 xcrun simctl spawn "$UDID" defaults read "$domain" "$key" 2>/dev/null) || got=""
      echo "$NAME keyboard: set $domain $key to $value, reads back ${got:-nothing}"
    else
      echo "$NAME keyboard: couldn't set $domain $key to $value"
    fi
  done 2>&1 | tee -a "$OUT/keyboard.log"
}

# One Maestro flow, $1, at text size $2. Ends in one DECANTI_FLOW line.
STUCK=0
run_flow() {
  local flow="$1" size="$2" file="$FLOWS_DIR/$1.yaml" screen label dir log code=0 verdict=FAIL png resize relaunches photo files share server="" app="$APP_PATH" before early=""
  label="$NAME$(size_suffix "$size")-flow-$flow"
  dir="$PWD/build/flows/$label"
  log="$OUT/$label.log"
  screen=$(flow_header screen "$file")
  resize=$(flow_header resize "$file")
  relaunches=$(flow_header relaunches "$file")
  photo=$(flow_header photo "$file")
  files=$(flow_header files "$file")
  share=$(flow_header share "$file")
  if [[ " $SERVER_FLOWS " == *" $flow "* ]]; then server=yes app="$SERVER_APP"; fi
  PROBLEM=""
  echo "== Flow $flow, text size $size, on $NAME"
  if [ "$STUCK" -ge 2 ]; then
    PROBLEM="not run, because the two flows before it timed out"
  elif [ -n "$server" ] && [ -n "$SERVER_BLOCKED" ]; then
    PROBLEM="not run, because the app can't reach the stand-in server: $SERVER_BLOCKED"
  else
    if { grep -q '^# fresh: yes' "$file" || [ "$INSTALLED" != "$app" ]; } && ! install_fresh "$app"; then
      :  # PROBLEM says why
    elif [ -n "$server" ] && ! start_server "$label"; then
      :  # PROBLEM says why
    elif [ -n "$photo" ] && ! add_photo "$photo"; then
      :  # PROBLEM says why
    elif [ -n "$files" ] && ! add_files $files; then
      :  # PROBLEM says why
    elif ! open_app "$screen"; then
      PROBLEM="the app didn't launch"
    elif ! wait_for "^DECANTI_SCREEN opened=$screen\$" "$OPEN_WAIT"; then
      PROBLEM=$(why_not_opened "$screen" "$label")
    elif ! check_text "$size"; then
      still_running "$label" "after the screen '$screen' opened" || true
    elif still_running "$label" "after the screen '$screen' opened, before Maestro started"; then
      mkdir -p "$dir"
      # The tab bar can come late, and the first tap may leave the start screen:
      # let it be measured first. If it never is, the flow's own needs say so.
      if [ -n "$(screen_needs "$screen")" ]; then
        wait_for "^DECANTI_(LAYOUT|DATA) [A-Z]+ check=$(screen_needs "$screen") " "${MEASURE_WAIT:-10}" || true
      fi
      # A verdict that passes before anyone has tapped would prove nothing after.
      if [ -n "$server" ]; then
        before=$(ask_server "$flow" 0)
        echo "Before the first tap: $before"
        grep -q "^DECANTI_SERVER_CHECK FAIL name=$flow " <<< "$before" || early="the server's verdict was no FAIL before the first tap: ${before:-nothing}"
      fi
      run_limited "$FLOW_WAIT" run_maestro "$dir" "$file" > "$log" 2>&1 || code=$?
      tail -40 "$log"
      # takeScreenshot saves in a folder of its own under $dir.
      find "$dir" -name '*.png' | while read -r png; do
        cp "$png" "$OUT/$label-$(basename "$png" | tr -cd '[:alnum:].-')"
      done
      [ "$code" -eq 124 ] || STUCK=0
      if [ "$code" -eq 0 ]; then
        verdict=PASS
      elif [ "$code" -eq 124 ]; then
        STUCK=$((STUCK + 1))
        PROBLEM="Maestro timed out after $FLOW_WAIT seconds"
      else
        PROBLEM="Maestro stopped with exit code $code; its log is $label.log"
      fi
      [ "$code" -eq 0 ] || keep_hierarchy "$dir" "$label-hierarchy.log"
      if grep -qF UIContinuousPathIntroductionView "$OUT/$label-hierarchy.log" 2>/dev/null; then
        PROBLEM="$PROBLEM; iOS's slide-to-type introduction (UIContinuousPathIntroductionView) was over the keyboard when a step missed, so no key under it could be tapped"
      fi
      # Each flow's launchApp only brings the running app forward, but it would
      # start one that had quit, and the flow could then pass. Only a flow that
      # says how often it restarts the app itself has another rule.
      if [ -n "$relaunches" ]; then
        relaunched "$label" "$relaunches" || verdict=FAIL
      else
        still_running "$label" "while Maestro ran the flow" || verdict=FAIL
      fi
      measured "$(flow_header needs "$file")" || verdict=FAIL
      [ -z "$share" ] || no_copies "$flow" || verdict=FAIL
      if [ -n "$server" ]; then
        server_check "$flow" "${SERVER_WAIT:-10}" || verdict=FAIL
        [ -z "$early" ] || { verdict=FAIL PROBLEM="${PROBLEM:+$PROBLEM; }$early"; }
      fi
      if [ -n "$resize" ] && [ "$verdict" = PASS ]; then
        resize_open_app "$resize" "$size" "$(flow_header 'needs resized' "$file")" || verdict=FAIL
        still_running "$label" "while the text size changed" || verdict=FAIL
      fi
      evidence | tee "$OUT/$label-evidence.log"
    fi
    xcrun simctl io "$UDID" screenshot "$OUT/$label.png" || true
    keep_console "$label"
    stop_server
    if [ -n "$share" ] && [ "$verdict" = FAIL ]; then
      local why="$PROBLEM"
      share_fallback "$flow" "$files"
      PROBLEM="$why"
    fi
  fi
  [ -n "$PROBLEM" ] && echo "$NAME: flow $flow at text size $size: $PROBLEM." >&2
  echo "DECANTI_FLOW $verdict name=$flow size=$size device=$NAME" | tee -a "$FLOW_LOG"
}

run_maestro() {
  cd "$1"
  export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true MAESTRO_DISABLE_UPDATE_CHECK=true
  "$MAESTRO_DIR/maestro/bin/maestro" --device "$UDID" --no-ansi test -e "SERVER=$SERVER_URL" --test-output-dir "$1" "$2"
}

# For file names: nothing at the default size, so default runs keep their names.
size_suffix() {
  [ "$1" = default ] || printf -- '-%s' "$1"
}

# The app's data container moves with every install.
find_container() {
  DATA=$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data 2>/dev/null || true)
  if [ -n "$DATA" ]; then
    mkdir -p "$DATA/Documents"
    EVIDENCE_LOG="$DATA/Documents/screenshot-log.txt"
  elif [ "$CONFIGURATION" = Release ]; then
    stop "No data container for $BUNDLE_ID. A Release build leaves its evidence only there, so nothing could be checked."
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
# the app first, "launch-again" opens the same install a second time. $3 is the
# text size.
record_launch() {
  local label="$NAME-$1$(size_suffix "$3")-$2" recorder began system launched timeline=""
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
  : > "$APP_STDOUT"  # the timeline starts reading before the launch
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
  launch_app
  sleep 0.3
  xcrun simctl io "$UDID" screenshot "$OUT/$label-early.png" || true
  [ -n "$STILLS" ] && take_stills "$label" "$launched"
  if ! wait_for '^DECANTI_SCREEN opened=cellar$' "$OPEN_WAIT"; then
    WARNINGS+=("$NAME $1 $2: the app never logged that the cellar opened, so the video may end early.")
  fi
  PROBLEM=""
  check_text "$3" || true
  # The overlay stays up at least 3.5 s after the page loads, then fades.
  sleep 6
  kill -INT "$recorder" 2>/dev/null || true
  wait "$recorder" || true
  xcrun simctl io "$UDID" screenshot "$OUT/$label.png"
  still_running "$label" "after the launch" || true
  [ -z "$PROBLEM" ] || PROBLEMS+=("$NAME $1 $2: $PROBLEM.")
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

APP_PATH=$(find build/sim -type d -name 'App.app' -path "*/$CONFIGURATION-iphonesimulator/*" | head -1)
if [ -z "$APP_PATH" ]; then
  echo "No $CONFIGURATION simulator build of App.app found under build/sim" >&2
  exit 1
fi
if [ "$CONFIGURATION" = Release ]; then
  [ ! -e "$APP_PATH/App.debug.dylib" ] || stop "$APP_PATH has an App.debug.dylib, so it isn't built the way the store build is."
  # The store build's own check, on this one. Only a note: the launch is the test.
  echo "== What the app links to (a FAIL here doesn't stop the run)"
  python3 "$SCRIPTS/codemagic/check_ios_links.py" "$APP_PATH" 2>&1 | tee "$OUT/links.log" || true
fi

# The simulator build skips code signing, which leaves the bundle's resources
# unsealed. iOS is reported to check that seal before it draws the launch
# storyboard and to show black without it (mobile/CODEMAGIC_SETUP.md, #481); TestFlight and store builds are always sealed.
echo "== Sealing $APP_PATH with an ad-hoc signature"
xattr -cr "$APP_PATH"
codesign --force --deep --sign - "$APP_PATH"
codesign --verify --deep --verbose=2 "$APP_PATH"
SERVER_APP="$PWD/build/stand-in/App.app"
"$SCRIPTS/stand-in-bundle.sh"  # Only when a flow needs it.

echo "== Available iPhone device types and iOS runtimes"
xcrun simctl list devicetypes | grep -i 'iphone' || true
xcrun simctl list runtimes | grep -i 'ios' || true

RAN=0
FAILED=0
LAUNCH_FAILED=0
PROBLEMS=()
WARNINGS=()
NAMES=()
ENGINE_WRONG=0
: > "$OUT/devices.log"
IFS='|' read -ra WANTED <<< "$DEVICES"
for want in "${WANTED[@]}"; do
  UDID=$(pick_device "$want")
  if [ -z "$UDID" ]; then
    exact_device && no_exact_device "$want"
    [ -z "$RUNTIME" ] || stop "No simulator for '$want' on iOS $RUNTIME, so nothing was checked. No other iOS version is used in its place."
    echo "No simulator for '$want'; skipping" >&2
    continue
  fi
  NAME=$(xcrun simctl list devices | grep "$UDID" | sed -E 's/^ *(.*) \(.*\) \(.*$/\1/' | tr ' ' '-' | tr -cd '[:alnum:]-')
  echo "== $NAME ($UDID), for '$want'"
  note="$NAME, for '$want'"
  [[ "$NAME" == *"$(tr ' ' '-' <<< "$want" | tr -cd '[:alnum:]-')"* ]] || note="$note: a SUBSTITUTE, not the iPhone asked for"
  echo "$note" >> "$OUT/devices.log"
  NAMES+=("$NAME")
  RAN=$((RAN + 1))

  xcrun simctl boot "$UDID" || true
  run_limited "$BOOT_WAIT" xcrun simctl bootstatus "$UDID" -b \
    || stop "The simulator $NAME didn't boot within $BOOT_WAIT seconds, so nothing was checked."
  xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 || true
  INSTALLED=""
  [ -z "$FLOWS" ] || quiet_keyboard
  # First of all, as it costs least and decides the most.
  if [ -n "$SERVER_FLOWS" ]; then
    prove_server  # Each screen or flow below then installs the app it needs.
  else
    xcrun simctl install "$UDID" "$APP_PATH"
    INSTALLED="$APP_PATH"
    find_container
  fi

  for appearance in $APPEARANCES; do
    xcrun simctl ui "$UDID" appearance "$appearance"
    for size in $TEXT_SIZES; do
      [ "$size" = default ] || xcrun simctl ui "$UDID" content_size "$size"
      for screen in $SCREENS; do
        [ "$INSTALLED" = "$APP_PATH" ] || install_fresh "$APP_PATH" || stop "$NAME $appearance $screen: $PROBLEM."
        if [ "$screen" = launch ]; then
          record_launch "$appearance" launch "$size"
          record_launch "$appearance" launch-again "$size"
          continue
        fi
        shot="$OUT/$NAME-$appearance$(size_suffix "$size")-$screen.png"
        PROBLEM=""
        opened=""
        when="after the screen '$screen' opened"
        if ! open_app "$screen"; then
          PROBLEM="the app didn't launch"
        elif ! wait_for "^DECANTI_SCREEN opened=$screen\$" "$OPEN_WAIT"; then
          PROBLEM="$(why_not_opened "$screen" "$(basename "$shot" .png)"), so $(basename "$shot") may show another screen"
        else
          opened=1
          check_text "$size" || true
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
            evidence | grep '^DECANTI_OCR_' | sed "s/^/$NAME $appearance $screen: /" >> "$OCR_LOG" || true
            # iOS before 16.4 has no WebAssembly SIMD, and the app has to see
            # that by itself (#333): "ocr-plain" forces the plain core.
            case "$RUNTIME" in
              1[0-5].* | 16.[0-3] | 16.[0-3].*)
                if ! grep -qx 'DECANTI_OCR_ENGINE simd=false' <<< "$(evidence)"; then
                  echo "$NAME $appearance $screen: no 'DECANTI_OCR_ENGINE simd=false' on iOS $RUNTIME, so the app would not pick the plain core by itself." >&2
                  ENGINE_WRONG=1
                fi
                ;;
            esac
            for core in $cores; do
              if ! grep -q "^DECANTI_OCR_CHECK PASS core=$core " <<< "$(evidence)"; then
                echo "$NAME $appearance $screen: no DECANTI_OCR_CHECK PASS for the $core core." >&2
                FAILED=1
                when="during the OCR check"
              fi
            done
            ;;
          *)
            # Long enough for sheets and the toasts to finish arriving.
            sleep 4
            xcrun simctl io "$UDID" screenshot "$shot"
            [ -z "$opened" ] || measured "$(screen_needs "$screen")" || true
            evidence | grep -E '^DECANTI_(LAYOUT|NATIVE) ' | sed "s/^/$NAME $appearance $size $screen: /" | tee -a "$OUT/measured.log" || true
            ;;
        esac
        [ -z "$opened" ] || still_running "$(basename "$shot" .png)" "$when" || true
        [ -z "$PROBLEM" ] || PROBLEMS+=("$NAME $appearance $screen: $PROBLEM.")
        keep_console "$NAME $appearance $screen"
      done
      if [ "$appearance" = "${APPEARANCES%% *}" ]; then
        for flow in $FLOWS; do run_flow "$flow" "$size"; done
      fi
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
if [ "${#PROBLEMS[@]}" -gt 0 ]; then
  printf '%s\n' "${PROBLEMS[@]}" >&2
  exit 1
fi
if [ -n "$FLOWS" ]; then
  echo "== Flows"
  grep -E '^DECANTI_(FLOW|SERVER_[A-Z]+) ' "$FLOW_LOG" || true
  for NAME in "${NAMES[@]}"; do
    for size in $TEXT_SIZES; do
      for flow in $FLOWS; do
        line="name=$flow size=$size device=$NAME"
        if ! grep -qx "DECANTI_FLOW PASS $line" "$FLOW_LOG" || grep -qx "DECANTI_FLOW FAIL $line" "$FLOW_LOG"; then
          echo "No clean DECANTI_FLOW PASS for $flow at text size $size on $NAME (the cause is above)." >&2
          FLOW_FAILED=1
        fi
      done
    done
  done
  [ -z "${FLOW_FAILED:-}" ] || exit 1
fi
# After the flows, as one that was never run has no picture, and its cause is in their summary.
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
    if [ "$ENGINE_WRONG" -ne 0 ]; then
      echo "The app didn't pick the plain OCR core by itself (above)." >&2
      exit 1
    fi
    if [ "$FAILED" -ne 0 ]; then
      echo "Missing DECANTI_OCR_CHECK PASS lines (above): screenshots alone don't count." >&2
      exit 1
    fi
    ;;
esac

FINISHED=1
