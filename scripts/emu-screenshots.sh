#!/usr/bin/env bash
# Screenshots of the screenshot-mode debug APK in the Android emulator, for the
# "Android emulator screenshots" workflow (android-emu-screens) in
# codemagic.yaml. Each screen is opened with a
# com.northline.decanti://screenshot/<screen> deep link sent straight to
# MainActivity, so the manifest needs no extra host.
#
# Android passes the link without asking, unlike the iOS simulator.
#
# EMU_SCREENS: which screens. Defaults to "ocr", the on-device OCR check
#   (src/lib/ocrCheck.ts): the SIMD core, then the plain one ("ocr-plain" runs
#   the plain core alone); "cellar add recap toasts" also work.
# EMU_AVD: which preinstalled emulator (Codemagic Linux: emulator, emulator-35,
#   emulator-36). EMU_APPEARANCES: "light" by default, "light dark" for both.
# The DECANTI_OCR_CHECK lines from logcat go to screenshots/ocr-check.log, and
# the run fails unless each OCR screen logged a PASS for each of its cores.
set -euo pipefail

PACKAGE="com.northline.decanti"
ACTIVITY="$PACKAGE/.MainActivity"
SCHEME="com.northline.decanti"
SCREENS="${EMU_SCREENS:-ocr}"
AVD="${EMU_AVD:-emulator}"
APPEARANCES="${EMU_APPEARANCES:-light}"
OCR_WAIT="${OCR_WAIT:-120}"
APK="${APK_PATH:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUT="${CM_BUILD_DIR:-$PWD}/screenshots"
OCR_LOG="$OUT/ocr-check.log"
mkdir -p "$OUT"
: > "$OCR_LOG"

if [ ! -f "$APK" ]; then
  echo "No debug APK at $APK" >&2
  exit 1
fi

# The on-device OCR files must be in the APK under the names the app asks for
# (src/ocrAssets.ts). The Android build gunzips and renames any *.gz asset,
# which once made the language data 404. Check before paying for a boot.
echo "== OCR files in the APK"
if command -v unzip > /dev/null; then
  OCR_IN_APK=$(unzip -l "$APK" 'assets/public/ocr/*' 2>/dev/null | awk 'NR>3 && $4 ~ /^assets/ {print $1, $4}')
  echo "${OCR_IN_APK:-(none)}"
  for f in worker.min.js tesseract-core-simd-lstm.wasm.js tesseract-core-lstm.wasm.js eng.traineddata; do
    if ! grep -q " assets/public/ocr/$f\$" <<< "$OCR_IN_APK"; then
      echo "The APK has no assets/public/ocr/$f, so the OCR check can't pass." >&2
      exit 1
    fi
  done
else
  echo "(unzip isn't installed; skipping the check)"
fi

EMULATOR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}/emulator/emulator"
[ -x "$EMULATOR" ] || EMULATOR="emulator"

echo "== Booting $AVD"
"$EMULATOR" -avd "$AVD" -no-window -no-audio -no-boot-anim -no-snapshot-save -gpu swiftshader_indirect \
  > "$OUT/emulator.log" 2>&1 &
# A failed start shouldn't sit until the build's time cap: give up after
# BOOT_TIMEOUT seconds (about 5 minutes) and show the end of the emulator log.
BOOT_TIMEOUT="${BOOT_TIMEOUT:-300}"
boot_failed() {
  echo "$1" >&2
  echo "--- end of the emulator log" >&2
  tail -60 "$OUT/emulator.log" >&2 || true
  adb emu kill > /dev/null 2>&1 || true
  exit 1
}
BOOT_DEADLINE=$((SECONDS + BOOT_TIMEOUT))
timeout "$BOOT_TIMEOUT" adb wait-for-device \
  || boot_failed "No emulator device after ${BOOT_TIMEOUT}s"
until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do
  [ "$SECONDS" -lt "$BOOT_DEADLINE" ] || boot_failed "The emulator didn't finish booting within ${BOOT_TIMEOUT}s"
  sleep 2
done
adb shell settings put global window_animation_scale 0 || true
adb shell settings put global transition_animation_scale 0 || true
adb shell settings put global animator_duration_scale 0 || true
adb shell input keyevent 82 || true

adb install -r "$APK"

# The app logs each result twice in logcat: once as the console message and once as the
# argument of its Filesystem log call. Only the console message ("Msg: DECANTI_...") counts.
ocr_results() { adb logcat -d 2>/dev/null | grep -o 'Msg: DECANTI_OCR_CHECK.*' | sed 's/^Msg: //' || true; }
ocr_lines() { ocr_results | grep -c . || true; }
FAILED=0
# Diagnostics for a run that doesn't report: is the app's activity still up,
# and what did the app and the system say about it?
activity_state() {
  { echo "== $1"; adb shell dumpsys activity activities 2>/dev/null | grep -E 'mResumedActivity|topResumedActivity|ResumedActivity|\* Task\{|ActivityRecord\{' | head -20; } \
    >> "$OUT/activity-$appearance.txt" || true
}
show_failure_context() {
  echo "--- last 60 app and activity lines from logcat ($appearance)" >&2
  adb logcat -d 2>/dev/null \
    | grep -E 'DECANTI_|Capacitor/Console|AndroidRuntime|FATAL|Force finishing|Force stopping|PACKAGE_CHANGED|AppIconBase|am_finish|am_crash|am_kill|wm_finish' \
    | tail -60 >&2 || true
}

for appearance in $APPEARANCES; do
  if [ "$appearance" = dark ]; then adb shell cmd uimode night yes; else adb shell cmd uimode night no; fi
  adb shell am force-stop "$PACKAGE"
  adb logcat -c
  adb shell am start -W -n "$ACTIVITY"
  sleep 10
  activity_state "10 s after launch"
  adb exec-out screencap -p > "$OUT/Android-$AVD-$appearance-launch.png" || true
  for screen in $SCREENS; do
    before=$(ocr_lines)
    case "$screen" in
      # The OCR check opens at launch (VITE_SCREENSHOT_START in the workflow) and logcat was
      # cleared before that launch, so count from zero. (A second launch with the deep link
      # once failed with "Activity class does not exist": the app-icon plugin had disabled
      # .MainActivity, which screenshot builds no longer let it do. It isn't needed anyway.)
      ocr | ocr-plain) before=0 ;;
      *) adb shell am start -n "$ACTIVITY" -a android.intent.action.VIEW -d "$SCHEME://screenshot/$screen" ;;
    esac
    case "$screen" in
      ocr | ocr-plain)
        cores="plain"
        [ "$screen" = ocr ] && cores="simd plain"
        want=$(( before + $(wc -w <<< "$cores") ))
        # Wait for a line per core, then let the screen settle.
        for _ in $(seq "$OCR_WAIT"); do
          [ "$(ocr_lines)" -ge "$want" ] && break
          sleep 1
        done
        sleep 1
        activity_state "after the OCR wait ($screen)"
        lines=$(ocr_results | tail -n +$(( before + 1 )))
        missing=0
        for core in $cores; do
          if ! grep -q "^DECANTI_OCR_CHECK PASS core=$core " <<< "$lines"; then
            echo "$appearance $screen: no DECANTI_OCR_CHECK PASS for the $core core." >&2
            missing=1
            FAILED=1
          fi
        done
        [ "$missing" -eq 0 ] || show_failure_context
        ;;
      *) sleep 3 ;;
    esac
    adb exec-out screencap -p > "$OUT/Android-$AVD-$appearance-$screen.png"
  done
  ocr_results | sed "s/^/Android $AVD $appearance: /" >> "$OCR_LOG" || true
  adb logcat -d > "$OUT/logcat-$appearance.txt" || true
  # Activity manager and window manager events (am_finish_activity, am_crash, ...).
  adb logcat -d -b events > "$OUT/logcat-events-$appearance.txt" || true
done

adb emu kill || true
ls -1 "$OUT"

echo "== OCR check"
cat "$OCR_LOG"
case " $SCREENS " in
  *" ocr"*)
    if [ ! -s "$OCR_LOG" ]; then
      echo "No DECANTI_OCR_CHECK line in logcat; read the screenshots and logcat." >&2
      exit 1
    elif grep -q 'DECANTI_OCR_CHECK FAIL' "$OCR_LOG"; then
      exit 1
    elif [ "$FAILED" -ne 0 ]; then
      echo "Missing DECANTI_OCR_CHECK PASS lines (above): screenshots alone don't count." >&2
      exit 1
    fi
    ;;
esac
