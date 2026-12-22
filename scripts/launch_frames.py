#!/usr/bin/env python3
"""Check a recorded cold launch frame by frame (#481).

Usage: python3 scripts/launch_frames.py <device>-<light|dark>-launch.mp4 [--points 375] [--out DIR]

The video comes from ios-sim-screens with SIM_SCREENS=launch. From the first
frame the app fills the screen to the last one before the launch overlay fades
(the last showing the wordmark, anywhere and at any size, at full strength),
every frame must have:
  - the appearance's background (white in light, #12080c in dark);
  - no band of another colour anywhere, the status bar and bottom included;
  - the wordmark, at the size (2%) and position (2 pt) the launch screen
    storyboard gives it for --points, without moving between frames by more, and
    at least 90% of its full strength (no partial fade or blink);
  - dark status bar text in light, light text in dark.
After that, no frame may be all dark in light, or all white or all black in
dark. Prints each stretch of like frames and a PROBLEM line for each fault, with
the offending frame saved as a picture (in --out, or <video>-frames/). The last
line is LAUNCH_FRAMES PASS or LAUNCH_FRAMES FAIL; the exit status is 1 on FAIL.

It can't judge, so look at the video too:
  - anything before the app first fills the screen: the home screen and the zoom
    from the icon, including a flash that doesn't reach both side edges;
  - once the overlay starts to fade, anything but those all-one-colour frames: a
    band, a tint, a jump, a blank of the right colour, or whether the first
    screen ever arrives;
  - frames just before the wordmark reaches its place, each under 10% smaller
    than the next, which read as the end of the zoom;
  - a wordmark that weakens or vanishes and never comes back before the first
    screen, which reads as the overlay's own fade;
  - bands under 4 pixel rows, or that stop short of the sides outside the status
    bar and bottom strips; colours within 12 of 255; smaller changes in size,
    position or strength than those above; the status bar text beyond whether
    it is light or dark;
  - anything the recorder didn't capture.

--out also saves the first frame of each stretch. --points is the simulator's
width in points (375 for an iPhone SE, 390 for an iPhone 16e), to turn pixels
into points; the wordmark's expected place depends on it. The storyboard and
the wordmark's picture are read from this repo. Needs ffmpeg, numpy and Pillow.
"""

import argparse
import functools
import os
import re
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

IOS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "ios", "App", "App")
STORYBOARD = os.path.join(IOS, "Base.lproj", "LaunchScreen.storyboard")
# Both appearances' wordmarks have the same shape, so one does for finding it.
WORDMARK = os.path.join(IOS, "Assets.xcassets", "LaunchWordmark.imageset", "launch-wordmark-light@3x.png")
SHAPE = (96, 40)  # the size two wordmark outlines are compared at
SHAPE_TOLERANCE = 0.12  # mean difference; another screen is far above it
BACKGROUND = {"light": (255, 255, 255), "dark": (18, 8, 12)}
COLOR_TOLERANCE = 12  # h264 shifts flat colours a little
INK = 60  # how far from the background counts as wordmark or text
STATUS_BAR = 0.075  # share of the height; its text is above this on every iPhone
HOME_INDICATOR = 0.95
BAND_ROWS = 4  # fewer off-colour rows than this are taken for video noise
FULL_STRENGTH = 0.9  # share of the wordmark's full contrast; less is a fade
FLAT = 0.9  # share of dark or white pixels that makes a whole frame that colour


def outline(ink: np.ndarray) -> np.ndarray:
    """The ink inside a box, at one common size, so that shapes can be compared."""
    picture = Image.fromarray(ink.astype(np.uint8) * 255).resize(SHAPE, Image.BOX)
    return np.asarray(picture, dtype=float) / 255


@functools.lru_cache(maxsize=None)
def launch_wordmark(width: int, height: int, point: float) -> tuple:
    """(box, outline) of the wordmark as the launch screen draws it on a screen of
    this size: centred, at the storyboard's share of the width, up to its cap."""
    with open(STORYBOARD, encoding="utf-8") as file:
        board = file.read()
    share = float(re.search(r'firstAttribute="width" secondItem="[^"]+" secondAttribute="width" multiplier="([\d.]+)"', board)[1])
    cap = float(re.search(r'firstAttribute="width" relation="lessThanOrEqual" constant="(\d+)"', board)[1])
    picture = Image.open(WORDMARK).convert("RGBA")
    wide = min(share * width, cap * point)
    tall = wide * picture.height / picture.width
    screen = Image.new("RGBA", (width, height), (255, 255, 255, 255))
    screen.alpha_composite(picture.resize((round(wide), round(tall)), Image.LANCZOS),
                           (round((width - wide) / 2), round((height - tall) / 2)))
    ink = np.abs(np.asarray(screen.convert("RGB"), dtype=int) - 255).max(axis=2) > INK
    rows, cols = np.flatnonzero(ink.sum(axis=1) > 1), np.flatnonzero(ink.sum(axis=0) > 1)
    box = (cols[0], rows[0], cols[-1] + 1, rows[-1] + 1)
    return box, outline(ink[box[1] : box[3], box[0] : box[2]])


def look(pixels: np.ndarray, point: float) -> dict:
    """What one frame shows: background, wordmark, row colours and status bar text."""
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
    # Is it the wordmark? Looked for where the ink is (at any size or place), then
    # where it belongs (something else may be on the screen too).
    place, shape = launch_wordmark(width, height, point)
    mark, strength = None, 0.0
    for there in (box, place):
        if there is None:
            continue
        x0, y0, x1, y1 = there
        contrast = np.abs(pixels[y0:y1, x0:x1].astype(int) - background).max(axis=2)
        if np.abs(outline(contrast > INK) - shape).mean() <= SHAPE_TOLERANCE:
            mark, strength = there, float(contrast.mean())
            break
    # Each row's colour, from the side edges; in the status bar and bottom strips
    # from the whole row, since icons there can reach close to the sides.
    side = max(2, width // 100)
    lines = np.median(np.concatenate([pixels[:, :side], pixels[:, -side:]], axis=1), axis=1)
    lines[:top] = np.median(pixels[:top], axis=1)
    lines[bottom:] = np.median(pixels[bottom:], axis=1)
    lightness = pixels.mean(axis=2)
    return {
        "full": full, "background": tuple(int(c) for c in background), "box": box, "text": text,
        "mark": mark, "place": place,
        "strength": strength, "rows": lines,
        "dark": float((lightness < 80).mean()), "white": float((lightness > 175).mean()),
        "black": float((pixels.max(axis=2) <= 8).mean()),
    }


def same_box(a, b, point: float) -> bool:
    if a is None or b is None:
        return a is b
    wide = abs((a[2] - a[0]) - (b[2] - b[0])) <= 0.02 * (b[2] - b[0])
    return wide and all(abs((a[i] + a[i + 2]) - (b[i] + b[i + 2])) / 2 <= 2 * point for i in (0, 1))


def off_colour(colour, appearance: str) -> bool:
    return max(abs(a - b) for a, b in zip(colour, BACKGROUND[appearance])) > COLOR_TOLERANCE


def band(frame: dict, appearance: str):
    """Text naming the rows that aren't the appearance's background, or None."""
    lines = frame["rows"]
    off = np.flatnonzero(np.abs(lines - BACKGROUND[appearance]).max(axis=1) > COLOR_TOLERANCE)
    if len(off) < BAND_ROWS:
        return None
    height = len(lines)
    places = [
        place
        for place, there in (
            ("at the top (status bar)", off < height * STATUS_BAR),
            ("in the middle", (off >= height * STATUS_BAR) & (off < height * HOME_INDICATOR)),
            ("at the bottom", off >= height * HOME_INDICATOR),
        )
        if there.sum() >= BAND_ROWS
    ] or ["across the screen"]
    colour = tuple(int(c) for c in np.median(lines[off], axis=0))
    return f"a band of another colour {' and '.join(places)}: {len(off)} rows between {off[0]} and {off[-1]}, rgb{colour}"


def flat_fault(frame: dict, appearance: str):
    """Text for a frame that is all one wrong colour, or None."""
    if appearance == "light":
        return "the whole frame is dark" if frame["dark"] >= FLAT else None
    if frame["white"] >= FLAT:
        return "the whole frame is white"
    return "the whole frame is black" if frame["black"] >= 0.99 else None


def judge(frames: list, appearance: str, point: float) -> tuple:
    """(first, last, problems) for the frames of the launch; problems are (index, text)."""
    start = next((i for i, f in enumerate(frames) if f["full"]), None)
    marks = [i for i, f in enumerate(frames) if f["full"] and f["mark"]]
    if not marks:
        return None, None, [(0, "the app never filled the screen with the wordmark on a flat colour")]
    # Where the wordmark belongs comes from the launch screen's layout, never from
    # what the recording shows most: the recorder writes a frame only when the
    # screen changes, so the first screen can far outnumber the launch.
    place = frames[marks[0]]["place"]
    in_place = [i for i in marks if same_box(frames[i]["box"], place, point)]
    # The frame closest to the layout, which the others must not move from.
    rest = min((frames[i]["box"] for i in in_place), default=place,
               key=lambda box: sum(abs(a - b) for a, b in zip(box, place)))
    # Its full strength: the strongest it gets there on the right background.
    candidates = in_place or marks
    strengths = [frames[i]["strength"] for i in candidates if not off_colour(frames[i]["background"], appearance)]
    strength = max(strengths or [frames[i]["strength"] for i in candidates])
    # The launch ends where the wordmark, in place or not, is last at full
    # strength: after that is the overlay's own fade and the first screen.
    end = max((i for i in marks if frames[i]["strength"] >= FULL_STRENGTH * strength), default=marks[-1])
    # The last moments of the zoom from the icon: nearly full, still growing.
    while start < end and frames[start]["box"] and frames[start + 1]["box"]:
        now, after = (f["box"][2] - f["box"][0] for f in frames[start : start + 2])
        if same_box(frames[start]["box"], place, point) or not after > now * 1.002 or after > now * 1.1:
            break
        start += 1

    problems = []
    for i in range(start, end + 1):
        frame = frames[i]
        if off_colour(frame["background"], appearance):
            problems.append((i, f"background is rgb{frame['background']}"))
        elif fault := band(frame, appearance):
            problems.append((i, fault))
        if not frame["box"]:
            problems.append((i, "no wordmark"))
        elif not (same_box(frame["box"], place, point) and same_box(frame["box"], rest, point)):
            wanted = rest if same_box(frame["box"], place, point) else place
            problems.append((i, f"wordmark at {tuple(int(v) for v in frame['box'])}, not {tuple(int(v) for v in wanted)}"))
        elif frame["strength"] < FULL_STRENGTH * strength:
            problems.append((i, f"wordmark is faded, to {frame['strength'] / strength:.0%} of its full strength"))
        if frame["text"] != ("dark" if appearance == "light" else "light"):
            problems.append((i, f"status bar text is {frame['text']}"))
    for i in range(end + 1, len(frames)):
        if fault := flat_fault(frames[i], appearance):
            problems.append((i, f"{fault}, after the launch"))
    return start, end, problems


def read_video(path: str, folder: str) -> list:
    """(seconds, png path) for every frame, without adding or dropping any."""
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", path, "-vf", "showinfo", "-fps_mode", "passthrough", os.path.join(folder, "%05d.png")],
        capture_output=True, text=True)
    if result.returncode:
        print(result.stderr[-2000:], file=sys.stderr)
        return []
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
            frames.append(look(pixels, point))
        start, end, problems = judge(frames, appearance, point)

        previous = None
        stem = os.path.splitext(name)[0]
        out = args.out or os.path.splitext(args.video)[0] + "-frames"
        saved = {}

        def save(i: int) -> str:
            if i not in saved:
                os.makedirs(out, exist_ok=True)
                saved[i] = os.path.join(out, f"{stem}-{i + 1:05d}.png")
                Image.open(video[i][1]).save(saved[i])
            return saved[i]

        for i, frame in enumerate(frames):
            state = (frame["full"], frame["background"], frame["text"], frame["box"] and tuple(round(v / point) for v in frame["box"]))
            if state != previous:
                where = "" if start is None else " <- launch starts" if i == start else ""
                print(f"{video[i][0]:7.3f}s frame {i + 1}: {'app' if state[0] else 'not full screen'} rgb{state[1]} text={state[2]} wordmark={state[3]}{where}")
                if args.out:
                    save(i)
            previous = state

        for i, problem in problems:
            where = f"frame {i + 1} ({video[i][0]:.3f}s): " if video else ""
            picture = f" [{save(i)}]" if video else ""
            print(f"PROBLEM {where}{problem}{picture}")

    if start is not None:
        print(f"Launch: frames {start + 1} to {end + 1}, {video[start][0]:.3f}s to {video[end][0]:.3f}s ({appearance})")
    print("LAUNCH_FRAMES " + ("FAIL" if problems else "PASS"))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
