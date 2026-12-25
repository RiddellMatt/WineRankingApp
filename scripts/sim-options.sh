# Sourced by scripts/sim-prepare.sh and scripts/sim-screenshots.sh: reads the
# options of the "iOS simulator screenshots" workflow and stops at a mistake
# before any minutes are spent on it. What each one does: mobile/CODEMAGIC_SETUP.md, section 7.
# Runs on macOS's bash 3.2.

FLOWS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../mobile/flows" && pwd)"
MAESTRO_DIR="${MAESTRO_DIR:-${CM_BUILD_DIR:-$PWD}/build/maestro}"
FLOWS="${SIM_FLOWS:-}"
TEXT_SIZES="${SIM_TEXT_SIZES:-default}"  # "default" leaves the simulator's size alone
RUNTIME="${SIM_RUNTIME:-}"
SCREENS="${SIM_SCREENS:-cellar add recap toasts}"
[ "$SCREENS" = none ] && SCREENS=""

KNOWN_SIZES="extra-small small medium large extra-large extra-extra-large extra-extra-extra-large
accessibility-medium accessibility-large accessibility-extra-large accessibility-extra-extra-large
accessibility-extra-extra-extra-large"

stop() {
  echo "$1" >&2
  exit 1
}

for flow in $FLOWS; do
  [ -f "$FLOWS_DIR/$flow.yaml" ] || stop "SIM_FLOWS: there is no flow '$flow'. The flows are: $(cd "$FLOWS_DIR" && ls -- *.yaml | sed 's/\.yaml$//' | tr '\n' ' ')"
done
for size in $TEXT_SIZES; do
  [ "$size" = default ] || grep -qx -- "$size" <<< "$(tr ' ' '\n' <<< "$KNOWN_SIZES")" \
    || stop "SIM_TEXT_SIZES: '$size' isn't a simulator text size. They are: $(tr '\n' ' ' <<< "$KNOWN_SIZES")"
done
if [ -n "$RUNTIME" ] && ! [[ "$RUNTIME" =~ ^[0-9]+\.[0-9]+(\.[0-9]+)?$ ]]; then
  stop "SIM_RUNTIME takes an iOS version, such as 16.2, not '$RUNTIME'."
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
