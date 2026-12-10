#!/usr/bin/env bash
# Installs the tools reel-review needs into a private folder (not the project).
# Usage: setup.sh [--upgrade]
# Prints the folder to put on PYTHONPATH. Safe to run more than once.
set -euo pipefail

TOOLS="${REEL_TOOLS:-$HOME/.cache/reel-review}"
PY="$TOOLS/py"
mkdir -p "$PY"

command -v ffmpeg >/dev/null || { echo "ffmpeg is not installed; try: apt-get install -y ffmpeg" >&2; exit 1; }

if [[ "${1:-}" == "--upgrade" ]]; then
  pip install -q --upgrade --target "$PY" yt-dlp 2>&1 | grep -v "Running pip as the 'root'" >&2 || true
elif [[ ! -d "$PY/yt_dlp" || ! -d "$PY/faster_whisper" ]]; then
  pip install -q --target "$PY" yt-dlp faster-whisper 2>&1 | grep -v "Running pip as the 'root'" >&2 || true
fi

[[ -d "$PY/yt_dlp" ]] || { echo "yt-dlp failed to install" >&2; exit 1; }
echo "$PY"
