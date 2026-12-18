#!/usr/bin/env python3
"""Start a native screenshot-mode check on Codemagic, wait, and fetch the results.

Usage:
  python3 scripts/codemagic/native_checks.py ios --branch <branch> [--var KEY=VALUE ...]
  python3 scripts/codemagic/native_checks.py android --branch <branch> [--var KEY=VALUE ...]
  python3 scripts/codemagic/native_checks.py fetch <build-id>

`ios` runs ios-sim-screens and `android` runs android-emu-screens. With no
--var, both run only the OCR check (src/lib/ocrCheck.ts): ios gets
SIM_SCREENS="ocr ocr-plain" and SIM_APPEARANCES=light. Artifacts (screenshots,
ocr-check.log, logcat) are saved to --out, and the build's minutes are printed
so they can be counted against the per-feature budget in CLAUDE.md. A build
with no screenshots and no DECANTI_OCR_CHECK lines prints NO EVIDENCE, the end
of its screenshot step's log, and exits 1, even if Codemagic says finished.

Needs the Codemagic API (the cloud session's proxy adds the token; elsewhere
set CODEMAGIC_API_TOKEN). Starts paid build minutes: follow CLAUDE.md first.
"""

import argparse
import json
import os
import sys
import time
import urllib.request
from datetime import datetime

API = "https://api.codemagic.io"
APP_ID = "6ae5ffe8ea2713a70aff0b67"  # WineRankingApp in Codemagic
WORKFLOWS = {"ios": "ios-sim-screens", "android": "android-emu-screens"}
OCR_ONLY = {
    "ios": {"SIM_SCREENS": "ocr ocr-plain", "SIM_APPEARANCES": "light"},
    "android": {"EMU_SCREENS": "ocr ocr-plain"},
}
DONE = {"finished", "failed", "canceled", "timeout", "skipped"}


def cm(method: str, path: str, body=None, raw=False):
    url = path if path.startswith("http") else API + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("x-auth-token", os.environ.get("CODEMAGIC_API_TOKEN", "proxy-injected"))
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=120) as res:
        content = res.read()
    if raw:
        return content
    text = content.decode()
    try:
        return json.loads(text)
    except ValueError:
        return text


def minutes(build: dict) -> str:
    start, end = build.get("startedAt"), build.get("finishedAt")
    if not start or not end:
        return "?"
    parse = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00"))
    return f"{(parse(end) - parse(start)).total_seconds() / 60:.1f}"


def step_log(build_id: str, action: dict) -> str:
    # Script steps have no logUrl; /builds/<id>/step/<action _id> serves the
    # step's plain-text log.
    log = cm("GET", action.get("logUrl") or f"/builds/{build_id}/step/{action['_id']}")
    return log if isinstance(log, str) else json.dumps(log)


def fetch(build_id: str, out: str) -> int:
    build = cm("GET", f"/builds/{build_id}")["build"]
    print(f"Build {build_id}: {build['status']} ({build.get('fileWorkflowId')}, {minutes(build)} min)")
    actions = build.get("buildActions", [])
    for action in actions:
        if action.get("status") == "failed":
            print(f"--- {action['name']} (failed)")
            print(step_log(build_id, action)[-6000:])
    os.makedirs(out, exist_ok=True)
    screenshots, check_lines = 0, []
    for art in build.get("artefacts", []):
        path = os.path.join(out, os.path.basename(art["name"]))
        with open(path, "wb") as f:
            f.write(cm("GET", art["url"], raw=True))
        print(f"saved {path}")
        if path.endswith(".png"):
            screenshots += 1
        if path.endswith("ocr-check.log"):
            with open(path) as f:
                check_lines = [l for l in f.read().splitlines() if "DECANTI_OCR_CHECK" in l]
            print("\n".join(check_lines) or "(no DECANTI_OCR_CHECK lines)")

    if build["status"] in DONE and not screenshots and not check_lines:
        print("NO EVIDENCE: no screenshots and no DECANTI_OCR_CHECK lines; the build checked nothing.")
        for action in actions:
            if "screenshot" in action.get("name", "").lower() and action.get("status") != "failed":
                print(f"--- {action['name']} ({action.get('status')}), last lines")
                try:
                    print("\n".join(step_log(build_id, action).splitlines()[-60:]))
                except Exception as e:  # the log may be missing for a skipped step
                    print(f"(couldn't read the step log: {e})")
        return 1
    return 0 if build["status"] == "finished" else 1


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("target", choices=[*WORKFLOWS, "fetch"])
    p.add_argument("build_id", nargs="?")
    p.add_argument("--branch")
    p.add_argument("--var", action="append", default=[], help="KEY=VALUE, replaces the OCR-only defaults")
    p.add_argument("--out", default="native-checks")
    p.add_argument("--timeout", type=int, default=1800)
    args = p.parse_args()

    if args.target == "fetch":
        if not args.build_id:
            p.error("fetch needs a build id")
        return fetch(args.build_id, args.out)
    if not args.branch:
        p.error("--branch is required")

    variables = dict(v.split("=", 1) for v in args.var) if args.var else OCR_ONLY[args.target]
    started = cm("POST", "/builds", {
        "appId": APP_ID, "workflowId": WORKFLOWS[args.target], "branch": args.branch,
        "environment": {"variables": variables},
    })
    build_id = started["buildId"]
    print(f"Codemagic build {build_id} started ({WORKFLOWS[args.target]}, {variables})", flush=True)

    deadline = time.time() + args.timeout
    while True:
        build = cm("GET", f"/builds/{build_id}")["build"]
        if build["status"] in DONE:
            break
        if time.time() > deadline:
            print(f"Still {build['status']} after {args.timeout}s; later: fetch {build_id}")
            return 3
        time.sleep(20)
    return fetch(build_id, args.out)


if __name__ == "__main__":
    sys.exit(main())
