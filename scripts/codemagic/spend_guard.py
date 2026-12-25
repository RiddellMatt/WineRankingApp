#!/usr/bin/env python3
"""Stop runaway Codemagic builds: the guard every build start passes first.

Codemagic has no spending cap, so a loop that keeps starting builds (or a build
that starts another) could cost hundreds of dollars before anyone looks. Before
any build starts, check_start() refuses when:

  1. another build is still queued or running (no fan-out, no overlapping runs);
  2. 10 or more builds have started in the last 24 hours (a loop shows up here
     long before it costs much), unless the build is free: a Mac build whose
     worst case (its max_build_duration) still fits in the month's free Mac
     minutes, after counting builds still running at their worst case
     (Matt, 2026-12-19). Once a build could spill into paid minutes, the
     10-a-day limit applies again and only the override passes it;
  3. this month's estimated spend, plus the worst case for builds still running
     and for the one about to start (their max_build_duration), would reach $50.

Spend is estimated from build minutes read from the Codemagic API (all pages):
250 free Mac minutes a month, then $0.095 a minute on Mac, $0.045 on Linux.
If the build list can't be read in full, nothing starts.

Override: Matt types the passcode in chat; it's passed as DECANTI_SPEND_OVERRIDE
for that one command (see docs/SPEND_OVERRIDE.md). Without it, nothing above is
skipped. This file holds only a salted, slow hash of it (OVERRIDE_HASH). While
that is empty, no override is accepted.

    python3 scripts/codemagic/spend_guard.py report     month-to-date line
    python3 scripts/codemagic/spend_guard.py selftest   the checks in this file
    python3 scripts/codemagic/spend_guard.py newhash    type a new passcode (nothing shows),
                                                        get the line to put in OVERRIDE_HASH

This is a guard on the normal way builds start (native_checks.py and
scripts/asc/run.py both call it, and scripts/spend-guard.test.ts keeps them
honest). It stops accidents and loops. It can't stop someone who deliberately
calls the Codemagic API another way, or builds that start without us (a push
webhook, or Matt starting one); the limit on the card is the backstop for those.
"""
import getpass
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import sys
import urllib.request
import warnings
from datetime import datetime, timedelta, timezone

API = "https://api.codemagic.io"
THRESHOLD = 50.0          # dollars of estimated monthly spend
FREE_MAC_MINUTES = 250    # per month, personal account, M2 Macs only
MAC_RATE = 0.095          # dollars a minute, past the free minutes
LINUX_RATE = 0.045        # Linux and Windows have no free minutes
MAX_STARTS_PER_DAY = 10   # builds started in any 24 hours, ours or not
MAX_PAGES = 40            # the list comes 30 builds a page
DEFAULT_CAP = 120         # minutes assumed for a workflow we can't find
DONE = {"finished", "failed", "canceled", "timeout", "skipped"}
# The override passcode as "<salt>$<scrypt hash>", made by `newhash`. Empty: every override is refused.
OVERRIDE_HASH = ""
# The passcode used before, hashed the same way. It is refused even if it is set again by mistake.
RETIRED_HASH = "75ce000d9863ebfa10c8e07f58aadb26$03c4b05a810807340a75cf471a5f6ee08469e8b461f7e3747b91f6aed768cdfe"
MIN_PASSCODE = 16         # characters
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
    if not builds:  # this account has built before; an empty list means we couldn't read it
        raise GuardError("Codemagic returned no builds; treating the list as unreadable")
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


def _price(mac, linux, unknown=0):
    return round(max(0, mac - FREE_MAC_MINUTES) * MAC_RATE + linux * LINUX_RATE + unknown * MAC_RATE, 2)


def month_estimate(builds, now=None, codemagic_yaml=None):
    """This month's minutes and spend. A build still queued or running counts at its full
    max_build_duration, so builds that haven't finished yet can't hide."""
    now = now or datetime.now(timezone.utc)
    month = now.strftime("%Y-%m")
    minutes = {"mac": 0, "linux": 0, "unknown": 0}
    for b in builds:
        active = b.get("status") not in DONE
        stamp = b.get("startedAt") or (b.get("createdAt") if active else None)
        if not stamp or not stamp.startswith(month):
            continue
        kind = _kind(b.get("instanceType"))
        if active:
            cap, cap_kind = workflow_cap(b.get("fileWorkflowId") or "", codemagic_yaml)
            kind = kind if kind != "unknown" else cap_kind
            used = cap
            if b.get("startedAt"):
                used = max(cap, math.ceil((now - _parse(b["startedAt"])).total_seconds() / 60))
        else:
            end = _parse(b["finishedAt"]) if b.get("finishedAt") else now
            used = max(1, math.ceil((end - _parse(b["startedAt"])).total_seconds() / 60))
        minutes[kind] += used
    return {"month": month, **minutes, "spend": _price(minutes["mac"], minutes["linux"], minutes["unknown"])}


def projected(est, cap, kind):
    mac, linux, unknown = est["mac"], est["linux"], est["unknown"]
    if kind == "mac":
        mac += cap
    elif kind == "linux":
        linux += cap
    else:
        unknown += cap
    return _price(mac, linux, unknown)


def fits_free(est, cap, kind):
    """True when this build can't cost anything: a Mac build whose worst case fits in the
    month's free Mac minutes. Unknown-type minutes are counted as used, to be safe."""
    return kind == "mac" and est["mac"] + est["unknown"] + cap <= FREE_MAC_MINUTES


def line(est):
    return (f"Codemagic {est['month']} (estimated): {est['mac']} Mac min ({FREE_MAC_MINUTES} free), "
            f"{est['linux']} Linux min, {est['unknown']} unknown-type min = about ${est['spend']:.2f} "
            f"of ${THRESHOLD:.0f}")


def slow_hash(text, salt=None):
    """"<salt>$<hash>" with scrypt: about 128 MB and a good part of a second for every guess."""
    salt = salt or secrets.token_hex(16)
    digest = hashlib.scrypt(text.encode(), salt=bytes.fromhex(salt), n=2 ** 17, r=8, p=1, maxmem=2 ** 28, dklen=32)
    return f"{salt}${digest.hex()}"


def _matches(text, stored):
    return hmac.compare_digest(slow_hash(text, stored.split("$")[0]), stored)


def _retired(phrase):
    # RETIRED_HASH was made from the old passcode's SHA-256, so the passcode itself wasn't needed.
    return _matches(hashlib.sha256(phrase.encode()).hexdigest(), RETIRED_HASH)


def override_ok(env=os.environ):
    phrase = env.get("DECANTI_SPEND_OVERRIDE", "").strip()
    if not phrase or not OVERRIDE_HASH:
        return False
    try:
        return _matches(phrase, OVERRIDE_HASH) and not _retired(phrase)
    except Exception:  # a damaged hash, or a Python without scrypt: refuse
        return False


def check_start(workflow_id, get=_get, env=os.environ, codemagic_yaml=None, now=None):
    """Call before POST /builds. Prints the month's estimate; raises GuardError to stop the start."""
    now = now or datetime.now(timezone.utc)
    try:
        builds = fetch_builds(get)
        est = month_estimate(builds, now, codemagic_yaml)
        cap, kind = workflow_cap(workflow_id, codemagic_yaml)
        worst = projected(est, cap, kind)
        running = [b for b in builds if b.get("status") not in DONE]
        recent = [b for b in builds
                  if (b.get("createdAt") or b.get("startedAt") or "") and
                  _parse(b.get("createdAt") or b["startedAt"]) > now - timedelta(hours=24)]
    except GuardError:
        raise
    except Exception as e:  # fail closed
        raise GuardError(f"Couldn't read Codemagic usage ({type(e).__name__}: {e}); not starting a build") from e
    print(f"{line(est)}. Starting {workflow_id} could add up to {cap} min "
          f"(worst case about ${worst:.2f} for the month). Builds in the last 24h: {len(recent)} of {MAX_STARTS_PER_DAY}.",
          flush=True)
    reasons = []
    if running:
        ids = ", ".join(f"{b['_id']} ({b.get('fileWorkflowId')}, {b.get('status')})" for b in running[:3])
        reasons.append(f"another build is still queued or running: {ids}")
    free = fits_free(est, cap, kind)
    if len(recent) >= MAX_STARTS_PER_DAY and free:
        left = FREE_MAC_MINUTES - est["mac"] - est["unknown"]
        print(f"{len(recent)} builds in the last 24h, past the daily limit of {MAX_STARTS_PER_DAY}, but "
              f"{workflow_id}'s worst case ({cap} min) fits in the {left} free Mac min left this month, so it's allowed.",
              flush=True)
    elif len(recent) >= MAX_STARTS_PER_DAY:
        reasons.append(f"{len(recent)} builds started in the last 24 hours (limit {MAX_STARTS_PER_DAY}; "
                       f"free Mac minutes don't cover {workflow_id}'s worst case of {cap} min)")
    if worst >= THRESHOLD:
        reasons.append(f"the month's estimated spend could reach about ${worst:.2f}, past the ${THRESHOLD:.0f} limit")
    if not reasons:
        return est
    if override_ok(env):
        print(f"!! OVERRIDE ACCEPTED, starting {workflow_id} anyway: " + "; ".join(reasons), flush=True)
        return est
    raise GuardError(f"Stopped, not starting {workflow_id}: " + "; ".join(reasons) +
                     (". Tell Matt. Only his passcode, typed in chat, overrides this (docs/SPEND_OVERRIDE.md)."
                      if OVERRIDE_HASH else
                      ". Tell Matt. No override passcode is set, so nothing overrides this (docs/SPEND_OVERRIDE.md)."))


def report():
    try:
        print(line(month_estimate(fetch_builds())))
        return 0
    except Exception as e:
        print(f"Couldn't read Codemagic usage: {e}", file=sys.stderr)
        return 1


def passcode_problem(phrase):
    """Why a new passcode can't be used, or None."""
    if len(phrase) < MIN_PASSCODE:
        return f"Use at least {MIN_PASSCODE} characters."
    if phrase.isdigit() or len(set(phrase.lower())) < 8:
        return "Too easy to guess. Let your password manager make one."
    if not (phrase.isascii() and phrase.isprintable()):
        return "Use plain letters, digits, spaces and punctuation, so every keyboard types it the same way."
    if _retired(phrase):
        return "That passcode was used before. Choose a new one."
    return None


def newhash():
    """Turn a typed passcode into the OVERRIDE_HASH line. Never prints or saves the passcode."""
    if not hasattr(hashlib, "scrypt"):
        print("This Python has no scrypt. Use one from python.org or Homebrew.", file=sys.stderr)
        return 1
    if not sys.stdin.isatty():
        print("Run this in a terminal and type the passcode there; it can't be piped in.", file=sys.stderr)
        return 1
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)  # never fall back to showing what is typed
        try:
            phrase = getpass.getpass("New passcode (nothing shows as you type): ").strip()
            again = getpass.getpass("The same passcode again: ").strip()
        except getpass.GetPassWarning:
            print("This terminal can't hide what you type. Use another one.", file=sys.stderr)
            return 1
        except (KeyboardInterrupt, EOFError):
            print("\nStopped. Nothing was made.", file=sys.stderr)
            return 1
    problem = "The two don't match." if phrase != again else passcode_problem(phrase)
    if problem:
        print(f"{problem} Nothing was made; run it again.", file=sys.stderr)
        return 1
    print("Safe to share. Put this line in scripts/codemagic/spend_guard.py:")
    print(f'OVERRIDE_HASH = "{slow_hash(phrase)}"')
    return 0


def selftest():
    global OVERRIDE_HASH, RETIRED_HASH
    now = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)

    def b(start, mins, inst, status="finished", wf="w", created=None):
        s = datetime.fromisoformat(start)
        return {"_id": "id" + start[:10] + str(mins), "startedAt": s.isoformat(), "createdAt": created or s.isoformat(),
                "finishedAt": (s + timedelta(minutes=mins, seconds=1)).isoformat(), "instanceType": inst,
                "status": status, "fileWorkflowId": wf}

    def pages(builds_by_page):
        def get(url):
            if url == "/apps":
                return {"applications": [{"_id": "a"}]}
            n = int(url.split("page=")[1]) if "page=" in url else 0
            nxt = f"/builds?appId=a&page={n + 1}" if n + 1 < len(builds_by_page) else None
            return {"builds": builds_by_page[n], "nextPageUrl": nxt}
        return get

    yml = os.path.join(os.environ.get("TMPDIR", "/tmp"), "spend_guard_selftest.yaml")
    open(yml, "w").write("workflows:\n  big-mac:\n    name: x\n    max_build_duration: 120\n    instance_type: mac_mini_m2\n"
                         "  small-linux:\n    max_build_duration: 20\n    instance_type: linux_x2\n")
    assert workflow_cap("big-mac", yml) == (120, "mac") and workflow_cap("small-linux", yml) == (20, "linux")
    assert workflow_cap("missing", yml) == (DEFAULT_CAP, "unknown")

    # pricing, pagination, month boundary, rounding up, unknown types
    old = b("2026-11-30T10:00:00+00:00", 300, "mac_mini_m2")
    m1 = [b("2026-12-01T10:00:00+00:00", 100, "mac_mini_m2")]
    m2 = [b("2026-12-02T10:00:00+00:00", 200, "mac_mini_m2"), old]
    m3 = [b("2026-12-03T10:00:00+00:00", 10, "linux_x2"), b("2026-12-03T11:00:00+00:00", 5, None)]
    est = month_estimate(fetch_builds(pages([m1, m2, m3])), now, yml)
    assert (est["mac"], est["linux"], est["unknown"]) == (302, 11, 6), est
    assert est["spend"] == round((302 - 250) * 0.095 + 11 * 0.045 + 6 * 0.095, 2), est

    # a build still queued or running counts at its full cap
    queued = {"_id": "q", "status": "queued", "createdAt": "2026-12-19T11:59:00+00:00", "fileWorkflowId": "big-mac", "instanceType": None}
    assert month_estimate([queued], now, yml)["mac"] == 120
    running = b("2026-12-19T11:50:00+00:00", 0, "mac_mini_m2", "building", "big-mac")
    running.pop("finishedAt")
    assert month_estimate([running], now, yml)["mac"] == 120

    quiet = pages([[b("2026-12-01T10:00:00+00:00", 10, "mac_mini_m2")]])
    check_start("small-linux", quiet, {}, yml, now)                         # allowed

    def refused(get, env=None, wf="small-linux"):
        try:
            check_start(wf, get, env or {}, yml, now)
        except GuardError as e:
            return str(e)
        return None

    # 1. another build still running
    assert "still queued or running" in refused(pages([[queued]]))
    # 2. ten builds in 24 hours
    day = [b(f"2026-12-19T0{i}:00:00+00:00", 1, "mac_mini_m2") for i in range(1, 10)]
    check_start("small-linux", pages([day]), {}, yml, now)                  # 9 in a day: allowed
    day.append(b("2026-12-19T10:00:00+00:00", 1, "mac_mini_m2"))
    assert "last 24 hours" in refused(pages([day]))
    # ...unless the build is free: a Mac build whose worst case fits in the free Mac minutes
    check_start("big-mac", pages([day]), {}, yml, now)                      # 20 min used + 120 <= 250: allowed
    used = day + [b("2026-12-02T10:00:00+00:00", 110, "mac_mini_m2")]       # 20 + 111 = 131 used, + 120 > 250
    assert "last 24 hours" in refused(pages([used]), wf="big-mac")
    edge = day + [b("2026-12-02T10:00:00+00:00", 109, "mac_mini_m2")]       # 20 + 110 = 130 used, + 120 = 250: allowed
    check_start("big-mac", pages([edge]), {}, yml, now)
    unknown = day + [b("2026-12-02T10:00:00+00:00", 110, None)]             # unknown minutes count as used
    assert "last 24 hours" in refused(pages([unknown]), wf="big-mac")
    assert refused(pages([day]), wf="missing")                              # unknown workflow: never free
    assert "still queued or running" in refused(pages([day + [queued]]), wf="big-mac")  # one at a time, free or not
    assert fits_free({"mac": 0, "unknown": 0}, 20, "mac") and not fits_free({"mac": 0, "unknown": 0}, 20, "linux")
    # 3. the month's spend
    heavy = pages([[b("2026-12-01T10:00:00+00:00", 700, "mac_mini_m2")]])   # 701 Mac min = $42.84
    assert month_estimate(fetch_builds(heavy), now, yml)["spend"] < THRESHOLD
    assert "limit" in refused(heavy, wf="big-mac")
    check_start("small-linux", heavy, {}, yml, now)                         # +20 Linux min: still under

    # override, with a throwaway passcode: only the right one, only exactly
    code = "throwaway passcode for tests"
    right = {"DECANTI_SPEND_OVERRIDE": code}
    shipped = OVERRIDE_HASH, RETIRED_HASH
    try:
        OVERRIDE_HASH = ""                                                  # none set: every override is refused
        for env in ({}, {"DECANTI_SPEND_OVERRIDE": ""}, right):
            assert not override_ok(env) and "No override passcode is set" in refused(heavy, env, "big-mac"), env
        OVERRIDE_HASH = slow_hash(code)
        assert code not in OVERRIDE_HASH and OVERRIDE_HASH != slow_hash(code), "not salted"
        for wrong in ("", "x", code[:-1], code + "x", code.upper(), hashlib.sha256(code.encode()).hexdigest(), OVERRIDE_HASH):
            assert refused(heavy, {"DECANTI_SPEND_OVERRIDE": wrong}, "big-mac"), wrong
        assert override_ok({"DECANTI_SPEND_OVERRIDE": f" {code} "})
        check_start("big-mac", heavy, right, yml, now)
        check_start("small-linux", pages([[queued]]), right, yml, now)
        assert refused(lambda u: {"applications": []}, right), "an override never replaces reading the usage"
        assert passcode_problem(code) is None and passcode_problem("short") and passcode_problem("contraseña muy larga")
        for weak in ("a" * 16, "1234567890123456", "passwordpassword"):
            assert "easy to guess" in passcode_problem(weak), weak
        RETIRED_HASH = slow_hash(hashlib.sha256(code.encode()).hexdigest())  # retired: refused even when it is set
        assert not override_ok(right) and "before" in passcode_problem(code)
        RETIRED_HASH = shipped[1]
        for damaged in ("x", "$", "zz$00", code):
            OVERRIDE_HASH = damaged
            assert not override_ok(right), damaged
    finally:
        OVERRIDE_HASH, RETIRED_HASH = shipped

    # fail closed when the list can't be read
    def broken(url):
        raise OSError("network down")
    emptied = lambda u: {"applications": [{"_id": "a"}]} if u == "/apps" else {"builds": [], "nextPageUrl": None}
    for g in (broken, lambda u: {"applications": []}, lambda u: {"applications": [{"_id": "a"}], "builds": "nope"}, emptied):
        assert refused(g), "started when the build list couldn't be read"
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
    sys.exit({"report": report, "selftest": selftest, "newhash": newhash}.get(cmd, lambda: print(__doc__) or 2)())
