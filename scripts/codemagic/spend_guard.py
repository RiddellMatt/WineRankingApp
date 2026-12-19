#!/usr/bin/env python3
"""Codemagic spend estimate, and the guard every build start has to pass.

Codemagic has no spending cap, so this is ours. It sums this calendar month's
build minutes from the Codemagic API, prices them (250 free Mac minutes a
month, then $0.095 a minute on Mac, $0.045 on Linux and Windows) and refuses
to start a build when the month's estimate, plus the worst case for the build
about to start (its `max_build_duration`), would reach THRESHOLD.

It fails closed: if the build list can't be read in full, nothing starts.

Override: Matt gives a phrase in chat. The guard compares its SHA-256 with
DECANTI_SPEND_OVERRIDE_SHA256, which only Matt sets (in the environment's
variables, see docs/OWNER_TODO.md). With no hash set there is no override.

    python3 scripts/codemagic/spend_guard.py report     month-to-date line
    python3 scripts/codemagic/spend_guard.py selftest   the checks in this file

Build starters call check_start() before POST /builds. scripts/spend-guard.test.ts
makes sure they do, and scripts/codemagic/spend_hook.py (a PreToolUse hook)
blocks the other ways of starting a build. Both files, and this one, ask Matt
before they're edited.
"""
import hashlib
import json
import math
import os
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

API = "https://api.codemagic.io"
THRESHOLD = 50.0          # dollars of estimated monthly spend
FREE_MAC_MINUTES = 250    # per month, personal account, M2 Macs only
MAC_RATE = 0.095          # dollars a minute, past the free minutes
LINUX_RATE = 0.045        # Linux and Windows have no free minutes
MAX_PAGES = 40            # the list comes 30 builds a page
DEFAULT_CAP = 120         # minutes assumed for a workflow we can't find
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


class GuardError(Exception):
    """The build must not start."""


def _get(url):
    req = urllib.request.Request(url if url.startswith("http") else API + url)
    req.add_header("x-auth-token", os.environ.get("CODEMAGIC_API_TOKEN", "proxy-injected"))
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.loads(res.read().decode())


def fetch_builds(get=_get):
    """Every build across every app on the account, all pages. Raises if any page fails."""
    apps = get("/apps").get("applications")
    if not isinstance(apps, list) or not apps:
        raise GuardError("Codemagic returned no apps")
    builds = []
    for app in apps:
        url = f"/builds?appId={app['_id']}"
        for _ in range(MAX_PAGES):
            page = get(url)
            if not isinstance(page.get("builds"), list):
                raise GuardError("Codemagic returned an unreadable build list")
            builds += page["builds"]
            url = page.get("nextPageUrl")
            if not url:
                break
        else:
            raise GuardError(f"More than {MAX_PAGES} pages of builds; can't be sure of the total")
    return builds


def _parse(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def _kind(instance):
    name = (instance or "").lower()
    if name.startswith("mac"):
        return "mac"
    if name.startswith(("linux", "windows")):
        return "linux"
    return "unknown"  # priced as paid Mac minutes, the dearer rate


def month_estimate(builds, now=None):
    now = now or datetime.now(timezone.utc)
    month = now.strftime("%Y-%m")
    minutes = {"mac": 0, "linux": 0, "unknown": 0}
    for b in builds:
        if not b.get("startedAt") or not b["startedAt"].startswith(month):
            continue
        end = _parse(b["finishedAt"]) if b.get("finishedAt") else now
        secs = (end - _parse(b["startedAt"])).total_seconds()
        minutes[_kind(b.get("instanceType"))] += max(1, math.ceil(secs / 60))
    return {"month": month, **minutes, "spend": _price(minutes["mac"], minutes["linux"], minutes["unknown"])}


def _price(mac, linux, unknown=0):
    return round(max(0, mac - FREE_MAC_MINUTES) * MAC_RATE + linux * LINUX_RATE + unknown * MAC_RATE, 2)


def workflow_cap(workflow_id, path=None):
    """(max_build_duration, kind) for a workflow in codemagic.yaml; the dear default if absent."""
    try:
        text = open(path or os.path.join(REPO, "codemagic.yaml")).read()
        block = re.search(rf"^  {re.escape(workflow_id)}:\n((?:    .*\n|\s*\n|\s+#.*\n)+)", text, re.M)
        body = block.group(1)
        cap = int(re.search(r"^    max_build_duration:\s*(\d+)", body, re.M).group(1))
        kind = _kind(re.search(r"^    instance_type:\s*(\S+)", body, re.M).group(1))
        return cap, kind
    except Exception:
        return DEFAULT_CAP, "unknown"


def projected(est, cap, kind):
    mac, linux, unknown = est["mac"], est["linux"], est["unknown"]
    if kind == "mac":
        mac += cap
    elif kind == "linux":
        linux += cap
    else:
        unknown += cap
    return _price(mac, linux, unknown)


def line(est):
    return (f"Codemagic {est['month']} (estimated): {est['mac']} Mac min ({FREE_MAC_MINUTES} free), "
            f"{est['linux']} Linux min, {est['unknown']} unknown-type min = about ${est['spend']:.2f} "
            f"of ${THRESHOLD:.0f}")


def override_ok(env=os.environ):
    phrase, want = env.get("DECANTI_SPEND_OVERRIDE", ""), env.get("DECANTI_SPEND_OVERRIDE_SHA256", "").strip().lower()
    return bool(phrase and want) and hashlib.sha256(phrase.encode()).hexdigest() == want


def check_start(workflow_id, get=_get, env=os.environ, codemagic_yaml=None, now=None):
    """Call before POST /builds. Prints the month's estimate; raises GuardError to stop the start."""
    try:
        est = month_estimate(fetch_builds(get), now)
        cap, kind = workflow_cap(workflow_id, codemagic_yaml)
        worst = projected(est, cap, kind)
    except GuardError:
        raise
    except Exception as e:  # fail closed
        raise GuardError(f"Couldn't work out this month's Codemagic spend ({type(e).__name__}: {e}); not starting a build") from e
    print(f"{line(est)}. Starting {workflow_id} could add up to {cap} min "
          f"(worst case about ${worst:.2f} for the month).", flush=True)
    if worst < THRESHOLD:
        return est
    if override_ok(env):
        print(f"!! SPEND OVERRIDE ACCEPTED: this build may take the month past ${THRESHOLD:.0f}.", flush=True)
        return est
    raise GuardError(
        f"Stopped: starting {workflow_id} could take this month's estimated Codemagic spend to about "
        f"${worst:.2f}, past the ${THRESHOLD:.0f} limit. Matt has to say so in chat first: he gives a phrase and "
        f"it's passed as DECANTI_SPEND_OVERRIDE. (It only works once Matt has set DECANTI_SPEND_OVERRIDE_SHA256; see docs/OWNER_TODO.md.)")


def report():
    try:
        print(line(month_estimate(fetch_builds())))
        return 0
    except Exception as e:
        print(f"Couldn't read Codemagic usage: {e}", file=sys.stderr)
        return 1


def selftest():
    now = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)

    def b(start, mins, inst):
        s = datetime.fromisoformat(start)
        return {"startedAt": s.isoformat(), "finishedAt": (s + timedelta(minutes=mins, seconds=1)).isoformat(),
                "instanceType": inst}

    def pages(builds_by_page):
        def get(url):
            if url == "/apps":
                return {"applications": [{"_id": "a"}]}
            n = int(url.split("page=")[1]) if "page=" in url else 0
            nxt = f"/builds?appId=a&page={n + 1}" if n + 1 < len(builds_by_page) else None
            return {"builds": builds_by_page[n], "nextPageUrl": nxt}
        return get

    old = b("2026-11-30T10:00:00+00:00", 300, "mac_mini_m2")           # last month: ignored
    m1 = [b("2026-12-01T10:00:00+00:00", 100, "mac_mini_m2")]          # 101 min (rounds up)
    m2 = [b("2026-12-02T10:00:00+00:00", 200, "mac_mini_m2"), old]     # 201 min
    m3 = [b("2026-12-03T10:00:00+00:00", 10, "linux_x2"), b("2026-12-03T11:00:00+00:00", 5, None)]
    est = month_estimate(fetch_builds(pages([m1, m2, m3])), now)
    assert (est["mac"], est["linux"], est["unknown"]) == (302, 11, 6), est   # all three pages counted
    assert est["spend"] == round((302 - 250) * 0.095 + 11 * 0.045 + 6 * 0.095, 2), est

    yml = os.path.join(os.environ.get("TMPDIR", "/tmp"), "spend_guard_selftest.yaml")
    open(yml, "w").write("workflows:\n  big-mac:\n    name: x\n    max_build_duration: 120\n    instance_type: mac_mini_m2\n"
                         "  small-linux:\n    max_build_duration: 20\n    instance_type: linux_x2\n")
    assert workflow_cap("big-mac", yml) == (120, "mac") and workflow_cap("small-linux", yml) == (20, "linux")
    assert workflow_cap("missing", yml) == (DEFAULT_CAP, "unknown")

    quiet = pages([[b("2026-12-01T10:00:00+00:00", 10, "mac_mini_m2")]])
    check_start("small-linux", quiet, {}, yml, now)                         # far under: allowed

    heavy = pages([[b("2026-12-01T10:00:00+00:00", 700, "mac_mini_m2")]])  # 701 Mac min = $42.85
    est2 = month_estimate(fetch_builds(heavy), now)
    assert est2["spend"] < THRESHOLD
    for env in ({}, {"DECANTI_SPEND_OVERRIDE": "x"}, {"DECANTI_SPEND_OVERRIDE": "x", "DECANTI_SPEND_OVERRIDE_SHA256": "0" * 64},
                {"DECANTI_SPEND_OVERRIDE_SHA256": hashlib.sha256(b"x").hexdigest()}):
        try:
            check_start("big-mac", heavy, env, yml, now)
        except GuardError:
            pass
        else:
            raise AssertionError(f"started past the limit with env={env}")
    check_start("small-linux", heavy, {}, yml, now)                         # 20 Linux min adds $0.90: still under
    good = {"DECANTI_SPEND_OVERRIDE": "x", "DECANTI_SPEND_OVERRIDE_SHA256": hashlib.sha256(b"x").hexdigest()}
    check_start("big-mac", heavy, good, yml, now)                           # right phrase, right hash

    def broken(url):
        raise OSError("network down")
    for g in (broken, lambda u: {"applications": []}, lambda u: {"applications": [{"_id": "a"}], "builds": "nope"}):
        try:
            check_start("small-linux", g, {}, yml, now)
        except GuardError:
            pass
        else:
            raise AssertionError("started when the build list couldn't be read")

    endless = lambda u: {"applications": [{"_id": "a"}]} if u == "/apps" else {"builds": [], "nextPageUrl": "/builds?appId=a&page=1"}
    try:
        fetch_builds(endless)
    except GuardError:
        pass
    else:
        raise AssertionError("accepted an endless build list")
    print("spend_guard selftest: ok")
    return 0


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "report"
    sys.exit({"report": report, "selftest": selftest}.get(cmd, lambda: print(__doc__) or 2)())
