#!/usr/bin/env python3
"""Run App Store Connect API requests inside the Codemagic `asc-ops` workflow.

Codemagic's `decanti_asc` integration supplies the key as environment
variables; the key never leaves the build machine and is never printed.

Inputs (environment variables, set when the build is started):
  ASC_REQUESTS      JSON array of {"method", "path", "body"?, "pages"?}.
                    path is relative to https://api.appstoreconnect.apple.com,
                    e.g. "/v1/apps/6829230183/appStoreVersions".
                    pages (GET only): follow links.next up to this many pages.
                    {"report": "installs", "app", "days"?} instead reads installs by
                    source type and campaign link (install_report.py; reads only).
  ASC_ALLOW_WRITES  Must be "yes" for any method other than GET. Claude sets it
                    only after the owner approves the exact write in chat.

Output: one block per request with the status code and the JSON response.
The run stops at the first failed request, so later writes never run on a
half-applied change.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.request

import jwt  # PyJWT, installed by the workflow

import install_report

BASE = "https://api.appstoreconnect.apple.com"
WRITE_METHODS = {"POST", "PATCH", "DELETE"}
MAX_OUTPUT_CHARS = 60_000


def private_key() -> str:
    """Return the .p8 key as PEM, whatever shape the integration delivered."""
    key = os.environ["APP_STORE_CONNECT_PRIVATE_KEY"].strip().strip('"')
    # Codemagic CLI tools convention: "@env:NAME" or "@file:/path".
    for _ in range(3):
        if key.startswith("@env:"):
            key = os.environ.get(key[5:], "").strip()
        elif key.startswith("@file:"):
            with open(os.path.expanduser(key[6:])) as f:
                key = f.read().strip()
    if not key.startswith("-----") and os.path.isfile(key):
        with open(key) as f:
            key = f.read().strip()
    key = key.replace("\\n", "\n")
    if "BEGIN" not in key:
        body = "".join(key.split())
        lines = [body[i:i + 64] for i in range(0, len(body), 64)]
        key = "-----BEGIN PRIVATE KEY-----\n" + "\n".join(lines) + "\n-----END PRIVATE KEY-----"
    elif "\n" not in key:
        head, rest = key.split("-----BEGIN PRIVATE KEY-----", 1)
        body, tail = rest.split("-----END PRIVATE KEY-----", 1)
        body = "".join(body.split())
        lines = [body[i:i + 64] for i in range(0, len(body), 64)]
        key = "-----BEGIN PRIVATE KEY-----\n" + "\n".join(lines) + "\n-----END PRIVATE KEY-----"
    return key + "\n"


def token() -> str:
    key = private_key()
    now = int(time.time())
    return jwt.encode(
        {"iss": os.environ["APP_STORE_CONNECT_ISSUER_ID"], "iat": now,
         "exp": now + 15 * 60, "aud": "appstoreconnect-v1"},
        key,
        algorithm="ES256",
        headers={"kid": os.environ["APP_STORE_CONNECT_KEY_IDENTIFIER"], "typ": "JWT"},
    )


def call(method: str, url: str, body, auth: str):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {auth}")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            raw = res.read().decode()
            return res.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as err:
        raw = err.read().decode()
        try:
            return err.code, json.loads(raw)
        except ValueError:
            return err.code, raw


def run_report(entry: dict, auth: str) -> int:
    def get(path: str):
        status, payload = call("GET", path if path.startswith(BASE) else BASE + path, None, auth)
        if status >= 400:
            raise install_report.ReportError(f"status {status} for {path.split('?')[0]}\n{json.dumps(payload)}")
        return payload

    def download(url: str) -> bytes:
        # Apple's file link is signed by itself: no key goes to that host, and it isn't printed.
        with urllib.request.urlopen(url, timeout=60) as res:
            return res.read()

    try:
        result = install_report.InstallReport(get, download, str(entry["app"])).read(int(entry.get("days", 7)))
    except install_report.ReportError as err:
        print(err)
        return 1
    print(install_report.as_text(result))
    print(json.dumps(result, separators=(",", ":")))
    return 0


def main() -> int:
    try:
        requests = json.loads(os.environ.get("ASC_REQUESTS", ""))
    except ValueError:
        print("ASC_REQUESTS is missing or not valid JSON", file=sys.stderr)
        return 2
    if not isinstance(requests, list) or not requests:
        print("ASC_REQUESTS must be a non-empty JSON array", file=sys.stderr)
        return 2

    allow_writes = os.environ.get("ASC_ALLOW_WRITES") == "yes"
    for i, r in enumerate(requests):
        if "report" in r:
            if r["report"] != "installs" or not str(r.get("app", "")).isdigit() or int(r.get("days", 7)) < 1:
                print(f"Request {i}: a report needs \"installs\", the app's number and at least 1 day", file=sys.stderr)
                return 2
            continue
        method = str(r.get("method", "GET")).upper()
        path = str(r.get("path", ""))
        if not path.startswith("/v"):
            print(f"Request {i}: path must start with /v1 or /v2", file=sys.stderr)
            return 2
        if method in WRITE_METHODS and not allow_writes:
            print(f"Request {i}: {method} needs ASC_ALLOW_WRITES=yes; nothing was sent",
                  file=sys.stderr)
            return 2
        if method not in WRITE_METHODS | {"GET"}:
            print(f"Request {i}: unsupported method {method}", file=sys.stderr)
            return 2

    try:
        auth = token()
    except ValueError:
        raw = os.environ.get("APP_STORE_CONNECT_PRIVATE_KEY", "")
        # Shape only, never content.
        print("Could not read the App Store Connect key. Shape:",
              {"length": len(raw), "prefix": raw.split(":", 1)[0][:6] if raw.startswith("@") else "",
               "has_BEGIN": "BEGIN" in raw,
               "real_newlines": raw.count("\n"), "escaped_newlines": raw.count("\\n"),
               "is_file": os.path.isfile(raw.strip())}, file=sys.stderr)
        return 1
    for i, r in enumerate(requests):
        if "report" in r:
            print(f"=== ASC {i} report {r['report']}")
            if run_report(r, auth):
                print(f"=== ASC stopped at request {i}")
                return 1
            continue
        method = str(r.get("method", "GET")).upper()
        url = BASE + r["path"]
        pages = max(1, int(r.get("pages", 1))) if method == "GET" else 1
        print(f"=== ASC {i} {method} {r['path']}")
        for _ in range(pages):
            status, payload = call(method, url, r.get("body"), auth)
            text = json.dumps(payload, separators=(",", ":")) if not isinstance(payload, str) else payload
            if len(text) > MAX_OUTPUT_CHARS:
                text = text[:MAX_OUTPUT_CHARS] + f"... [cut, {len(text)} chars]"
            print(f"status {status}")
            print(text)
            if status >= 400:
                print(f"=== ASC stopped at request {i}")
                return 1
            nxt = payload.get("links", {}).get("next") if isinstance(payload, dict) else None
            if not nxt:
                break
            url = nxt
    print("=== ASC done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
