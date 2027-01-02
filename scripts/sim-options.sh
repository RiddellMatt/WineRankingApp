# Sourced by scripts/sim-prepare.sh and scripts/sim-screenshots.sh: reads the
# options of the "iOS simulator screenshots" workflow and stops at a mistake
# before any minutes are spent on it. What each one does: mobile/CODEMAGIC_SETUP.md, section 7.
# Runs on macOS's bash 3.2.

FLOWS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../mobile/flows" && pwd)"
PHOTOS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/fixtures"  # What "# photo:" in a flow names
MAESTRO_DIR="${MAESTRO_DIR:-${CM_BUILD_DIR:-$PWD}/build/maestro}"
FLOWS="${SIM_FLOWS:-}"
[ "$FLOWS" = none ] && FLOWS=""
TEXT_SIZES="${SIM_TEXT_SIZES:-default}"  # "default" leaves the simulator's size alone
RUNTIME="${SIM_RUNTIME:-}"
SCREENS="${SIM_SCREENS:-cellar add recap toasts}"
[ "$SCREENS" = none ] && SCREENS=""
DEVICES="${SIM_DEVICES:-iPhone SE}"
CONFIGURATION="${SIM_CONFIGURATION:-Debug}"  # codemagic.yaml builds the app with the same value

# The flows that talk to the stand-in server ("# server: yes", scripts/harness/standIn.mjs). They get an app of
# their own, and the only one with the server's address: scripts/stand-in-bundle.sh builds its web part.
SERVER_PORT="${SERVER_PORT:-8787}"
SERVER_URL="http://127.0.0.1:$SERVER_PORT"
SERVER_WEB="${CM_BUILD_DIR:-$PWD}/build/stand-in/web"
SERVER_FLOWS=""
STORE_FLOWS=""  # And those that also have a stand-in for the App Store ("# store: yes").

KNOWN_SIZES="extra-small small medium large extra-large extra-extra-large extra-extra-extra-large
accessibility-medium accessibility-large accessibility-extra-large accessibility-extra-extra-large
accessibility-extra-extra-extra-large"

stop() {
  echo "$1" >&2
  exit 1
}

for flow in $FLOWS; do
  [ -f "$FLOWS_DIR/$flow.yaml" ] || stop "SIM_FLOWS: there is no flow '$flow'. The flows are: $(cd "$FLOWS_DIR" && ls -- *.yaml | sed 's/\.yaml$//' | tr '\n' ' ')"
  photo=$(sed -n 's/^# photo: //p' "$FLOWS_DIR/$flow.yaml")
  [ -z "$photo" ] || [ -f "$PHOTOS_DIR/$photo" ] || stop "The flow '$flow' needs $PHOTOS_DIR/$photo, which isn't there."
  for file in $(sed -n 's/^# files: //p' "$FLOWS_DIR/$flow.yaml"); do
    [ -f "$PHOTOS_DIR/share/$file" ] || stop "The flow '$flow' needs $PHOTOS_DIR/share/$file, which isn't there."
  done
  if grep -q '^# server: yes$' "$FLOWS_DIR/$flow.yaml"; then SERVER_FLOWS="$SERVER_FLOWS $flow"; fi
  if grep -q '^# store: yes$' "$FLOWS_DIR/$flow.yaml"; then STORE_FLOWS="$STORE_FLOWS $flow"; fi
done
# One web bundle for them all: with the store in it, the others would no longer run as they passed.
[ -z "$STORE_FLOWS" ] || [ "$STORE_FLOWS" = "$SERVER_FLOWS" ] || stop "SIM_FLOWS can't mix$STORE_FLOWS, which has a stand-in store, with other flows that use the server. Run them apart."
# Only a flow reinstalls the app, and the screen before this one leaves its wines behind.
[[ " $SCREENS " != *" first-run "* ]] || stop "SIM_SCREENS can't have 'first-run'. Use SIM_FLOWS=first-run, which installs the app afresh."
[[ " $SCREENS " != *" welcome "* && " $SCREENS " != *" welcome-offline "* ]] || stop "SIM_SCREENS can't have 'welcome'. Use SIM_FLOWS=guest-first-run, which has the server it needs."
for size in $TEXT_SIZES; do
  [ "$size" = default ] || grep -qx -- "$size" <<< "$(tr ' ' '\n' <<< "$KNOWN_SIZES")" \
    || stop "SIM_TEXT_SIZES: '$size' isn't a simulator text size. They are: $(tr '\n' ' ' <<< "$KNOWN_SIZES")"
done
# "default" leaves the size alone, so beside other sizes it would keep the one
# before it and be labelled "default".
if [[ " $(echo $TEXT_SIZES) " == *" default "* ]] && [ "$(wc -w <<< "$TEXT_SIZES")" -gt 1 ]; then
  stop "SIM_TEXT_SIZES: 'default' can't be listed beside other sizes. Use 'large', the iPhone's default."
fi
if [ -n "$RUNTIME" ] && ! [[ "$RUNTIME" =~ ^[0-9]+\.[0-9]+(\.[0-9]+)?$ ]]; then
  stop "SIM_RUNTIME takes an iOS version, such as 16.2, not '$RUNTIME'."
fi
case "$CONFIGURATION" in
  Debug | Release) ;;
  *) stop "SIM_CONFIGURATION is Debug or Release, not '$CONFIGURATION'." ;;
esac
if [ "$CONFIGURATION" = Release ] && [ -n "${SIM_STILLS:-}" ]; then
  stop "SIM_STILLS times the app's console lines, which a Release build doesn't print. Add SIM_CONFIGURATION=Debug."
fi
[ -n "$SCREENS$FLOWS" ] || stop "SIM_SCREENS=none needs SIM_FLOWS: there is nothing to check."

# Whether an iOS runtime of version $RUNTIME is installed and usable.
has_runtime() {
  xcrun simctl list runtimes -j | python3 -c '
import json, sys
want = sys.argv[1]
sys.exit(not any(r.get("isAvailable", True) and r.get("name", "").startswith("iOS")
                 and (r.get("version", "") + ".").startswith(want + ".")
                 for r in json.load(sys.stdin)["runtimes"]))' "$RUNTIME"
}

# Whether only the iPhone asked for will do: flows, text sizes and the sample
# screens are read as results for that phone, so no other one stands in. The
# older screens, "ocr" and "launch" may run on a substitute, which is named.
exact_device() {
  local screen
  [ -n "$FLOWS" ] && return 0
  [ "$TEXT_SIZES" != default ] && return 0
  for screen in $SCREENS; do
    case "$screen" in
      cellar | add | recap | toasts | ocr | ocr-plain | launch) ;;
      *) return 0 ;;
    esac
  done
  return 1
}

# Why a run that needs exactly the iPhone $1 stops without it.
no_exact_device() {
  local why="No simulator for '$1'${RUNTIME:+ on iOS $RUNTIME}, so nothing was checked. No other iPhone or iOS is used in its place for flows, text sizes or sample screens."
  [[ "$1" == *SE* ]] && [ -z "$RUNTIME" ] && why="$why iOS 27 has no iPhone SE simulator: add SIM_RUNTIME=26.5, which runs ios-sim-old."
  stop "$why"
}

# Prints the UDID of a simulator for the wanted name, creating one if needed;
# notes go to stderr. Empty output: nothing usable.
pick_device() {
  local exact=""
  exact_device && exact=1
  python3 - "$1" "$RUNTIME" "$exact" <<'PY'
import json, re, subprocess, sys

want, only, exact = sys.argv[1:]  # only: SIM_RUNTIME, the one iOS version to use
def simctl(*args):
    return json.loads(subprocess.run(["xcrun", "simctl", "list", *args, "-j"],
                                     check=True, capture_output=True, text=True).stdout)
def note(msg):
    print(msg, file=sys.stderr)

devices = simctl("devices", "available")["devices"]
def version(runtime_id):
    return [int(n) for n in re.findall(r"\d+", runtime_id.split("iOS")[-1])]
def wanted(numbers):
    asked = [int(n) for n in only.split(".") if n]
    return numbers[:len(asked)] == asked
ios = sorted((r for r in devices if "iOS" in r and wanted(version(r))), key=version)
def matches(name):
    # The first iPhone SE is narrower (320 points) than the two that followed.
    return want in name and ("SE" not in want or "1st" in want or ("1st generation" not in name and name != "iPhone SE"))
def generation(d):
    number = re.search(r"\((\d+)\w\w generation\)", d["name"])
    return int(number.group(1)) if number else 0

found = [d for r in ios for d in sorted(devices[r], key=generation) if matches(d["name"])]
if found:
    print(found[-1]["udid"])
    sys.exit()

runtimes = [r for r in simctl("runtimes")["runtimes"]
            if r.get("platform", "iOS") == "iOS" and "iOS" in r.get("name", "")
            and r.get("isAvailable", True)
            and wanted([int(n) for n in re.findall(r"\d+", r.get("version", "0"))])]
runtimes.sort(key=lambda r: [int(n) for n in re.findall(r"\d+", r.get("version", "0"))])
types = [t for t in simctl("devicetypes")["devicetypes"] if t["name"].startswith("iPhone")]
if not runtimes:
    note(f"No available iOS {only} runtime")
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

matching = [t for t in usable if matches(t["name"])]
if matching:
    # simctl doesn't list the types in order of age; the highest SE generation,
    # else the one listed last.
    create(sorted(matching, key=generation)[-1])

if exact:
    note(f"No simulator or usable device type for '{want}'")
    sys.exit()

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
