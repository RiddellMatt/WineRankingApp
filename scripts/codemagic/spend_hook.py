#!/usr/bin/env python3
"""PreToolUse hook (wired in .claude/settings.json): keep Codemagic builds behind the spend guard.

Builds may only start through scripts/codemagic/native_checks.py and
scripts/asc/run.py, which call spend_guard.check_start first. This hook, which
the harness runs before Bash, Write and Edit calls, denies the other routes:

  - a command that POSTs to api.codemagic.io (curl, python, node...) outside those scripts;
  - a command that runs some other script file which does;
  - a command that mentions DECANTI_SPEND_OVERRIDE_SHA256 (only Matt sets that hash);
  - writing a script that starts Codemagic builds anywhere but those two files.

It asks Matt first before editing the guard, this hook or the settings that wire
it in. GETs (reading builds, artifacts and usage) are untouched.

It can't see code that builds the request in pieces or writes a script to disk by
some route the harness doesn't report, so it raises the cost of getting around the
guard; it doesn't make it impossible. The hard backstop is the card on the account.
"""
import json
import os
import re
import sys

ROOT = os.environ.get("CLAUDE_PROJECT_DIR") or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
STARTERS = {"scripts/codemagic/native_checks.py", "scripts/asc/run.py", "scripts/codemagic/spend_guard.py"}
# Files that mention the API and its patterns without starting builds: this hook and the guard's test.
EXEMPT = STARTERS | {"scripts/codemagic/spend_hook.py", "scripts/spend-guard.test.ts"}
PROTECTED = {"scripts/codemagic/spend_guard.py", "scripts/codemagic/spend_hook.py",
             ".claude/settings.json", ".claude/settings.local.json"}
HOST = "api.codemagic.io"
STARTS_A_BUILD = re.compile(r"POST|PUT\b|PATCH|DELETE|\s-d\s|--data|--json|\.post\(|Request\([^)]*\bdata\s*=", re.I)
WRITES = re.compile(r"sed\s+-[a-z]*i|\btee\b|(?<![0-9&])>>?(?!&)|\bmv\b|\bcp\b|\brm\b|\bchmod\b|truncate|perl\s+-[a-z]*i|write_text|write\(|open\(|\bgit\s+(checkout|restore|reset|apply|stash)\b", re.I)


def decide(tool, inp):
    rel = lambda p: os.path.relpath(os.path.abspath(os.path.join(ROOT, p)), ROOT) if p else ""
    if tool == "Bash":
        cmd = inp.get("command", "")
        if "SPEND_OVERRIDE_SHA256" in cmd:
            return "deny", "Only Matt sets DECANTI_SPEND_OVERRIDE_SHA256 (the spend override hash). Don't set or change it in a command."
        if HOST in cmd and STARTS_A_BUILD.search(cmd) and not any(s in cmd for s in STARTERS):
            return "deny", ("Start Codemagic builds only through scripts/codemagic/native_checks.py or scripts/asc/run.py: "
                            "they check the month's spend first (scripts/codemagic/spend_guard.py). Reading with GET is fine.")
        for token in re.findall(r"[\w./-]+\.(?:py|sh|js|mjs|cjs|ts)\b", cmd):
            path = os.path.join(ROOT, token) if not os.path.isabs(token) else token
            if rel(path) in EXEMPT or not os.path.isfile(path):
                continue
            try:
                text = open(path, errors="ignore").read()
            except OSError:
                continue
            if HOST in text and STARTS_A_BUILD.search(text):
                return "deny", f"{token} calls the Codemagic API to start builds without the spend guard. Use the sanctioned scripts."
        if any(p in cmd for p in PROTECTED) and WRITES.search(cmd):
            return "ask", "This command may change the Codemagic spend guard, its hook or the settings that wire it in. Matt approves changes to these."
    elif tool in {"Write", "Edit", "NotebookEdit", "MultiEdit"}:
        path = rel(inp.get("file_path") or inp.get("notebook_path") or "")
        text = " ".join(str(inp.get(k, "")) for k in ("content", "new_string", "new_source"))
        if path in PROTECTED:
            return "ask", f"{path} is part of the Codemagic spend guard. Matt approves changes to it."
        if path not in EXEMPT and HOST in text and STARTS_A_BUILD.search(text):
            return "deny", "Don't write code that starts Codemagic builds outside the spend-guarded scripts (native_checks.py, asc/run.py)."
    return None, ""


def main():
    try:
        data = json.load(sys.stdin)
        verdict, reason = decide(data.get("tool_name", ""), data.get("tool_input") or {})
    except Exception as e:  # a hook bug must not block all work; the scripts still guard themselves
        print(f"spend_hook: {type(e).__name__}: {e}", file=sys.stderr)
        return 1
    if verdict:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse",
                                                 "permissionDecision": verdict,
                                                 "permissionDecisionReason": reason}}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
