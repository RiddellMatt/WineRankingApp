"""Measures and transcribes the talking in a video.

Usage:
  python3 -I speech.py check <video> <outdir>
      How much of the video is speech, its language, and a rough transcript
      from the smallest model (seconds to run). Writes speech_check.txt.
  python3 -I speech.py transcribe <video> <outdir> [--model NAME]
      An accurate, timestamped transcript (default model: small.en for
      English, small otherwise). Writes transcript.txt.

Needs the folder printed by setup.sh as the first entry of REEL_PY, or run
setup.sh first: this script finds it at ~/.cache/reel-review/py by default.
Audio is decoded with ffmpeg, not PyAV, which is more robust across versions.
"""

import os
import subprocess
import sys
from collections import Counter

PY = os.environ.get("REEL_PY") or os.path.join(
    os.environ.get("REEL_TOOLS", os.path.expanduser("~/.cache/reel-review")), "py"
)
MODELS = os.path.join(os.path.dirname(PY), "models")
sys.path.insert(0, PY)

import numpy as np  # noqa: E402  (installed by setup.sh with faster-whisper)
from faster_whisper import WhisperModel  # noqa: E402
from faster_whisper.vad import VadOptions, get_speech_timestamps  # noqa: E402

RATE = 16000


def load_audio(video: str) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", video, "-vn", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(raw, np.float32)


def model(name: str) -> WhisperModel:
    return WhisperModel(name, device="cpu", compute_type="int8", download_root=MODELS)


def stamp(seconds: float) -> str:
    return f"{int(seconds // 60):02d}:{seconds % 60:04.1f}"


def check(video: str, outdir: str) -> None:
    audio = load_audio(video)
    duration = len(audio) / RATE
    if duration == 0:
        report = ["Duration: 0 s (no audio track)", "Verdict hint: nothing to transcribe."]
    else:
        spans = get_speech_timestamps(audio, VadOptions(min_silence_duration_ms=300))
        speech_s = sum(s["end"] - s["start"] for s in spans) / RATE
        # The voice detector also fires on sung lyrics and some music, so a rough
        # transcript is what really tells talking apart from a soundtrack.
        sample = audio[: RATE * 120]
        segments, info = model("tiny").transcribe(sample, beam_size=1, vad_filter=True)
        segments = list(segments)
        text = " ".join(s.text.strip() for s in segments).strip()
        words = text.split()
        counts = Counter(w.lower().strip(".,!?") for w in words)
        top_share = (counts.most_common(1)[0][1] / len(words)) if words else 0.0
        confidence = (sum(s.avg_logprob for s in segments) / len(segments)) if segments else float("-inf")
        sampled_s = min(duration, 120)
        report = [
            f"Duration: {duration:.1f} s",
            f"Speech detected: {speech_s:.1f} s ({speech_s / duration:.0%} of the video)",
            f"Language: {info.language} (p={info.language_probability:.2f})",
            f"Rough transcript: {len(words)} words in the first {sampled_s:.0f} s "
            f"({len(words) / max(sampled_s, 1) * 60:.0f} words a minute)",
            f"Model confidence (avg log prob, closer to 0 is better): {confidence:.2f}",
            f"Most repeated word share: {top_share:.0%} (high values suggest lyrics or noise)",
            "",
            "Rough transcript (smallest model; expect misheard jargon):",
            text or "(none)",
        ]
    os.makedirs(outdir, exist_ok=True)
    with open(os.path.join(outdir, "speech_check.txt"), "w") as f:
        f.write("\n".join(report) + "\n")
    print("\n".join(report))


def transcribe(video: str, outdir: str, name: str | None) -> None:
    audio = load_audio(video)
    if name is None:
        _, info = model("tiny").transcribe(audio[: RATE * 30], beam_size=1)
        name = "small.en" if info.language == "en" else "small"
    segments, _ = model(name).transcribe(audio, beam_size=5, vad_filter=True)
    lines = [f"[{stamp(s.start)} - {stamp(s.end)}] {s.text.strip()}" for s in segments]
    os.makedirs(outdir, exist_ok=True)
    with open(os.path.join(outdir, "transcript.txt"), "w") as f:
        f.write(f"Model: {name}\n\n" + "\n".join(lines) + "\n")
    print(f"Model: {name}")
    print("\n".join(lines) or "(no speech found)")


def main() -> None:
    args = sys.argv[1:]
    if len(args) < 3 or args[0] not in ("check", "transcribe"):
        sys.exit(__doc__)
    mode, video, outdir = args[:3]
    if mode == "check":
        check(video, outdir)
    else:
        name = args[args.index("--model") + 1] if "--model" in args else None
        transcribe(video, outdir, name)


if __name__ == "__main__":
    main()
