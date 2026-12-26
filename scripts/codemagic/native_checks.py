#!/usr/bin/env python3
"""Start a native screenshot-mode check on Codemagic, wait, and fetch the results.

Usage:
  python3 scripts/codemagic/native_checks.py ios --branch <branch> [--var KEY=VALUE ...]
  python3 scripts/codemagic/native_checks.py android --branch <branch> [--var KEY=VALUE ...]
  python3 scripts/codemagic/native_checks.py fetch <build-id>

`ios` runs ios-sim-screens and `android` runs android-emu-screens. With no
--var, both run only the OCR check (src/lib/ocrCheck.ts), SIMD core then plain
core: ios gets SIM_SCREENS=ocr and SIM_APPEARANCES=light, android
EMU_SCREENS=ocr. Artifacts (screenshots, ocr-check.log, logcat) are saved to
--out, and the build's minutes are printed so they can be counted against the
per-feature budget in CLAUDE.md.

NO EVIDENCE (exit 1, with the end of the screenshot step's log), even if
Codemagic says finished: a build with no screenshots and no DECANTI_OCR_CHECK
lines, or an OCR run without a PASS line for each core it ran (`ocr`: simd and
plain; `ocr-plain`: plain). Screenshots alone don't count for OCR. The OCR
screens come from --var (also accepted by `fetch`) or, failing that, from the
screenshot names. The same goes for real taps (SIM_FLOWS): each flow needs a
DECANTI_FLOW PASS line, and no FAIL, at each text size (SIM_TEXT_SIZES). A flow
with the stand-in server ("# server: yes" in mobile/flows/) also needs the
server's own DECANTI_SERVER_CHECK PASS line, and no FAIL. And an
OCR run with SIM_RUNTIME before 16.4 needs "DECANTI_OCR_ENGINE simd=false".

`ios` with --var SIM_RUNTIME=16.2 runs ios-sim-old, an older iOS, instead; with
26.5, the same workflow has a real iPhone SE, which iOS 27 doesn't.

Needs the Codemagic API (the cloud session's proxy adds the token; elsewhere
set CODEMAGIC_API_TOKEN). Starts paid build minutes: follow CLAUDE.md first.
"""

import argparse
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import zipfile
from datetime import datetime

import spend_guard  # the month's Codemagic spend limit; runs before any build starts

API = "https://api.codemagic.io"
APP_ID = "6ae5ffe8ea2713a70aff0b67"  # WineRankingApp in Codemagic
WORKFLOWS = {"ios": "ios-sim-screens", "android": "android-emu-screens"}
# Store builds. Only when Matt asks (CLAUDE.md, "App builds"); same spend guard.
RELEASE = {"testflight": "ios-testflight", "play": "android-play-internal"}
OCR_ONLY = {
    "ios": {"SIM_SCREENS": "ocr", "SIM_APPEARANCES": "light"},
    "android": {"EMU_SCREENS": "ocr"},
}
# The cores each OCR screen runs (src/lib/ocrCheck.ts, ocrCoresFor).
OCR_CORES = {"ocr": {"simd", "plain"}, "ocr-plain": {"plain"}}
# Codemagic can answer 404 for a build it started a moment ago, and the API
# has the odd 5xx; keep polling through those for this long after the start.
START_GRACE = 120
# An older iOS needs an older Xcode, so SIM_RUNTIME has a workflow of its own.
OLD_IOS = "ios-sim-old"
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


def get_build(build_id: str, retry_until: float = 0) -> dict:
    """GET /builds/<id>, retrying 404, 5xx and network errors until retry_until."""
    while True:
        try:
            return cm("GET", f"/builds/{build_id}")["build"]
        except (urllib.error.HTTPError, urllib.error.URLError) as e:
            code = getattr(e, "code", None)
            transient = code is None or code == 404 or code >= 500
            if not transient or time.time() > retry_until:
                raise
            print(f"GET /builds/{build_id}: {code or e.reason}; retrying", flush=True)
            time.sleep(10)


def required_cores(screens: set) -> set:
    return set().union(*(OCR_CORES.get(s, set()) for s in screens))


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


def flows_of(variables: dict, old_ios=False) -> set:
    """The (flow, text size) pairs a run asked for. ios-sim-old has a flow of its own by default (codemagic.yaml)."""
    # Set but empty (or "none") turns the workflow's own flow off.
    flows = variables.get("SIM_FLOWS", "guest-save" if old_ios else "").split()
    flows = [] if flows == ["none"] else flows
    sizes = (variables.get("SIM_TEXT_SIZES") or "default").split()
    return {(flow, size) for flow in flows for size in sizes}


def with_server(flows: set) -> set:
    """The flows, by name, that only the stand-in server's own record can prove."""
    folder = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../mobile/flows")
    found = set()
    for flow in {name for name, _ in flows}:
        try:
            with open(os.path.join(folder, f"{flow}.yaml"), encoding="utf-8") as f:
                if re.search(r"^# server: yes$", f.read(), re.M):
                    found.add(flow)
        except OSError:
            pass  # From another branch: flows.log says it too.
    return found


def before_simd(runtime: str) -> bool:
    """Whether this iOS (SIM_RUNTIME) is older than 16.4, the first with WebAssembly SIMD."""
    numbers = [int(n) for n in re.findall(r"\d+", runtime or "")]
    return bool(numbers) and numbers[:2] < [16, 4]


def fetch(build_id: str, out: str, screens=None, build=None, flows=frozenset(), no_simd=False) -> int:
    build = build or get_build(build_id)
    print(f"Build {build_id}: {build['status']} ({build.get('fileWorkflowId')}, {minutes(build)} min)")
    actions = build.get("buildActions", [])
    for action in actions:
        if action.get("status") == "failed":
            print(f"--- {action['name']} (failed)")
            print(step_log(build_id, action)[-6000:])
    os.makedirs(out, exist_ok=True)
    screenshots, check_lines, shot_screens = 0, [], set()
    flow_lines, asked, engines, server_lines, served = [], set(flows), [], [], set()
    for art in build.get("artefacts", []):
        path = os.path.join(out, os.path.basename(art["name"]))
        data = cm("GET", art["url"], raw=True)
        with open(path, "wb") as f:
            f.write(data)
        print(f"saved {path}")
        # Codemagic may hand over one zip of the artifacts, or each file on its own.
        files = {}
        if path.endswith(".zip"):
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                files = {n: z.read(n) for n in z.namelist() if not n.endswith("/")}
        else:
            files = {art["name"]: data}
        for name, content in files.items():
            if name.endswith(".png"):
                screenshots += 1
                # <device>-<appearance>-<screen>.png
                shot_screens |= {s for s in OCR_CORES if name.endswith(f"-{s}.png")}
            if name.endswith("ocr-check.log"):
                logged = content.decode(errors="replace").splitlines()
                lines = [l for l in logged if "DECANTI_OCR_CHECK" in l]
                check_lines += lines
                found = [l for l in logged if "DECANTI_OCR_ENGINE" in l]
                engines += found
                print("\n".join(found + lines) or "(no DECANTI_OCR_CHECK lines)")
            if os.path.basename(name) == "devices.log":
                print(content.decode(errors="replace").rstrip())
            if os.path.basename(name) == "flows.log":
                lines = content.decode(errors="replace").splitlines()
                asked |= set(re.findall(r"^requested name=(\S+) size=(\S+)$", "\n".join(lines), re.M))
                served |= set(re.findall(r"^needs-server name=(\S+)$", "\n".join(lines), re.M))
                flow_lines += [l for l in lines if l.startswith("DECANTI_FLOW ")]
                server_lines += [l for l in lines if l.startswith("DECANTI_SERVER_")]
                if server_lines:
                    print("\n".join(server_lines))
                print("\n".join(flow_lines) or "(no DECANTI_FLOW lines)")

    want = required_cores(screens if screens is not None else shot_screens)
    passed = {c for c in ("simd", "plain") if any(f"DECANTI_OCR_CHECK PASS core={c} " in l for l in check_lines)}
    missing = sorted(want - passed)
    results = {m.groups() for m in (re.match(r"DECANTI_FLOW (PASS|FAIL) name=(\S+) size=(\S+)", l) for l in flow_lines) if m}
    unproven = sorted(f"{flow} at text size {size}" for flow, size in asked
                      if ("PASS", flow, size) not in results or ("FAIL", flow, size) in results)
    said = {m.groups() for m in (re.match(r"DECANTI_SERVER_CHECK (PASS|FAIL) name=(\S+)", l) for l in server_lines) if m}
    unheard = sorted(flow for flow in served | with_server(asked) if ("PASS", flow) not in said or ("FAIL", flow) in said)
    no_evidence = None
    if build["status"] in DONE and missing:
        no_evidence = (f"no DECANTI_OCR_CHECK PASS line for the {' and '.join(missing)} core{'s' if len(missing) > 1 else ''}; "
                       "screenshots alone don't show the OCR check ran.")
    elif build["status"] in DONE and no_simd and want and not any(l.endswith("DECANTI_OCR_ENGINE simd=false") for l in engines):
        no_evidence = "no DECANTI_OCR_ENGINE simd=false line, so nothing shows the app picks the plain core on this iOS by itself."
    elif build["status"] in DONE and unproven:
        no_evidence = f"no clean DECANTI_FLOW PASS line for {', '.join(unproven)}; screenshots alone don't show a flow worked."
    elif build["status"] in DONE and unheard:
        no_evidence = f"no clean DECANTI_SERVER_CHECK PASS line for {', '.join(unheard)}; the app's own word doesn't show what reached the server."
    elif build["status"] in DONE and not screenshots and not check_lines:
        no_evidence = "no screenshots and no DECANTI_OCR_CHECK lines; the build checked nothing."
    if no_evidence:
        print(f"NO EVIDENCE: {no_evidence}")
        for action in actions:
            if "screenshot" in action.get("name", "").lower() and action.get("status") != "failed":
                print(f"--- {action['name']} ({action.get('status')}), last lines")
                try:
                    print("\n".join(step_log(build_id, action).splitlines()[-60:]))
                except Exception as e:  # the log may be missing for a skipped step
                    print(f"(couldn't read the step log: {e})")
        return 1
    return 0 if build["status"] == "finished" else 1


def print_usage() -> None:
    try:
        print(spend_guard.line(spend_guard.month_estimate(spend_guard.fetch_builds())), flush=True)
    except Exception as e:
        print(f"(couldn't read month-to-date usage: {e})", flush=True)


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("target", choices=[*WORKFLOWS, *RELEASE, "fetch"])
    p.add_argument("build_id", nargs="?")
    p.add_argument("--branch")
    p.add_argument("--var", action="append", default=[], help="KEY=VALUE, replaces the OCR-only defaults")
    p.add_argument("--out", default="native-checks")
    p.add_argument("--timeout", type=int, default=None, help="seconds to wait (default 30 min; 2 hours for store builds)")
    args = p.parse_args()
    if args.timeout is None:
        args.timeout = 7200 if args.target in RELEASE else 1800

    variables = dict(v.split("=", 1) for v in args.var)
    if args.target == "fetch":
        if not args.build_id:
            p.error("fetch needs a build id")
        return fetch(args.build_id, args.out, screens_of(variables), flows=flows_of(variables),
                     no_simd=before_simd(variables.get("SIM_RUNTIME")))
    if not args.branch:
        p.error("--branch is required")

    workflow = WORKFLOWS.get(args.target) or RELEASE[args.target]
    variables = {} if args.target in RELEASE else (variables or OCR_ONLY[args.target])
    old_ios = args.target == "ios" and bool(variables.get("SIM_RUNTIME"))
    if old_ios:
        workflow = OLD_IOS
    try:
        spend_guard.check_start(workflow)
    except spend_guard.GuardError as e:
        print(e, file=sys.stderr)
        return 4
    started = cm("POST", "/builds", {
        "appId": APP_ID, "workflowId": workflow, "branch": args.branch,
        **({"environment": {"variables": variables}} if variables else {}),
    })
    build_id = started["buildId"]
    print(f"Codemagic build {build_id} started ({workflow}, {variables})", flush=True)

    grace = time.time() + START_GRACE
    deadline = time.time() + args.timeout
    while True:
        build = get_build(build_id, grace)
        if build["status"] in DONE:
            break
        if time.time() > deadline:
            print(f"Still {build['status']} after {args.timeout}s; later: fetch {build_id}")
            print_usage()
            return 3
        time.sleep(20)
    if args.target in RELEASE:
        code = 0 if build["status"] == "finished" else 1
        print(f"Build {build_id}: {build['status']} ({workflow}, {minutes(build)})", flush=True)
    else:
        runtime = variables.get("SIM_RUNTIME")
        code = fetch(build_id, args.out, screens_of(variables), build, flows_of(variables, old_ios), before_simd(runtime))
    print_usage()
    return code


def screens_of(variables: dict):
    """The screens a run asked for, or None when --var didn't say."""
    value = variables.get("SIM_SCREENS") or variables.get("EMU_SCREENS")
    return set(value.split()) if value else None


if __name__ == "__main__":
    sys.exit(main())
