#!/usr/bin/env python3
"""Start the Codemagic `asc-ops` workflow and print its App Store Connect output.

Usage:
  python3 scripts/asc/run.py requests.json [--write] [--branch main]

requests.json holds the ASC_REQUESTS array (see asc_request.py). --write sets
ASC_ALLOW_WRITES=yes; Claude passes it only after the owner approves the exact
change in chat. Needs the Codemagic API (the cloud session's proxy adds the
token; elsewhere set CODEMAGIC_API_TOKEN).
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "codemagic"))
import spend_guard  # the month's Codemagic spend limit; runs before any build starts  # noqa: E402

API = "https://api.codemagic.io"
APP_ID = "6ae5ffe8ea2713a70aff0b67"  # WineRankingApp in Codemagic
WORKFLOW = "asc-ops"
STEP = "Run App Store Connect requests"


def cm(method: str, path: str, body=None):
    url = path if path.startswith("http") else API + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("x-auth-token", os.environ.get("CODEMAGIC_API_TOKEN", "proxy-injected"))
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=60) as res:
        raw = res.read().decode()
        try:
            return json.loads(raw)
        except ValueError:
            return raw


def print_usage() -> None:
    try:
        print(spend_guard.line(spend_guard.month_estimate(spend_guard.fetch_builds())), flush=True)
    except Exception as e:
        print(f"(couldn't read month-to-date usage: {e})", flush=True)


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("requests")
    p.add_argument("--write", action="store_true")
    p.add_argument("--branch", default="main")
    p.add_argument("--timeout", type=int, default=900)
    args = p.parse_args()

    with open(args.requests) as f:
        requests = json.load(f)
    variables = {"ASC_REQUESTS": json.dumps(requests, separators=(",", ":"))}
    if args.write:
        variables["ASC_ALLOW_WRITES"] = "yes"

    try:
        spend_guard.check_start(WORKFLOW)
    except spend_guard.GuardError as e:
        print(e, file=sys.stderr)
        return 4
    started = cm("POST", "/builds", {
        "appId": APP_ID, "workflowId": WORKFLOW, "branch": args.branch,
        "environment": {"variables": variables},
    })
    build_id = started["buildId"]
    print(f"Codemagic build {build_id} started", flush=True)

    deadline = time.time() + args.timeout
    while True:
        try:
            build = cm("GET", f"/builds/{build_id}")["build"]
        except urllib.error.HTTPError as e:
            # Codemagic can answer 404 for a few seconds after a build starts
            # (seen 2026-12-19); keep polling instead of losing the run's output.
            if e.code != 404 or time.time() > deadline:
                raise
            time.sleep(10)
            continue
        if build["status"] in {"finished", "failed", "canceled", "timeout", "skipped"}:
            break
        if time.time() > deadline:
            print(f"Still {build['status']} after {args.timeout}s; check build {build_id}")
            print_usage()
            return 3
        time.sleep(10)

    print(f"Build {build['status']}")
    for action in build.get("buildActions", []):
        if action.get("name") == STEP or action.get("status") == "failed":
            # Script steps have no logUrl; their log is under the action id.
            log = cm("GET", action.get("logUrl") or f"/builds/{build_id}/step/{action['_id']}")
            print(f"--- {action['name']} ({action.get('status')})")
            print(log if isinstance(log, str) else json.dumps(log))
    print_usage()
    return 0 if build["status"] == "finished" else 1


if __name__ == "__main__":
    sys.exit(main())
