#!/usr/bin/env bash
# Downloads a public reel (or copies a local video) into OUTDIR as reel.mp4, and
# writes caption.txt (account, caption, length, link).
#
# Usage: fetch_reel.sh <instagram-url | path-to-video> <outdir>
#
# Tries three times before giving up:
#   1. a normal logged-out download;
#   2. a hard refresh: clear the downloader's cache, update it to the latest
#      release (Instagram changes often break older versions), wait, retry;
#   3. the post's other address form (/p/<id>/).
# Exit codes: 0 downloaded, 3 every attempt failed (ask for the video file),
# 1 bad arguments or missing tools.
set -uo pipefail

SRC="${1:-}"; OUT="${2:-}"
[[ -n "$SRC" && -n "$OUT" ]] || { echo "usage: fetch_reel.sh <url|file> <outdir>" >&2; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"

write_caption() {  # $1 = info.json or empty
  local length
  length="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/reel.mp4" 2>/dev/null || true)"
  python3 -I - "$1" "$OUT/caption.txt" "$SRC" "$length" <<'PY'
import json, sys
info_path, out, src, measured = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
d = {}
if info_path:
    try:
        d = json.load(open(info_path))
    except Exception:
        d = {}
lines = [
    f"Source: {src}",
    f"Account: {d.get('channel') or d.get('uploader_id') or 'unknown'} ({d.get('uploader') or 'unknown'})",
    f"Length: {float(d.get('duration') or measured or 0):.1f} s",
    f"Posted: {d.get('upload_date') or 'unknown'}",
    "",
    "Caption:",
    (d.get('description') or '(none)').strip(),
]
open(out, "w").write("\n".join(lines) + "\n")
PY
}

# A local file (an upload): copy it and stop.
if [[ -f "$SRC" ]]; then
  cp "$SRC" "$OUT/reel.mp4"
  write_caption ""
  echo "OK copied local file to $OUT/reel.mp4"
  exit 0
fi

PY="$("$HERE/setup.sh")" || exit 1
ytdlp() { python3 -I -c 'import sys; sys.path.insert(0, sys.argv.pop(1)); from yt_dlp import main; main()' "$PY" "$@"; }

# Canonical address: drop tracking parameters such as ?igsh= or ?dmpr=.
ID="$(printf '%s' "$SRC" | sed -nE 's#.*instagram\.com/(reels?|p|tv)/([A-Za-z0-9_-]+).*#\2#p')"
if [[ -n "$ID" ]]; then
  URL="https://www.instagram.com/reel/$ID/"
  ALT="https://www.instagram.com/p/$ID/"
else
  URL="$SRC"; ALT="$SRC"
fi

LOG="$OUT/fetch.log"; : > "$LOG"
attempt() {  # $1 label, $2 url
  echo "== attempt: $1" >> "$LOG"
  rm -f "$OUT"/reel.* 2>/dev/null
  ytdlp --no-playlist --no-progress --write-info-json --merge-output-format mp4 \
        -o "$OUT/reel.%(ext)s" "$2" >> "$LOG" 2>&1
  [[ -s "$OUT/reel.mp4" ]]
}

ok=""
if attempt "normal" "$URL"; then ok="normal"
else
  echo "Attempt 1 failed; hard refresh (clear cache, update downloader) and retry." >&2
  ytdlp --rm-cache-dir >> "$LOG" 2>&1 || true
  PY="$("$HERE/setup.sh" --upgrade)" || true
  sleep 5
  if attempt "hard refresh" "$URL"; then ok="hard refresh"
  else
    echo "Attempt 2 failed; trying the post's /p/ address." >&2
    sleep 10
    if attempt "alternate address" "$ALT"; then ok="alternate address"; fi
  fi
fi

if [[ -z "$ok" ]]; then
  echo "FAILED after 3 attempts. Last errors:" >&2
  grep -iE "error|login|private|unavailable|rate" "$LOG" | cut -c1-200 | sort -u | tail -3 >&2
  exit 3
fi

write_caption "$OUT/reel.info.json"
rm -f "$OUT/reel.info.json"   # large and holds signed media links; caption.txt has what's needed
echo "OK downloaded on attempt: $ok -> $OUT/reel.mp4"
