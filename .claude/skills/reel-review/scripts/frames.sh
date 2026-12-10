#!/usr/bin/env bash
# Lays a video's frames out on contact sheets (4 x 2 per sheet), each frame
# stamped with its time, so the whole reel can be read in a few images.
#
# Usage: frames.sh <video> <outdir> [start_seconds end_seconds]
#   Without a range: about 24 frames across the whole video.
#   With a range: about 16 frames inside it, to step through a fast moment.
# Prints the sheet paths.
set -euo pipefail

VIDEO="$1"; OUT="$2"; START="${3:-}"; END="${4:-}"
mkdir -p "$OUT"

DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$VIDEO")"
if [[ -n "$START" && -n "$END" ]]; then
  SPAN="$(python3 -I -c "print(max(0.5, float('$END') - float('$START')))")"
  COUNT=16; PREFIX="zoom_${START}-${END}_"; RANGE=(-ss "$START" -to "$END")
else
  SPAN="$DUR"; COUNT=24; PREFIX="sheet_"; RANGE=()
fi
STEP="$(python3 -I -c "print(max(0.25, float('$SPAN') / $COUNT))")"

FONT="$(fc-match -f '%{file}' 'DejaVu Sans:bold' 2>/dev/null || true)"
STAMP=""
if [[ -n "$FONT" && -f "$FONT" ]]; then
  STAMP=",drawtext=fontfile='$FONT':text='%{pts\\:hms}':x=8:y=8:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=6"
fi

rm -f "$OUT/${PREFIX}"*.jpg
# -copyts keeps the original timeline, so stamps on a zoomed range show real times.
ffmpeg -loglevel error ${RANGE[@]+"${RANGE[@]}"} -copyts -i "$VIDEO" \
  -vf "fps=1/${STEP},scale=360:-2${STAMP},tile=4x2:padding=6:margin=6:color=white" \
  -q:v 3 "$OUT/${PREFIX}%02d.jpg"

printf 'Video length: %.1f s, one frame every %.2f s\n' "$DUR" "$STEP"
ls -1 "$OUT/${PREFIX}"*.jpg
