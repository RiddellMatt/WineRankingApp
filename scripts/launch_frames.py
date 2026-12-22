#!/usr/bin/env python3
"""Check a recorded cold launch frame by frame (#481).

Usage: python3 scripts/launch_frames.py <device>-<light|dark>-launch.mp4 [--points 375] [--out DIR]

The video comes from ios-sim-screens with SIM_SCREENS=launch. From the first
frame the app fills the screen to the last one before the launch overlay fades,
every frame must have:
  - the appearance's background (white in light, #12080c in dark);
  - the wordmark, at the size (2%) and position (2 pt) it ends on;
  - dark status bar text in light, light text in dark.
Prints each stretch of like frames and PASS or FAIL. Look at the frames too:
--out saves the first frame of each stretch.

--points is the simulator's width in points (375 for an iPhone SE, 390 for an
iPhone 16e), to turn pixels into points. Needs ffmpeg, numpy and Pillow.
"""

import argparse
import os
import re
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

BACKGROUND = {"light": (255, 255, 255), "dark": (18, 8, 12)}
COLOR_TOLERANCE = 12  # h264 shifts flat colours a little
INK = 60  # how far from the background counts as wordmark or text
STATUS_BAR = 0.075  # share of the height; its text is above this on every iPhone
HOME_INDICATOR = 0.95


def look(pixels: np.ndarray) -> dict:
    """What one frame shows: background, wordmark box and status bar text."""
    height, width, _ = pixels.shape
    top, bottom = int(height * STATUS_BAR), int(height * HOME_INDICATOR)
    body = pixels[top:bottom].astype(int)
    # The app fills the screen once both side edges are one flat colour.
    edges = np.concatenate([body[:, : max(2, width // 100)], body[:, -max(2, width // 100):]]).reshape(-1, 3)
    background = np.median(edges, axis=0)
    full = (np.abs(edges - background).max(axis=1) <= COLOR_TOLERANCE).mean() > 0.995
    ink = np.abs(body - background).max(axis=2) > INK
    rows, cols = np.flatnonzero(ink.sum(axis=1) > 1), np.flatnonzero(ink.sum(axis=0) > 1)
    box = (cols[0], rows[0] + top, cols[-1] + 1, rows[-1] + 1 + top) if len(rows) and len(cols) else None
    light = pixels[:top].astype(int).mean(axis=2) - background.mean()
    dark_text, light_text = int((light < -INK).sum()), int((light > INK).sum())
    text = "none" if max(dark_text, light_text) < 20 else "dark" if dark_text > light_text else "light"
    return {"full": full, "background": tuple(int(c) for c in background), "box": box, "text": text}


def same_box(a, b, point: float) -> bool:
    if a is None or b is None:
        return a is b
    wide = abs((a[2] - a[0]) - (b[2] - b[0])) <= 0.02 * (b[2] - b[0])
    return wide and all(abs((a[i] + a[i + 2]) - (b[i] + b[i + 2])) / 2 <= 2 * point for i in (0, 1))


def judge(frames: list, appearance: str, point: float) -> tuple:
    """(first, last, problems) for the frames of the launch; problems are (index, text)."""
    boxes = [f["box"] for f in frames if f["full"] and f["box"]]
    start = next((i for i, f in enumerate(frames) if f["full"]), None)
    if start is None or not boxes:
        return None, None, [(0, "the app never filled the screen with a wordmark on a flat colour")]
    # The wordmark's resting place is the one the most frames agree on.
    rest = max(set(boxes), key=lambda box: sum(same_box(other, box, point) for other in boxes))
    end = max(i for i, f in enumerate(frames) if f["full"] and same_box(f["box"], rest, point))
    # The last moments of the zoom from the icon: nearly full, still growing.
    while start < end and frames[start]["box"] and frames[start + 1]["box"]:
        now, after = (f["box"][2] - f["box"][0] for f in frames[start : start + 2])
        if same_box(frames[start]["box"], rest, point) or not after > now * 1.002 or after > now * 1.1:
            break
        start += 1

    problems = []
    for i in range(start, end + 1):
        frame = frames[i]
        off = max(abs(a - b) for a, b in zip(frame["background"], BACKGROUND[appearance]))
        if off > COLOR_TOLERANCE:
            problems.append((i, f"background is rgb{frame['background']}"))
        if not frame["box"]:
            problems.append((i, "no wordmark"))
        elif not same_box(frame["box"], rest, point):
            problems.append((i, f"wordmark at {frame['box']}, not {rest}"))
        if frame["text"] != ("dark" if appearance == "light" else "light"):
            problems.append((i, f"status bar text is {frame['text']}"))
    return start, end, problems


def read_video(path: str, folder: str) -> list:
    """(seconds, png path) for every frame, without adding or dropping any."""
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", path, "-vf", "showinfo", "-fps_mode", "passthrough", os.path.join(folder, "%05d.png")],
        capture_output=True, text=True)
    if result.returncode:
        sys.exit(result.stderr[-2000:])
    times = [float(t) for t in re.findall(r"pts_time:([\d.]+)", result.stderr)]
    files = sorted(os.path.join(folder, name) for name in os.listdir(folder))
    return list(zip(times, files))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("video")
    parser.add_argument("--appearance", choices=BACKGROUND, help="default: from the file name")
    parser.add_argument("--points", type=float, default=375)
    parser.add_argument("--out")
    args = parser.parse_args()
    name = os.path.basename(args.video)
    appearance = args.appearance or next((a for a in BACKGROUND if f"-{a}-" in name), None)
    if not appearance:
        parser.error("--appearance is needed: the file name doesn't say")

    with tempfile.TemporaryDirectory() as folder:
        video = read_video(args.video, folder)
        frames, point = [], 1.0
        for _, path in video:
            pixels = np.asarray(Image.open(path).convert("RGB"))
            point = pixels.shape[1] / args.points
            frames.append(look(pixels))
        start, end, problems = judge(frames, appearance, point)

        previous = None
        for i, frame in enumerate(frames):
            state = (frame["full"], frame["background"], frame["text"], frame["box"] and tuple(round(v / point) for v in frame["box"]))
            if state != previous:
                where = "" if start is None else " <- launch starts" if i == start else ""
                print(f"{video[i][0]:7.3f}s frame {i + 1}: {'app' if state[0] else 'not full screen'} rgb{state[1]} text={state[2]} wordmark={state[3]}{where}")
            if args.out and (state != previous):
                os.makedirs(args.out, exist_ok=True)
                Image.open(video[i][1]).save(os.path.join(args.out, f"{os.path.splitext(name)[0]}-{i + 1:05d}.png"))
            previous = state

    for i, problem in problems:
        print(f"PROBLEM frame {i + 1} ({video[i][0] if video else 0:.3f}s): {problem}")
    if start is not None:
        print(f"Launch: frames {start + 1} to {end + 1}, {video[start][0]:.3f}s to {video[end][0]:.3f}s ({appearance})")
    print("LAUNCH_FRAMES " + ("FAIL" if problems else "PASS") + f" {name}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
