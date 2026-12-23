#!/usr/bin/env python3
"""Check a recorded cold launch frame by frame (#481).

Usage: python3 scripts/launch_frames.py <device>-<light|dark>-launch.mp4 [--points 375] [--out DIR]

The video comes from ios-sim-screens with SIM_SCREENS=launch. From the first
frame after the zoom from the icon (the first with no home screen at a side
edge; with no zoom, the first the app fills) to the last one before the launch
overlay fades (the last showing the wordmark, anywhere and at any size, at full
strength), every frame must have:
  - the appearance's background (white in light, #12080c in dark);
  - no band of another colour anywhere, the status bar and bottom included;
  - the wordmark, at the size (2%) and position (2 pt) the launch screen
    storyboard gives it for --points, without moving between frames by more, and
    at least 90% of its full strength (no partial fade or blink);
  - dark status bar text in light, light text in dark.
After that, no frame may be all dark in light, or all white or all black in
dark.

The zoom is the unbroken run of frames, from the first in which the middle of
the screen has changed from the home screen's, in which the home screen shows at
a side edge: pixels that are neither the colour in the middle of the screen nor
brighter than the recording's first frame (the home screen, which iOS dims),
either down most of that edge or as a sliver under 5% of the width on 8 rows or
more (the last of the zoom). A band runs right across, so it is neither. The
LAUNCH_ZOOM line reports the card in those frames: in the ones where it is at
least 60% of the screen wide, it must be the appearance's background (so not
black), and the wordmark must show in at least one. If frames come before the launch and no
zoom can be told among them, that fails too: a black card on a black wallpaper
looks like that.

Frames are judged in the order the file stores them, all of them. The recorder
can give two frames one time, at which ffmpeg's own guess runs backwards, so the
times printed are each frame's own, and a TIMES line says if any does not move
on. Prints each stretch of like frames and a PROBLEM line for each fault, with
the offending frame saved as a picture (in --out, or <video>-frames/). The last
line is LAUNCH_FRAMES PASS or LAUNCH_FRAMES FAIL; the exit status is 1 on FAIL.

It can't judge, so look at the video too:
  - the home screen and the zoom from the icon, beyond the LAUNCH_ZOOM line
    (which is about the card: not a flash of another colour outside it);
  - a launch screen that leaves a strip at a side edge, dark enough to pass for
    the home screen, which reads as more of the zoom;
  - once the overlay starts to fade, anything but those all-one-colour frames: a
    band, a tint, a jump, a blank of the right colour, or whether the first
    screen ever arrives;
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
SLIVER = 0.05  # home screen this narrow at a side is the end of the zoom
SLIVER_ROWS = 8
LARGE = 0.6  # a zoom card this wide, as a share of the screen, can be judged
ZOOM_SHAPE_TOLERANCE = 0.18  # the card is scaled and tilted, so looser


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


def look_card(pixels: np.ndarray, colour: np.ndarray, point: float) -> tuple:
    """(width as a share of the screen, wordmark seen) of the card of this colour."""
    height, width, _ = pixels.shape
    away = np.abs(pixels.astype(int) - colour).max(axis=2)
    card = away <= 8
    rows = np.flatnonzero(card.sum(axis=1) > 0.3 * width)
    cols = np.flatnonzero(card.sum(axis=0) > 0.3 * height)
    if not len(rows) or not len(cols):
        return 0.0, False
    wide, tall = cols[-1] + 1 - cols[0], rows[-1] + 1 - rows[0]
    # Ink between the card's sides, row by row, below its status bar.
    ink = np.zeros_like(card)
    inset = max(2, wide // 25)
    for y in range(rows[0] + int(tall * 0.12), rows[-1] - int(tall * 0.05)):
        there = np.flatnonzero(card[y])
        if len(there):
            ink[y, there[0] + inset : there[-1] - inset] = away[y, there[0] + inset : there[-1] - inset] > INK
    y, x = np.flatnonzero(ink.sum(axis=1) > 1), np.flatnonzero(ink.sum(axis=0) > 1)
    if not len(y) or not len(x):
        return wide / width, False
    shape = launch_wordmark(width, height, point)[1]
    seen = (0.6 * wide <= x[-1] - x[0] <= 0.95 * wide
            and np.abs(outline(ink[y[0] : y[-1] + 1, x[0] : x[-1] + 1]) - shape).mean() <= ZOOM_SHAPE_TOLERANCE)
    return wide / width, bool(seen)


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
    # How far in from each side, row by row, the frame differs from the colour in
    # its middle, and the outermost pixel there: in the zoom from the icon that is
    # the home screen at the edge of the card.
    middle = np.median(pixels[height // 4 : height * 3 // 4, width // 4 : width * 3 // 4].reshape(-1, 3), axis=0)
    apart = np.abs(pixels - middle).max(axis=2) > COLOR_TOLERANCE
    depth = np.array([np.where(side.all(axis=1), width, side.argmin(axis=1)) for side in (apart, apart[:, ::-1])])
    return {
        "sides": pixels[:, [0, -1]].astype(np.int16), "depth": depth, "middle": middle, "width": width,
        "card": look_card(pixels, middle, point) if depth.any() else (1.0, False),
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


def home_shows(frame: dict, home: dict) -> bool:
    """Whether the home screen (the first frame, maybe dimmed) is at a side edge."""
    dimmed = (frame["sides"] <= home["sides"] + COLOR_TOLERANCE).all(axis=2).T
    width = frame["width"]
    there = (frame["depth"] > 0) & dimmed
    sliver = there & (frame["depth"] <= width * SLIVER)
    return bool((there.mean(axis=1) > 0.5).any() or (sliver.sum(axis=1) >= SLIVER_ROWS).any())


def find_zoom(frames: list, point: float) -> tuple:
    """(the zoom's frames, the first frame of the launch or None)."""
    shows = [home_shows(f, frames[0]) for f in frames]
    # The zoom comes before the app first shows its wordmark in place: a strip at
    # an edge after that is a fault, not the home screen.
    there = next((i for i, f in enumerate(frames)
                  if f["full"] and f["mark"] and not shows[i] and same_box(f["box"], f["place"], point)), len(frames))
    # It is first seen once the card covers the middle of the screen; before that
    # the home screen's own dock can look like a sliver.
    first = next((i for i in range(there)
                  if shows[i] and np.abs(frames[i]["middle"] - frames[0]["middle"]).max() > COLOR_TOLERANCE), None)
    if first is None:
        return range(0), next((i for i, f in enumerate(frames) if f["full"]), None)
    start = next((i for i in range(first, len(frames)) if not shows[i]), None)
    return range(first, len(frames) if start is None else start), start


def judge_zoom(frames: list, zoom: range, appearance: str) -> tuple:
    """(the LAUNCH_ZOOM line, problems) for the zoom's card."""
    if not zoom:
        return f"LAUNCH_ZOOM {appearance}: no zoom from the icon found", []
    large = [i for i in zoom if frames[i]["card"][0] >= LARGE]
    if not large:
        return f"LAUNCH_ZOOM {appearance}: {len(zoom)} frames, none with a card large enough to tell", []
    colour = tuple(int(c) for c in np.median([frames[i]["middle"] for i in large], axis=0))
    seen = sum(frames[i]["card"][1] for i in large)
    line = f"LAUNCH_ZOOM {appearance}: card rgb{colour}, wordmark seen in {seen} of {len(large)} frames"
    problems = [(i, f"the zoom's card is rgb{tuple(int(c) for c in frames[i]['middle'])}")
                for i in large if off_colour(frames[i]["middle"], appearance)]
    if not seen:
        problems.append((large[-1], "no wordmark on the zoom's card"))
    return line, problems


def judge(frames: list, appearance: str, point: float) -> tuple:
    """(first, last, problems, zoom line) for a recording's frames; problems are (index, text)."""
    zoom, start = find_zoom(frames, point)
    line, zoom_problems = judge_zoom(frames, zoom, appearance)
    if not zoom and start:
        zoom_problems.append((start - 1, "no zoom card could be told from the home screen before the launch"))
    marks = [] if start is None else [i for i in range(start, len(frames)) if frames[i]["full"] and frames[i]["mark"]]
    if not marks:
        return None, None, zoom_problems + [(0, "the app never filled the screen with the wordmark on a flat colour")], line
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

    problems = list(zoom_problems)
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
    return start, end, problems, line


def read_times(path: str) -> list:
    """Each frame's own presentation time, in stored order. (ffmpeg's showinfo
    swaps in a guess, which runs backwards, once two frames share a time.)"""
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "frame=pts_time", "-of", "csv=p=0", path],
        capture_output=True, text=True)
    return [float(t) for t in re.findall(r"^([\d.]+)", result.stdout, re.M)]


def read_video(path: str, folder: str) -> list:
    """(seconds, png path) for every frame in stored order, without adding or
    dropping any; [] if the file can't be read or the two counts differ."""
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", path, "-fps_mode", "passthrough", os.path.join(folder, "%05d.png")],
        capture_output=True, text=True)
    if result.returncode:
        print(result.stderr[-2000:], file=sys.stderr)
        return []
    times = read_times(path)
    files = sorted(os.path.join(folder, name) for name in os.listdir(folder))
    if len(times) != len(files):
        print(f"{len(files)} frames but {len(times)} times in {path}", file=sys.stderr)
        return []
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
        if frames:
            start, end, problems, zoom = judge(frames, appearance, point)
        else:
            start, end, problems, zoom = None, None, [(0, "no frames could be read")], None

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

    stuck = sum(later[0] <= earlier[0] for earlier, later in zip(video, video[1:]))
    if stuck:
        print(f"TIMES: {stuck} of {len(video)} frames have a time no later than the frame before; all are judged, in stored order")
    if zoom:
        print(zoom)
    if start is not None:
        print(f"Launch: frames {start + 1} to {end + 1}, {video[start][0]:.3f}s to {video[end][0]:.3f}s ({appearance})")
    print("LAUNCH_FRAMES " + ("FAIL" if problems else "PASS"))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
