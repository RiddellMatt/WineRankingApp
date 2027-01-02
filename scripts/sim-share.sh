# Sourced by scripts/sim-screenshots.sh: the flows that share a file with the app (#940). A flow asks with
# comments at its top:
#   # files: <file> ...   from scripts/fixtures/share, put in the Files app (On My iPhone) before the flow
#   # share: yes          the flow opens Decanti with them: afterwards the app may keep no copy, and if the
#                         flow fails, what can still be learnt without Files' menus is (share_fallback)
# Runs on macOS's bash 3.2.

FILES_APP="com.apple.DocumentsApp"
SHARE_DIR="$PHOTOS_DIR/share"
PROVIDER=""  # Where the Files app keeps "On My iPhone".

# The folder behind "On My iPhone": the Files app's shared group. simctl is asked first; should it not
# list a system app's groups, the group is found by the name in its folder's own record.
find_provider() {
  local group="group.com.apple.FileProvider.LocalStorage" found record
  found=$(run_limited 60 xcrun simctl get_app_container "$UDID" "$FILES_APP" groups 2>/dev/null \
    | awk -v group="$group" '$1 == group { sub(/^[^ \t]+[ \t]+/, ""); print }') || found=""
  if [ -z "$found" ]; then
    for record in "${SIM_DEVICES_DIR:-$HOME/Library/Developer/CoreSimulator/Devices}/$UDID"/data/Containers/Shared/AppGroup/*/.com.apple.mobile_container_manager.metadata.plist; do
      if grep -qaF "$group" "$record" 2>/dev/null; then found=$(dirname "$record"); break; fi
    done
  fi
  PROVIDER="$found"
  [ -n "$PROVIDER" ]
}

# Puts the fixtures $* in "On My iPhone", in place of any from the flow before. Sets PROBLEM.
add_files() {
  local file
  # Its folders are made when it first runs.
  run_limited 60 xcrun simctl launch "$UDID" "$FILES_APP" > /dev/null 2>&1 || true
  # A simulator that has just booted can take a while over it.
  for _ in 1 2 3; do
    sleep 5
    if find_provider; then break; fi
  done
  if [ -z "$PROVIDER" ]; then
    PROBLEM="the Files app's folder wasn't found on this simulator, so there is no file to share"
    return 1
  fi
  xcrun simctl terminate "$UDID" "$FILES_APP" > /dev/null 2>&1 || true
  mkdir -p "$PROVIDER/File Provider Storage"
  rm -f "$PROVIDER/File Provider Storage"/shared-*
  for file in $*; do
    if ! cp "$SHARE_DIR/$file" "$PROVIDER/File Provider Storage/$file"; then
      PROBLEM="$file couldn't be put in the Files app"
      return 1
    fi
  done
}

# Every copy of a shared file the app still has, wherever it is.
shared_copies() {
  find "$DATA" -type f \( -path '*Inbox/*' -o -name 'shared-*' \) 2>/dev/null
}

# One line, and a FAIL, unless the app kept no copy. $1 names the flow. Only means something beside the
# app's own lines that the files arrived.
no_copies() {
  local left
  if [ -z "$DATA" ]; then
    left="the app's data container wasn't found"
  else
    sleep 1
    left=$(shared_copies | sed "s|^$DATA/||" | tr '\n' ' ')
  fi
  if [ -z "$left" ]; then
    echo "DECANTI_SHARE_INBOX PASS name=$1" | tee -a "$FLOW_LOG"
    return 0
  fi
  echo "DECANTI_SHARE_INBOX FAIL name=$1: $left" | tee -a "$FLOW_LOG"
  PROBLEM="${PROBLEM:+$PROBLEM; }the app kept a copy: $left"
  return 1
}

# After the first failed share flow of a run, so the build still teaches something. None of it makes the flow pass.
#   1. Whether "simctl openurl" with a file reaches the app, without any menu.
#   2. For each file, what the app does with a copy in its Inbox, told of by a stand-in for iOS
#      (src/screenshot/startCellar.ts): the real file plugin, the import and the deleting.
SHARE_FELL_BACK=""  # Once is enough: the next flow would learn the same.
share_fallback() {  # $1 flow, $2 its files
  local file type said url
  [ -n "$DATA" ] && [ -z "$SHARE_FELL_BACK" ] || return 0
  SHARE_FELL_BACK=1
  set -- "$1" $2
  local flow="$1"
  shift
  PROBLEM=""
  if [ -n "$PROVIDER" ] && open_app cellar && wait_for '^DECANTI_SCREEN opened=cellar$' "$OPEN_WAIT"; then
    type="${1##*.}"
    url=$(python3 -c 'import pathlib, sys; print(pathlib.Path(sys.argv[1]).as_uri())' "$PROVIDER/File Provider Storage/$1")
    said=$(run_limited 60 xcrun simctl openurl "$UDID" "$url" 2>&1 | tr '\n' ' ') || true
    if wait_for "^DECANTI_LAYOUT PASS check=shared-$type:" 8; then
      echo "DECANTI_SHARE_OPENURL PASS name=$flow type=$type"
    else
      echo "DECANTI_SHARE_OPENURL FAIL name=$flow type=$type: the import didn't open. $said"
    fi | tee -a "$FLOW_LOG"
    xcrun simctl io "$UDID" screenshot "$OUT/$NAME-$flow-openurl.png" || true
  fi
  for file in "$@"; do
    type="${file##*.}"
    said=FAIL
    xcrun simctl terminate "$UDID" "$BUNDLE_ID" > /dev/null 2>&1 || true
    mkdir -p "$DATA/Documents/Inbox"
    find "$DATA/Documents/Inbox" -type f -delete
    cp "$SHARE_DIR/$file" "$DATA/Documents/Inbox/$file"
    printf 'file://%s' "$DATA/Documents/Inbox/$file" > "$DATA/Documents/screenshot-share.txt"
    if open_app cellar && wait_for "^DECANTI_LAYOUT PASS check=shared-$type:sheet-1 " "$OPEN_WAIT"; then
      sleep 1
      [ -n "$(shared_copies)" ] || said=PASS
    fi
    echo "DECANTI_SHARE_STANDIN $said name=$flow type=$type" | tee -a "$FLOW_LOG"
    evidence > "$OUT/$NAME-$flow-standin-$type.log"
    xcrun simctl io "$UDID" screenshot "$OUT/$NAME-$flow-standin-$type.png" || true
    keep_console "$NAME-$flow-standin-$type"
    rm -f "$DATA/Documents/screenshot-share.txt"
  done
}
