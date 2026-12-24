#!/usr/bin/env python3
"""Print each line the app logs, with the seconds since its launch (#570).

Usage: python3 scripts/launch_timeline.py <file the app's stdout goes to> <launch time, in Unix seconds>

The app's console has no times of its own, so this follows the file as it grows
and stamps each whole line as it arrives. It runs until it is
stopped, or until the script that started it (scripts/sim-screenshots.sh, when
SIM_STILLS is set) has gone.
"""

import os
import sys
import time


def main() -> None:
    path, launched = sys.argv[1], float(sys.argv[2])
    waiting = b""
    parent = os.getppid()
    with open(path, "rb") as log:
        while os.getppid() == parent:
            chunk = log.read()
            if not chunk:
                time.sleep(0.05)
                continue
            *lines, waiting = (waiting + chunk).split(b"\n")
            for line in lines:
                text = line.decode(errors="replace").strip()
                print(f"+{time.time() - launched:.2f}s app: {text}", flush=True)


if __name__ == "__main__":
    main()
