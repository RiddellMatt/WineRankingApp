import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { USER_GUIDE_STEPS } from '../src/lib/userGuide.ts'
import { testParts } from './test-parts.ts'

// The simulator run's text sizes, real taps and older iOS (#611), with
// stand-ins for xcrun, maestro and the downloads: no Mac, no build.

const ROOT = new URL('..', import.meta.url).pathname
// Slow, so it runs in three parts at once.
const { test, startPart } = testParts('sim-flows')
const FLOWS = readdirSync(join(ROOT, 'mobile/flows')).map((file) => file.replace(/\.yaml$/, ''))
const LARGEST = 'accessibility-extra-extra-extra-large'
const SE = 'iPhone-SE-3rd-generation'

// The app with a stand-in server, as far as that server can tell: real requests to
// the real one (scripts/harness/standIn.mjs), at the address in the installed app.
const APP = `
import glob, json, os, plistlib, re, sys, urllib.error, urllib.request
root, env = os.environ["FAKE_ROOT"], os.environ.get
app = open(root + "/installed").read()
found = re.search(r"http://127[.]0[.]0[.]1:[0-9]+", open(app + "/public/index.html").read())
def blocked():
    with open(app + "/Info.plist", "rb") as f: allowed = plistlib.load(f).get("NSAppTransportSecurity", {}).get("NSAllowsLocalNetworking")
    return env("FAKE_BLOCKED") == "always" or (env("FAKE_BLOCKED") == "ats" and not allowed)
def ask(method, path, body=None, token="sb_publishable_decanti-stand-in", timeout=5):
    headers = {"Origin": "capacitor://localhost", "apikey": "sb_publishable_decanti-stand-in", "Authorization": "Bearer " + token}
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    data = None if body is None else json.dumps(body).encode()
    with opener.open(urllib.request.Request(found.group() + path, data, headers, method=method), timeout=timeout) as r: return json.loads(r.read() or "null")
def opened():
    ask("GET", "/auth/v1/settings")
def first_run():
    session = ask("POST", "/auth/v1/signup", {})
    wine = {"id": "w1", "user_id": session["user"]["id"], "name": "Simulator Red", "type": "Red", "status": "tried"}
    for _ in range(int(env("FAKE_WINES", "1"))): ask("POST", "/rest/v1/wines", wine, session["access_token"])
def look_up():
    token = ask("POST", "/auth/v1/token?grant_type=password", {"email": "second@example.com", "password": "stand-in-only"})["access_token"]
    for _ in range(int(env("FAKE_LOOKUPS", "1"))): ask("POST", "/functions/v1/find-friend", {"email": "nobody@example.com"}, token)
# The flows in which the server misbehaves: their own steps, read from the file, by an app that keeps
# what it couldn't send and sends it once the server answers again. SERVER is what Maestro was given.
def play(file, server):
    state = {"mode": "normal", "tries": 0, "name": "", "queue": []}
    http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    def token(): return ask("POST", "/auth/v1/token?grant_type=refresh_token", {})["access_token"]
    # The token here lasts a second, and a busy machine can take that long to use it. It is renewed and
    # the request sent again, as the app never sends with one that ran out. Anything else is not.
    def mine(method, path, body=None):
        for left in reversed(range(20)):
            try: return ask(method, path, body, token())
            except urllib.error.HTTPError as e:
                if not left or e.code != 401 or b"JWT expired" not in e.read(): raise
    def lost():
        try: ask("POST", "/storage/v1/object/list/wine-photos", {}, timeout=0.3)
        except OSError: state["tries"] += 1
    def send():
        while state["queue"]:
            wine, gone = state["queue"].pop(0)
            if gone == "wish": ask("POST", "/rest/v1/wines", {"id": wine, "user_id": person, "name": wine, "type": "Red", "status": "wishlist"}, signed["in"])
            elif gone: mine("DELETE", "/rest/v1/wines?id=eq.%s&user_id=eq.%s" % (wine.replace(" ", "%20"), user))
            else: mine("POST", "/rest/v1/wines", {"id": wine, "user_id": user, "name": wine, "type": "Red", "status": "tried"})
    def change(wine, gone=False):
        state["queue"].append((wine, gone))
        if state["mode"] == "normal": send()
        else: lost()
    # Someone signed in: the token, once there is one. What the server drops is an app that says so.
    signed = {"in": None}
    def sign_in():
        signed["in"] = ask("POST", "/auth/v1/token?grant_type=password", {"email": state["email"], "password": state["name"]})["access_token"]
    def befriend():
        found = ask("POST", "/functions/v1/find-friend", {"email": state["name"]}, signed["in"])["profile"]
        for _ in range(int(env("FAKE_REQUESTS", "1"))):
            try: ask("POST", "/rest/v1/friendships", {"requester_id": person, "addressee_id": found["id"]}, signed["in"])
            except urllib.error.HTTPError: pass
    def photo(kept):
        ask("GET", "/auth/v1/user", None, signed["in"])
        path = "/storage/v1/object/avatars/%s/avatar.jpg" % person
        if kept: urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(found.group() + path, b"\\xff\\xd8\\xff" + b"0" * 2000, {"apikey": "sb_publishable_decanti-stand-in", "Authorization": "Bearer " + signed["in"]}, method="POST"), timeout=5).read()
        url = found.group() + path.replace("/object/", "/object/public/") + "?v=2" if kept else None
        ask("PATCH", "/rest/v1/profiles?id=eq." + person, {"avatar_url": url}, signed["in"])
    person = "22222222-2222-4222-8222-222222222222"
    def attempt(what, *given):
        try: what(*given)
        except OSError: pass
    for step in open(file).read().split("\\n---\\n")[1].splitlines():
        mode = re.search(r"SERVER [+] '/stand-in/mode[?]set=([^']+)'", step)
        if mode and not env("FAKE_NO_MODES"):
            wish = mode.group(1)
            tries = re.search("after-saves=([0-9]+)", wish)
            while tries and state["tries"] < int(tries.group(1)): lost()
            # What the app says itself once it has measured it.
            seen = re.search("after-seen=([^&]+)", wish)
            if seen and seen.group(1) != env("FAKE_MISSING"): http.open(server + "/stand-in/seen?check=" + seen.group(1), timeout=8)
            # A second instead of 100, or the test would wait that long.
            http.open(server + "/stand-in/mode?set=" + wish.replace("short-token", "short-token&seconds=1"), timeout=8)
            ask("GET", "/stand-in/phone")
            state["tries"] = 0
            state["mode"] = "normal" if wish.startswith(("normal", "short-token")) else wish
            if state["mode"] == "normal": send()
        elif "Try it first" in step and state["mode"] != "normal": attempt(opened)
        elif "Try it first" in step: user = ask("POST", "/auth/v1/signup", {})["user"]["id"]
        elif "inputText" in step: state["email"], state["name"] = state["name"], step.split('"')[1]
        elif step == '- tapOn: "[Gg]o"': attempt(sign_in)
        elif step == '- tapOn: "[Ss]end"': attempt(befriend)
        elif step == '- tapOn: "Remove photo"': attempt(photo, False)
        elif step.startswith('- tapOn: "Photo, '): attempt(photo, True)
        elif step == '- tapOn: "Add to cellar"': change(state["name"])
        elif step == '- tapOn: "Save to try"': change(state["name"], "wish")
        elif step.startswith('- tapOn: "Delete '): change(step.split('"')[1][7:], True)
if __name__ == "__main__":
    if sys.argv[1:] == ["look up"]: look_up()
    elif len(sys.argv) > 1: play(*sys.argv[1:])
    else: first_run()
`

const XCRUN = `#!/usr/bin/env python3
import json, os, subprocess, sys, time
a = sys.argv[2:]
root, env = os.environ["FAKE_ROOT"], os.environ.get
open(root + "/calls.log", "a").write(" ".join(a) + "\\n")
installed = env("FAKE_RUNTIMES", "27.2").split() + (["16.2"] if os.path.exists(root + "/downloaded") else [])
# The iPhone each runtime already has. With FAKE_NO_SE it is a 17e, and the SE's
# type exists but the runtime can't run it, as on iOS 27.
phone = env("FAKE_PHONE") or ("iPhone 17e" if env("FAKE_NO_SE") else "iPhone SE (3rd generation)")
if a[0] == "list" and "-j" in a:
    print(json.dumps({
        "devices": {"com.apple.CoreSimulator.SimRuntime.iOS-" + v.replace(".", "-"): [{"name": phone, "udid": "U-" + v}] for v in installed},
        "runtimes": [{"name": "iOS " + v, "version": v, "identifier": v, "isAvailable": True,
                      "supportedDeviceTypes": [{"identifier": "17e"}] if env("FAKE_NO_SE") else []} for v in installed],
        "devicetypes": [{"name": "iPhone SE (3rd generation)", "identifier": "se3"}, {"name": "iPhone 17e", "identifier": "17e"}],
    }))
elif a[0] == "list":
    for v in installed: print("    %s (U-%s) (Booted)" % (phone, v))
elif a[0] == "bootstatus" and env("FAKE_NO_BOOT"):
    time.sleep(30)
elif a[0] == "ui" and a[2] == "content_size":
    open(root + "/size", "w").write(a[3])
elif a[0] == "spawn" and a[2] == "defaults":
    if env("FAKE_NO_DEFAULTS"): sys.exit("defaults: could not write")
    name = root + "/defaults-" + a[4] + "-" + a[5]
    if a[3] == "write": open(name, "w").write("1" if a[7] == "true" else "0")
    else: print(open(name).read())
elif a[0] == "addmedia" and env("FAKE_NO_PHOTOS"):
    sys.exit("addmedia: busy")
elif a[0] == "addmedia" and env("FAKE_PHOTOS_HANG"):
    time.sleep(30)
elif a[0] == "install":
    if env("FAKE_NO_SERVER_INSTALL") and "stand-in" in a[2]: sys.exit("An error was encountered processing the command: install")
    open(root + "/installed", "w").write(a[2])
elif a[0] == "uninstall":
    # Not known whether a real simctl minds an app that was never there: the strict case.
    if not os.path.exists(root + "/installed") or env("FAKE_UNINSTALL_STUCK"): sys.exit("An error was encountered processing the command: uninstall")
    os.remove(root + "/installed")
elif a[0] == "get_app_container" and a[-1] == "app":
    if not os.path.exists(root + "/installed"): sys.exit("No such file or directory")
    print(open(root + "/installed").read())
elif a[0] == "get_app_container" and a[-1] == "groups":
    # The Files app's "On My iPhone".
    if env("FAKE_NO_GROUPS"): sys.exit("No such file or directory")
    print("group.com.apple.FileProvider.LocalStorage\t" + root + "/provider")
elif a[0] == "get_app_container":
    print(root + "/data")
elif a[0] == "launch" and not any(x.startswith("--stdout=") for x in a):
    # Another app, or Decanti brought back by the text-size step.
    print(a[-1] + ": 1", flush=True)
    if a[-1].startswith("com.northline"):
        px = 16 if open(root + "/size").read() == "large" or env("FAKE_RESIZE_STUCK") else 24
        with open(root + "/data/Documents/screenshot-log.txt", "a") as f:
            f.write("DECANTI_TEXT root=%s\\n" % px)
            for check in open(root + "/resized").read().split():
                if check != env("FAKE_NOT_RESIZED"): f.write("DECANTI_LAYOUT PASS check=%s root=%s bar=583\\n" % (check, px))
elif a[0] == "launch":
    out, err = (next(x.split("=", 1)[1] for x in a if x.startswith(o)) for o in ("--stdout=", "--stderr="))
    crash = env("FAKE_CRASH")
    screen = open(root + "/data/Documents/screenshot-start.txt").read()
    # Process 1 is always running; there is no process 99999999. An app that
    # dies in the flow is a real process, which the stand-in Maestro stops.
    pid = "99999999" if crash and crash != "flow" else "1"
    if crash == "flow" and screen == "cellar":
        pid = str(subprocess.Popen(["/bin/sleep", "60"], stdin=-3, stdout=-3, stderr=-3, start_new_session=True).pid)
        open(root + "/app-pid", "w").write(pid)
    if not env("FAKE_NO_PID"): print(a[-1] + ": " + pid, flush=True)
    if crash == "dyld":
        open(err, "a").write("dyld[99999999]: Library not loaded: /System/Library/Frameworks/SwiftUICore.framework/SwiftUICore\\n  Referenced from: <X> /App.app/App\\n  Reason: tried: nothing\\n")
    for pid in ("7", pid) if crash in ("report", "after", "ocr", "flow") else ():
        report = {"pid": int(pid), "termination": {"namespace": "DYLD", "indicator": "Library missing", "reasons": ["Library not loaded: for " + pid]}}
        open(root + "/App-" + pid + ".ips", "w").write('{"app_name":"App"}\\n' + json.dumps(report))
    if crash in ("dyld", "report", "silent"): sys.exit()
    # Capacitor prints nothing in Release: only the app's own file has the lines.
    if env("SIM_CONFIGURATION") == "Release": out = root + "/data/Documents/screenshot-log.txt"
    # A copy handed over by the stand-in for iOS: read, deleted, and shown in the import.
    share = root + "/data/Documents/screenshot-share.txt"
    if os.path.exists(share):
        copy = open(share).read()[len("file://"):]
        os.remove(share)
        if not env("FAKE_STANDIN_KEEPS"): os.remove(copy)
        open(out, "a").write("DECANTI_LAYOUT PASS check=shared-%s:sheet-1 root=16 bar=583\\n" % copy.rsplit(".", 1)[1])
    size = open(root + "/size").read() if os.path.exists(root + "/size") else "large"
    px = env("FAKE_ROOT_PX") or (16 if size == "large" or env("FAKE_TEXT_STUCK") else 24)
    with open(out, "a") as f:
        f.write("DECANTI_TEXT root=%s\\n" % px)
        if screen != env("FAKE_NEVER_OPENS"): f.write("DECANTI_SCREEN opened=" + screen + "\\n")
        needs = {"menu": "menu-cards", "share": "share-open", "rank": "saved-buttons", "after-save": "saved-buttons", "wine": "wine-details", "first-run": "empty-cellar"}
        if env("FAKE_LATE_BAR"): subprocess.Popen(["/bin/sh", "-c", "/bin/sleep 0.1; echo 'DECANTI_LAYOUT PASS check=%s root=%s bar=583' >> '%s'; touch '%s/measured'" % (needs[screen], px, out, root)], stdin=-3, stdout=-3, stderr=-3)
        elif screen in needs and env("FAKE_MISSING") != needs[screen]: f.write("DECANTI_LAYOUT PASS check=%s root=%s bar=583\\n" % (needs[screen], px))
        if screen in ("welcome", "welcome-offline"):
            import app
            if app.found is None or app.blocked(): f.write("DECANTI_DATA FAIL check=server-reached page=capacitor://localhost: no answer\\n")
            else:
                app.opened()
                if env("FAKE_EARLY"): app.first_run()
                if env("FAKE_MISSING") != "server-reached": f.write("DECANTI_DATA PASS check=server-reached page=capacitor://localhost\\n")
            for check in ("start-empty", "welcome"):
                if env("FAKE_MISSING") != check: f.write("DECANTI_DATA PASS check=%s\\n" % check)
        if env("FAKE_LAYOUT_FAIL"): f.write("DECANTI_LAYOUT FAIL check=x root=%s bar=583: \\"Cancel\\" is 4.0px under the tab bar\\n" % px)
        if env("FAKE_DATA_FAIL"): f.write("DECANTI_DATA FAIL check=start-empty wines=1: 1 wines are here already\\n")
        if screen == "ocr-plain":
            f.write("DECANTI_OCR_ENGINE simd=%s\\n" % env("FAKE_SIMD", "false"))
            if crash != "ocr": f.write("DECANTI_OCR_CHECK PASS core=plain ms=1 text=x\\n")
elif a[0] == "io":
    if a[2] == "recordVideo": print("Recording started", flush=True)
    open(a[-1], "w").write("png")
`
const MAESTRO = `#!/bin/sh
echo "maestro $*" >> "$FAKE_ROOT/calls.log"
[ "$1" = --version ] && exit "\${FAKE_MAESTRO_BROKEN:-0}"
for last; do :; done
name=$(basename "$last" .yaml)
[ -z "$FAKE_LATE_BAR" ] || [ -f "$FAKE_ROOT/measured" ] || exit 1
[ -f "$FAKE_ROOT/app-pid" ] && kill "$(cat "$FAKE_ROOT/app-pid")"
# Its files are where 2.14.0 puts them, copied from a real failing run: a folder
# per run, then per flow. A step that missed leaves what was on the screen, and
# the rest only comes at the end, so a flow that is stopped has no commands.json.
kept="$PWD/2026-12-26_162059/$name"
mkdir -p "$kept/takeScreenshot" "$kept/logs" "$kept/screen-hierarchy" && echo png > "$kept/takeScreenshot/open.png"
missed() { [ -n "$FAKE_NO_HIERARCHY" ] || printf '{\n  "attributes" : {\n    "text" : "%s"\n  }\n}' "$2" > "$kept/screen-hierarchy/$1.json"; }
[ -z "$FAKE_EARLY_MISS" ] || missed step-004-tapOnElement-Not_Now "Welcome"
[ "$name" = "$FAKE_FLOW_HANGS" ] && exec /bin/sleep 30
[ "$FAKE_FLOW_HANGS" = all ] && exec /bin/sleep 30
# The app's own lines: its measurements, and one "opened" for each restart.
sed -n 's/^# needs resized: //p' "$last" > "$FAKE_ROOT/resized"
log="$FAKE_ROOT/data/Documents/screenshot-log.txt"
[ -f "$log" ] || { [ -n "$(sed -n 's/^# relaunches: //p' "$last")" ] && echo "DECANTI_SCREEN opened=cellar" >> "$log"; }
for check in $(sed -n 's/^# needs: //p' "$last"); do
  [ "$check" = "$FAKE_MISSING" ] || echo "DECANTI_LAYOUT PASS check=$check root=24 bar=583" >> "$log"
done
[ -z "$FAKE_KEEPS_COPY" ] || { mkdir -p "$FAKE_ROOT/data/tmp/com.northline.decanti-Inbox" && echo x > "$FAKE_ROOT/data/tmp/com.northline.decanti-Inbox/shared-csv.csv"; }
[ "$name" != guest-first-run ] || python3 "$FAKE_ROOT/bin/app.py" || exit 1
[ "$name" != friend-not-found ] || python3 "$FAKE_ROOT/bin/app.py" "look up" || exit 1
given=$(printf '%s\n' "$@" | sed -n 's/^SERVER=//p')
! grep -q stand-in/mode "$last" || python3 "$FAKE_ROOT/bin/app.py" "$last" "$given" || exit 1
n=\${FAKE_RELAUNCHES:-$(sed -n 's/^# relaunches: //p' "$last")}
while [ "\${n:-0}" -gt 0 ]; do echo "DECANTI_SCREEN opened=cellar" >> "$log"; n=$((n - 1)); done
[ -z "$FAKE_RELAUNCH_CRASH" ] || printf '{}\\n{"pid": 4242, "termination": {"reasons": ["boom"]}}' > "$FAKE_ROOT/App-late.ips"
echo '[ ]' > "$kept/commands.json"
[ -z "$FAKE_INTRO" ] || { missed step-007-tapOnElement-Nnext UIContinuousPathIntroductionView; exit 1; }
[ "$name" != "$FAKE_FLOW_FAILS" ] || { missed step-006-assertCondition-Photo_Library "Hello picker"; exit 1; }
`

const pinnedChecksum = () => readFileSync(join(ROOT, 'scripts/sim-prepare.sh'), 'utf8').match(/^MAESTRO_SHA256=(.*)$/m)?.[1] ?? ''

function run(script: string, env: Record<string, string>, bins: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sim-flows-'))
  try {
    for (const path of ['bin', 'data', 'build/maestro/maestro/bin', `build/sim/${env.FAKE_BUILT ?? env.SIM_CONFIGURATION ?? 'Debug'}-iphonesimulator/App.app`]) mkdirSync(join(dir, path), { recursive: true })
    // The two web parts: the ordinary one, and the one scripts/stand-in-bundle.sh makes.
    const built = `build/sim/${env.FAKE_BUILT ?? env.SIM_CONFIGURATION ?? 'Debug'}-iphonesimulator/App.app`
    mkdirSync(join(dir, `${built}/public`), { recursive: true })
    const files: Record<string, string> = {
      [`${built}/Info.plist`]: '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>App</string></dict></plist>',
      [`${built}/public/index.html`]: env.FAKE_LEAK ? `http://127.0.0.1:${env.SERVER_PORT}` : 'no server', [`${built}/public/cordova.js`]: '', [`${built}/public/old.js`]: '',
      // Vite, for the second web bundle only.
      'bin/npx': '#!/bin/sh\necho "npx $*" >> "$FAKE_ROOT/calls.log"\necho "store=$VITE_REVENUECAT_IOS_API_KEY"\n[ -n "$FAKE_NO_WEB" ] || { mkdir -p "$6/assets" && echo "$VITE_TEST_SERVER" | tee "$6/assets/x.js" > "$6/index.html"; }\n',
      'bin/app.py': APP, 'bin/xcrun': XCRUN, 'bin/sleep': '#!/bin/sh\nexec /bin/sleep 0.05\n', 'bin/codesign': '#!/bin/sh\n', 'bin/xattr': '#!/bin/sh\n',
      'bin/pgrep': '#!/bin/sh\n[ -z "$FAKE_NOT_RUNNING" ]\n',
      'build/maestro/maestro/bin/maestro': MAESTRO,
      ...Object.fromEntries(Object.entries(bins).map(([name, body]) => [`bin/${name}`, `#!/bin/sh\necho "${name} $*" >> "$FAKE_ROOT/calls.log"\n${body}\n`])),
    }
    for (const [name, body] of Object.entries(files)) {
      writeFileSync(join(dir, name), body)
      chmodSync(join(dir, name), 0o755)
    }
    const done = spawnSync('bash', [join(ROOT, 'scripts', script)], {
      cwd: dir, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, CM_BUILD_DIR: dir, FAKE_ROOT: dir, OPEN_WAIT: '3', FLOW_WAIT: '10', BOOT_WAIT: '10', PHOTO_WAIT: '2', CRASH_DIR: dir, CRASH_WAIT: '1', MEASURE_WAIT: '2', ...env },
    })
    const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '')
    const seen = `screenshots/${existsSync(join(dir, 'screenshots')) ? readdirSync(join(dir, 'screenshots')).find((file) => file.endsWith('-hierarchy.log')) ?? '-' : '-'}`
    return {
      status: done.status, seen: read(seen), output: done.stdout + done.stderr, calls: read('calls.log').split('\n').filter(Boolean),
      flows: read('screenshots/flows.log').split('\n').filter((line) => line.startsWith('DECANTI_FLOW')),
      console: read('screenshots/app-console.log'), logs: existsSync(join(dir, 'screenshots')) ? readdirSync(join(dir, 'screenshots')).filter((file) => file.endsWith('.log')) : [],
      keyboardLog: read('screenshots/keyboard.log'), flowLog: read('screenshots/flows.log'), textLog: read('screenshots/text-size.log'), serverLog: read('screenshots/server.log'),
      ios: read(`${built}/Info.plist`), serverApp: { plist: read('build/stand-in/App.app/Info.plist'), files: existsSync(join(dir, 'build/stand-in/App.app/public')) ? readdirSync(join(dir, 'build/stand-in/App.app/public')).sort() : [] },
      devices: read('screenshots/devices.log'),
      provided: existsSync(join(dir, 'provider/File Provider Storage')) ? readdirSync(join(dir, 'provider/File Provider Storage')).sort() : [],
      shots: existsSync(join(dir, 'screenshots')) ? readdirSync(join(dir, 'screenshots')).filter((file) => file.endsWith('.png')) : [],
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const shoot = (env: Record<string, string>) => run('sim-screenshots.sh', { SIM_APPEARANCES: 'light', ...env })

test('a default run leaves the text size alone and starts no flow', () => {
  const out = run('sim-screenshots.sh', {})
  assert.equal(out.status, 0, out.output)
  assert.ok(!out.calls.some((call) => /content_size|maestro/.test(call)))
  assert.deepEqual(out.shots.sort(), ['light', 'dark'].flatMap((look) => ['cellar', 'add', 'recap', 'toasts'].map((screen) => `iPhone-SE-3rd-generation-${look}-${screen}.png`)).sort())
  assert.equal(out.flowLog, '')
  const prepared = run('sim-prepare.sh', {})
  assert.equal(prepared.status, 0, prepared.output)
  assert.deepEqual(prepared.calls, [])
})

test('each text size is set, logged and has to make the text larger', () => {
  const env = { SIM_SCREENS: 'menu', SIM_TEXT_SIZES: `large ${LARGEST}` }
  const out = shoot(env)
  assert.equal(out.status, 0, out.output)
  assert.deepEqual(out.calls.filter((call) => call.includes('content_size')), [`ui U-27.2 content_size large`, `ui U-27.2 content_size ${LARGEST}`])
  assert.match(out.textLog, /large: root font size 16 px[\s\S]*large: root font size 24 px/)
  assert.equal(out.shots.length, 2)
  const stuck = shoot({ ...env, FAKE_TEXT_STUCK: '1' })
  assert.equal(stuck.status, 1)
  assert.match(stuck.output, /was asked for, but the app's text is not that size \(root 16 px, expected root > 16\)/)
})

test('a flow ends in one PASS or FAIL line per text size, and one FAIL fails the run', () => {
  const env = { SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar menu-reminder', SIM_TEXT_SIZES: `large ${LARGEST}` }
  const good = shoot(env)
  assert.equal(good.status, 0, good.output)
  assert.deepEqual(good.flows, ['large', LARGEST].flatMap((size) => ['tab-bar', 'menu-reminder'].map((name) => `DECANTI_FLOW PASS name=${name} size=${size} device=${SE}`)))
  assert.equal(good.calls.filter((call) => call.startsWith('uninstall')).length, 2, 'only the fresh flow reinstalls')
  assert.ok(good.shots.some((shot) => shot.endsWith('flow-tab-bar-open.png')))
  assert.match(good.calls.find((call) => call.startsWith('maestro')) ?? '', /^maestro --device U-27\.2 --no-ansi test -e SERVER=http:\/\/127\.0\.0\.1:\d+ --test-output-dir .* .*mobile\/flows\/tab-bar\.yaml$/)

  const bad = shoot({ ...env, SIM_TEXT_SIZES: '', FAKE_FLOW_FAILS: 'tab-bar' })
  assert.equal(bad.status, 1)
  assert.deepEqual(bad.flows, [`DECANTI_FLOW FAIL name=tab-bar size=default device=${SE}`, `DECANTI_FLOW PASS name=menu-reminder size=default device=${SE}`])
  assert.match(bad.output, /Maestro stopped with exit code 1/)
})

test('what Maestro could see is kept when a flow fails or is stopped, and a run without it says so', () => {
  const env = { SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar', FLOW_WAIT: '3' }
  const failed = shoot({ ...env, FAKE_FLOW_FAILS: 'tab-bar', FAKE_EARLY_MISS: '1' })
  assert.match(failed.seen, /^== step-004-tapOnElement-Not_Now\.json\n[\s\S]*"Welcome"[\s\S]*\n== step-006-assertCondition-Photo_Library\.json\n[\s\S]*"Hello picker"/)
  assert.match(failed.output, new RegExp(`exit code 1; its log is ${SE}-flow-tab-bar\\.log; what was on screen when a step missed is in ${SE}-flow-tab-bar-hierarchy\\.log\\.`))
  // Stopped: only an earlier miss was written by then.
  const stopped = shoot({ ...env, FAKE_FLOW_HANGS: 'tab-bar', FAKE_EARLY_MISS: '1' })
  assert.match(stopped.seen, /^== step-004-[\s\S]*"Welcome"/)
  assert.match(stopped.output, /timed out after 3 seconds; what was on screen when a step missed is in \S+-hierarchy\.log\./)
  for (const none of [{ FAKE_FLOW_FAILS: 'tab-bar', FAKE_NO_HIERARCHY: '1' }, { FAKE_FLOW_HANGS: 'tab-bar' }]) {
    const out = shoot({ ...env, ...none })
    assert.equal(out.status, 1)
    assert.match(out.output, /; no view of the screen was saved\./)
    assert.ok(!out.logs.some((file) => file.includes('hierarchy')), 'an empty file would look like an empty screen')
  }
  assert.ok(!shoot(env).logs.some((file) => file.includes('hierarchy')))
})

test('a run with flows switches off the slide-to-type introduction before the app starts, and names it if it shows', () => {
  const env = { SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar' }
  const good = shoot(env)
  assert.equal(good.status, 0, good.output)
  const writes = good.calls.filter((call) => /^spawn \S+ defaults write /.test(call))
  assert.deepEqual(writes, [
    'spawn U-27.2 defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true',
    'spawn U-27.2 defaults write com.apple.keyboard.ContinuousPath KeyboardContinuousPathEnabled -bool false',
  ])
  assert.ok(good.calls.indexOf(writes[1]) < good.calls.findIndex((call) => call.startsWith('launch ')))
  // A flow with the server launches the app earlier, to see that the app reaches it.
  const served = shoot({ ...env, SIM_FLOWS: 'friend-not-found' })
  assert.equal(served.status, 0, served.output)
  assert.ok(served.calls.indexOf(writes[1]) >= 0)
  assert.ok(served.calls.indexOf(writes[1]) < served.calls.findIndex((call) => call.startsWith('launch ')), 'set before the server check launches the app')
  assert.match(good.keyboardLog, /DidShowContinuousPathIntroduction to true, reads back 1\n.*KeyboardContinuousPathEnabled to false, reads back 0\n/)
  assert.ok(!good.output.includes('was over the keyboard'))
  // A simulator that refuses the settings still runs the flow, and says so.
  const refused = shoot({ ...env, FAKE_NO_DEFAULTS: '1' })
  assert.equal(refused.status, 0, refused.output)
  assert.match(refused.keyboardLog, /couldn't set com\.apple\.keyboard\.preferences DidShowContinuousPathIntroduction to true/)
  const covered = shoot({ ...env, FAKE_INTRO: '1' })
  assert.equal(covered.status, 1)
  assert.match(covered.output, /slide-to-type introduction \(UIContinuousPathIntroductionView\) was over the keyboard when a step missed/)
  // Screens alone type nothing, so nothing is set for them.
  assert.ok(!shoot({ SIM_SCREENS: 'menu' }).calls.some((call) => call.startsWith('spawn ') && call.includes(' defaults ')))
  const flow = readFileSync(join(ROOT, 'mobile/flows/friend-not-found.yaml'), 'utf8')
  assert.equal([...flow.matchAll(/id: "UIContinuousPathIntroductionView"/g)].length, 2, 'seen and tapped by its own identifier')
  assert.ok(flow.indexOf('UIContinuousPathIntroductionView') < flow.indexOf('- tapOn: "[Nn]ext'))
})

test('text that did not grow fails the flow too', () => {
  const out = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar', SIM_TEXT_SIZES: LARGEST, FAKE_TEXT_STUCK: '1' })
  assert.equal(out.status, 1)
  assert.deepEqual(out.flows, [`DECANTI_FLOW FAIL name=tab-bar size=${LARGEST} device=${SE}`])
  assert.ok(!out.calls.some((call) => call.startsWith('maestro')))
})

test('a stuck flow is stopped, and after two the rest are failed unrun', () => {
  const env = { SIM_SCREENS: 'none', FLOW_WAIT: '3' }
  const one = shoot({ ...env, SIM_FLOWS: 'after-save tab-bar', FAKE_FLOW_HANGS: 'after-save' })
  assert.equal(one.status, 1)
  assert.match(one.output, /after-save at text size default: Maestro timed out after 3 seconds/)
  assert.deepEqual(one.flows, [`DECANTI_FLOW FAIL name=after-save size=default device=${SE}`, `DECANTI_FLOW PASS name=tab-bar size=default device=${SE}`])
  const all = shoot({ ...env, SIM_FLOWS: 'after-save tab-bar menu-taste', FAKE_FLOW_HANGS: 'all' })
  assert.match(all.output, /menu-taste at text size default: not run, because the two flows before it timed out/)
  assert.equal(all.flows.length, 3)
})

test('a screen that never opens, and a simulator that never boots, are named', () => {
  const flow = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar', FAKE_NEVER_OPENS: 'cellar' })
  assert.equal(flow.status, 1)
  assert.match(flow.output, /the screen 'cellar' never opened within 3 seconds/)
  const shot = shoot({ SIM_SCREENS: 'menu', FAKE_NEVER_OPENS: 'menu' })
  assert.equal(shot.status, 1)
  assert.match(shot.output, /light menu: the screen 'menu' never opened within 3 seconds, so \S+-light-menu\.png may show another screen/)
  const boot = shoot({ SIM_SCREENS: 'menu', FAKE_NO_BOOT: '1' })
  assert.equal(boot.status, 1)
  assert.match(boot.output, /The simulator iPhone-SE-3rd-generation didn't boot within 10 seconds/)
})

test('a mistake in the options stops the run before the build', () => {
  for (const [env, why] of [
    [{ SIM_FLOWS: 'tabbar' }, /there is no flow 'tabbar'/],
    [{ SIM_TEXT_SIZES: 'huge' }, /'huge' isn't a simulator text size/],
    [{ SIM_RUNTIME: 'iOS 16' }, /SIM_RUNTIME takes an iOS version/],
    [{ SIM_SCREENS: 'none' }, /nothing to check/],
  ] as const) {
    const out = run('sim-prepare.sh', env)
    assert.equal(out.status, 1)
    assert.match(out.output, why)
  }
})

test('Maestro is used only when its checksum is the pinned one', () => {
  const asked = { SIM_FLOWS: 'tab-bar' }
  const java = { java: 'exit 0' }
  const altered = run('sim-prepare.sh', asked, { ...java, curl: 'while [ "$1" != -o ]; do shift; done; echo altered > "$2"', unzip: 'exit 0' })
  assert.equal(altered.status, 1)
  assert.match(altered.output, /wrong checksum, so it wasn't used/)
  assert.ok(!altered.calls.some((call) => call.startsWith('unzip')))
  const offline = run('sim-prepare.sh', asked, { ...java, curl: 'exit 22' })
  assert.equal(offline.status, 1)
  assert.match(offline.output, /Maestro couldn't be downloaded from https:\/\/github\.com\/mobile-dev-inc\/maestro\/releases\/download\/cli-/)
  const pinned = readFileSync(join(ROOT, 'scripts/sim-prepare.sh'), 'utf8').match(/^MAESTRO_SHA256=(.*)$/m)?.[1] ?? ''
  assert.match(pinned, /^[0-9a-f]{64}$/)
  const good = run('sim-prepare.sh', asked, { ...java, curl: 'while [ "$1" != -o ]; do shift; done; echo x > "$2"', shasum: `echo "${pinned}  zip"`, unzip: 'exit 0' })
  assert.equal(good.status, 0, good.output)
})

test('an older iOS is downloaded when missing and never swapped for the newest', () => {
  const asked = { SIM_RUNTIME: '16.2' }
  const got = run('sim-prepare.sh', asked, { xcodebuild: 'touch "$FAKE_ROOT/downloaded"' })
  assert.equal(got.status, 0, got.output)
  assert.ok(got.calls.includes('xcodebuild -downloadPlatform iOS -buildVersion 16.2'))
  assert.ok(!run('sim-prepare.sh', { ...asked, FAKE_RUNTIMES: '16.2 27.2' }, { xcodebuild: '' }).calls.some((call) => call.startsWith('xcodebuild')))
  const failed = run('sim-prepare.sh', asked, { xcodebuild: 'exit 70' })
  assert.equal(failed.status, 1)
  assert.match(failed.output, /iOS 16\.2 couldn't be installed, so nothing was checked/)

  const old = shoot({ ...asked, SIM_SCREENS: 'cellar', FAKE_RUNTIMES: '16.2 27.2' })
  assert.equal(old.status, 0, old.output)
  assert.ok(old.calls.some((call) => call.startsWith('launch ') && call.includes('U-16.2')))
  const missing = shoot({ ...asked, SIM_SCREENS: 'cellar' })
  assert.equal(missing.status, 1)
  assert.match(missing.output, /No simulator for 'iPhone SE' on iOS 16\.2/)
  assert.ok(!missing.calls.some((call) => call.startsWith('launch ')))
})

const SHARE = { SIM_SCREENS: 'none', SIM_FLOWS: 'share-file' }
const FOUR = ['csv', 'tsv', 'xlsx', 'zip']
const shareLines = (log: string) => log.split('\n').filter((line) => line.startsWith('DECANTI_SHARE_'))

test('a share flow puts its files in the Files app, and passes only when the app kept no copy', () => {
  const good = shoot(SHARE)
  assert.equal(good.status, 0, good.output)
  assert.deepEqual(good.provided, FOUR.map((type) => `shared-${type}.${type}`))
  assert.deepEqual(shareLines(good.flowLog), ['DECANTI_SHARE_INBOX PASS name=share-file'])

  const kept = shoot({ ...SHARE, FAKE_KEEPS_COPY: '1' })
  assert.equal(kept.status, 1)
  assert.deepEqual(kept.flows, [`DECANTI_FLOW FAIL name=share-file size=default device=${SE}`])
  assert.match(kept.flowLog, /DECANTI_SHARE_INBOX FAIL name=share-file: tmp\/com\.northline\.decanti-Inbox\/shared-csv\.csv/)

  // An empty Inbox alone is no pass: each file has to have reached the import.
  const never = shoot({ ...SHARE, FAKE_MISSING: 'shared-tsv:sheet-2' })
  assert.equal(never.status, 1)
  assert.match(never.output, /never logged a PASS for: shared-tsv:sheet-2\./)
})

test('a failed share flow still records what the app does with each file, and stays failed', () => {
  const out = shoot({ ...SHARE, FAKE_FLOW_FAILS: 'share-file' })
  assert.equal(out.status, 1)
  assert.deepEqual(out.flows, [`DECANTI_FLOW FAIL name=share-file size=default device=${SE}`])
  assert.ok(out.calls.some((call) => /^openurl U-27\.2 file:\/\/.*File%20Provider%20Storage\/shared-csv\.csv$/.test(call)), out.calls.join('\n'))
  assert.match(out.flowLog, /DECANTI_SHARE_OPENURL FAIL name=share-file type=csv: the import didn't open/)
  assert.deepEqual(shareLines(out.flowLog).filter((line) => line.includes('STANDIN')), FOUR.map((type) => `DECANTI_SHARE_STANDIN PASS name=share-file type=${type}`))

  const keeps = shoot({ ...SHARE, FAKE_FLOW_FAILS: 'share-file', FAKE_STANDIN_KEEPS: '1' })
  assert.deepEqual(shareLines(keeps.flowLog).filter((line) => line.includes('STANDIN')), FOUR.map((type) => `DECANTI_SHARE_STANDIN FAIL name=share-file type=${type}`))
})

test('a share flow fails, unrun, on a simulator whose Files folder is not found', () => {
  const out = shoot({ ...SHARE, FAKE_NO_GROUPS: '1', SIM_DEVICES_DIR: '/nowhere' })
  assert.equal(out.status, 1)
  assert.match(out.output, /the Files app's folder wasn't found on this simulator/)
  assert.ok(!out.calls.some((call) => call.startsWith('maestro')))
})

// The flow can't be replayed here (it is all Files and the share sheet), so its shape is held: Decanti is looked
// for along the row and behind "More", and a .csv has to turn up in both by those steps before an absence counts.
test('share-not-offered looks everywhere share-one.yaml would, with a .csv as its control', () => {
  const read = (path: string) => readFileSync(join(ROOT, `mobile/${path}.yaml`), 'utf8')
  const look = read('flow-parts/look-for-decanti')
  assert.match(look, /while:\n +notVisible: "More"\n +commands:\n +- swipe:[\s\S]*direction: LEFT/)
  assert.match(look, /\n- tapOn: "More"\n[\s\S]*visible: "Apps\|Suggestions"[\s\S]*direction: UP[\s\S]*output\.inMore = true/)
  assert.equal(look.match(/output\.inRow = true/g)?.length, 2)
  const flow = read('flows/share-not-offered')
  const steps = [...flow.matchAll(/FILE: (\S+)\n- assertTrue: (.*)/g)].map(([, file, held]) => [file, held])
  assert.deepEqual(steps, [['shared-csv', '${output.inRow && output.inMore}'], ...['txt', 'pdf', 'photo'].map((type) => [`shared-${type}`, '${!output.inRow && !output.inMore}'])])
})

test('native_checks.py reports no evidence for a flow with no clean PASS', () => {
  const py = `
import contextlib, io, sys, tempfile
sys.path.insert(0, 'scripts/codemagic')
import native_checks as n
def run(log, flows=frozenset()):
    n.cm = lambda m, url, raw=False: {'l': log.encode(), 'p': b'x'}[url]
    build = {'status': 'finished', 'fileWorkflowId': 'w', 'buildActions': [], 'artefacts': [{'name': 'a.png', 'url': 'p'}, {'name': 'flows.log', 'url': 'l'}]}
    with contextlib.redirect_stdout(io.StringIO()) as out:
        code = n.fetch('id', tempfile.mkdtemp(), None, build, flows)
    return code if ('NO EVIDENCE' in out.getvalue()) == bool(code) else 'mismatch'
good = 'DECANTI_FLOW PASS name=tab-bar size=large\\n'
asked = n.flows_of({'SIM_FLOWS': 'tab-bar', 'SIM_TEXT_SIZES': 'large'})
print(run(good, asked), run('', asked), run(good + good.replace('PASS', 'FAIL'), asked), run('requested name=tab-bar size=large\\n'),
      run(good, n.flows_of({'SIM_FLOWS': 'tab-bar menu-taste', 'SIM_TEXT_SIZES': 'large'})), run(good.replace('size=large', 'size=larger'), asked),
      sorted(n.flows_of({'SIM_RUNTIME': '16.2'}, True)), n.flows_of({}))
`
  assert.equal(execFileSync('python3', ['-I', '-c', py], { cwd: ROOT, encoding: 'utf8' }).trim(), "0 1 1 1 1 1 [('guest-save', 'default')] set()")
})

test('the older iOS workflow is the same run, on an Xcode that still has it', () => {
  const yaml = readFileSync(join(ROOT, 'codemagic.yaml'), 'utf8')
  const old = yaml.slice(yaml.indexOf('\n  ios-sim-old:'), yaml.indexOf('\n  android-emu-screens:'))
  assert.match(old, /max_build_duration: 20\n/)
  assert.match(old, /xcode: "26\./)
  assert.match(old, /SIM_CONFIGURATION: Release\n/)
  assert.match(old, /SIM_ARCHS: arm64\n/)
  assert.ok(!/^ {8}SIM_(CONFIGURATION|ARCHS):/m.test(yaml.replace(old, '')), 'another workflow sets them')
  assert.match(yaml, /-configuration "\$\{SIM_CONFIGURATION:-Debug\}"/)
  for (const part of ['cache', 'scripts', 'artifacts']) assert.match(old, new RegExp(`${part}: \\*sim_${part}\\n`))
})

const NO_SE = /No simulator for 'iPhone SE', so nothing was checked\. No other iPhone or iOS is used in its place.*add SIM_RUNTIME=26\.5/

test('a flow, text size or sample screen never runs on another iPhone in place of the SE', () => {
  for (const env of [{ SIM_FLOWS: 'tab-bar', SIM_SCREENS: 'none' }, { SIM_TEXT_SIZES: LARGEST }, { SIM_SCREENS: 'menu' }]) {
    // Before the app is built, and again if the screenshot step is reached.
    for (const script of ['sim-prepare.sh', 'sim-screenshots.sh']) {
      const out = run(script, { ...env, FAKE_NO_SE: '1' }, { java: 'exit 0', curl: 'while [ "$1" != -o ]; do shift; done; echo x > "$2"', unzip: 'exit 0', shasum: `echo "${pinnedChecksum()}  zip"` })
      assert.equal(out.status, 1, out.output)
      assert.match(out.output, NO_SE)
      assert.ok(!out.calls.some((call) => /^(launch|boot|maestro --device) /.test(call)))
      assert.deepEqual(out.flows, [])
    }
  }
})

test('the default screens, ocr and launch may use a substitute, which is named', () => {
  for (const screens of ['cellar', 'ocr-plain', 'launch']) {
    const out = shoot({ SIM_SCREENS: screens, FAKE_NO_SE: '1' })
    assert.equal(out.status, 0, out.output)
    assert.match(out.output, /falling back to iPhone 17e/)
    assert.equal(out.devices, "iPhone-17e, for 'iPhone SE': a SUBSTITUTE, not the iPhone asked for\n")
  }
  assert.equal(shoot({ SIM_SCREENS: 'cellar' }).devices, `${SE}, for 'iPhone SE'\n`)
})

test('a missing second iPhone fails a flow run, and the first SE is not an SE here', () => {
  const env = { SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar' }
  const max = shoot({ ...env, SIM_DEVICES: 'iPhone SE|Pro Max' })
  assert.equal(max.status, 1)
  assert.match(max.output, /No simulator for 'Pro Max', so nothing was checked/)
  // 320 points wide, not 375: a new third-generation one is asked for instead.
  const old = shoot({ ...env, FAKE_PHONE: 'iPhone SE (1st generation)' })
  assert.ok(old.calls.some((call) => call === 'create iPhone SE (3rd generation) se3 27.2'), old.output)
})

test("'default' can't sit beside other sizes, and every size is checked", () => {
  for (const script of ['sim-prepare.sh', 'sim-screenshots.sh']) {
    const out = run(script, { SIM_TEXT_SIZES: `${LARGEST} default` })
    assert.equal(out.status, 1)
    assert.match(out.output, /'default' can't be listed beside other sizes/)
  }
  for (const [size, px] of [['large', '24'], ['small', '16'], [LARGEST, '16']]) {
    const out = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'tab-bar', SIM_TEXT_SIZES: size, FAKE_ROOT_PX: px })
    assert.equal(out.status, 1, `${size} at ${px} px passed`)
    assert.deepEqual(out.flows, [`DECANTI_FLOW FAIL name=tab-bar size=${size} device=${SE}`])
  }
})

test('a recorded launch checks the text size too, and keeps each size apart', () => {
  const env = { SIM_SCREENS: 'launch', SIM_TEXT_SIZES: `large ${LARGEST}` }
  const good = shoot(env)
  assert.equal(good.status, 0, good.output)
  assert.equal(good.textLog.split('\n').filter(Boolean).length, 4)
  for (const size of ['large', LARGEST]) assert.ok(good.shots.includes(`${SE}-light-${size}-launch.png`), good.shots.join(' '))
  const stuck = shoot({ ...env, FAKE_TEXT_STUCK: '1' })
  assert.equal(stuck.status, 1)
  assert.match(stuck.output, /light launch: text size accessibility-extra-extra-extra-large was asked for/)
})

const OLD = { SIM_RUNTIME: '16.2', SIM_SCREENS: 'ocr-plain', SIM_FLOWS: 'guest-save', FAKE_RUNTIMES: '16.2', SIM_CONFIGURATION: 'Release' }

test('a Release run finds every evidence line without the console', () => {
  const good = shoot({ ...OLD, SIM_TEXT_SIZES: LARGEST })
  assert.equal(good.status, 0, good.output)
  assert.ok(!good.console.includes('DECANTI_'), 'the stand-in printed evidence to stdout')
  assert.match(good.output, /ocr-plain: DECANTI_OCR_ENGINE simd=false\n.*ocr-plain: DECANTI_OCR_CHECK PASS core=plain/)
  assert.match(good.textLog, /root font size 24 px/)
  assert.deepEqual(good.flows, [`DECANTI_FLOW PASS name=guest-save size=${LARGEST} device=${SE}`])
  assert.match(shoot({ ...OLD, FAKE_SIMD: 'true' }).output, /didn't pick the plain OCR core by itself/)
})

test('a Release run refuses a Debug build, and what only a Debug build can show', () => {
  const debug = shoot({ ...OLD, FAKE_BUILT: 'Debug' })
  assert.equal(debug.status, 1)
  assert.match(debug.output, /No Release simulator build of App\.app/)
  assert.match(run('sim-prepare.sh', { SIM_CONFIGURATION: 'release' }).output, /SIM_CONFIGURATION is Debug or Release, not 'release'/)
  const stills = run('sim-prepare.sh', { SIM_SCREENS: 'launch', SIM_STILLS: '3', SIM_CONFIGURATION: 'Release' })
  assert.equal(stills.status, 1)
  assert.match(stills.output, /Add SIM_CONFIGURATION=Debug/)
})

test('an app that quits at launch fails the run with the reason', () => {
  const loader = shoot({ ...OLD, FAKE_CRASH: 'dyld', OPEN_WAIT: '60' })
  assert.equal(loader.status, 1)
  assert.match(loader.output, /light ocr-plain: the app quit before the screen 'ocr-plain' opened: dyld\[\d+\]: Library not loaded: \S+SwiftUICore Referenced from: <X> \/App\.app\/App/)
  assert.match(loader.output, /flow guest-save at text size default: the app quit before the screen 'cellar' opened: dyld/)
  assert.ok(!loader.calls.some((call) => call.startsWith('maestro --device')))
  // Nothing on stderr: iOS's own report, for this launch and not another's.
  const report = shoot({ ...OLD, FAKE_CRASH: 'report' })
  assert.match(report.output, /the app quit before the screen 'ocr-plain' opened: Library not loaded: for 99999999/)
  assert.ok(report.logs.includes(`${SE}-light-ocr-plain-crash.log`), report.logs.join(' '))
  assert.match(shoot({ ...OLD, FAKE_CRASH: 'silent' }).output, /opened: no reason in its stderr, and no crash report/)
  // Still running: it is only slow.
  assert.match(shoot({ ...OLD, FAKE_NEVER_OPENS: 'cellar' }).output, /the screen 'cellar' never opened within 3 seconds/)
})

// Each of these leaves its evidence first, so only the process tells (#627).
test('an app that quits after its evidence fails the run with the reason', () => {
  const after = shoot({ ...OLD, FAKE_CRASH: 'after' })
  assert.equal(after.status, 1, after.output)
  assert.match(after.output, /light ocr-plain: the app quit after the screen 'ocr-plain' opened: Library not loaded: for 99999999/)
  assert.match(after.output, /flow guest-save at text size default: the app quit after the screen 'cellar' opened, before Maestro started: Library not loaded/)
  assert.deepEqual(after.flows, [`DECANTI_FLOW FAIL name=guest-save size=default device=${SE}`])
  assert.ok(!after.calls.some((call) => call.startsWith('maestro --device')))
  for (const name of ['light-ocr-plain', 'flow-guest-save']) assert.ok(after.logs.includes(`${SE}-${name}-crash.log`), after.logs.join(' '))
  const launch = shoot({ SIM_SCREENS: 'launch', FAKE_CRASH: 'after' })
  assert.equal(launch.status, 1, launch.output)
  assert.match(launch.output, /light launch: the app quit after the launch: Library not loaded/)
})

test('an app that quits during the OCR check says why and keeps the crash report', () => {
  const out = shoot({ ...OLD, SIM_FLOWS: 'none', FAKE_CRASH: 'ocr' })
  assert.equal(out.status, 1, out.output)
  assert.match(out.output, /light ocr-plain: the app quit during the OCR check: Library not loaded: for 99999999/)
  assert.ok(out.logs.includes(`${SE}-light-ocr-plain-crash.log`), out.logs.join(' '))
})

test('a flow that passes in a restarted app fails', () => {
  const out = shoot({ ...OLD, FAKE_CRASH: 'flow' })
  assert.equal(out.status, 1, out.output)
  assert.ok(out.calls.some((call) => call.startsWith('maestro --device')), 'the app was already dead when Maestro started')
  assert.match(out.output, /flow guest-save at text size default: the app quit while Maestro ran the flow: Library not loaded: for \d+/)
  assert.deepEqual(out.flows, [`DECANTI_FLOW FAIL name=guest-save size=default device=${SE}`])
  assert.ok(out.logs.includes(`${SE}-flow-guest-save-crash.log`), out.logs.join(' '))
  // The check rests on this: Maestro only brings the running app forward.
  const allowed: Record<string, number> = { 'app-icon': 4, 'save-no-answer': 1, 'expired-guest': 2, 'relaunch-unreachable': 1, 'offline-welcome': 1, 'share-file-closed': 4 }
  for (const flow of FLOWS) {
    const body = readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')
    // Only a flow that says so restarts the app, and as often as it says.
    const restarts = Number(body.match(/^# relaunches: (\d+)$/m)?.[1] ?? 0)
    assert.equal(restarts, allowed[flow] ?? 0, flow)
    // One closes the app and lets the file it is handed open it; the parts it runs only start the Files app.
    const reopened = body.match(/stopApp: true/g)?.length ?? 0
    assert.equal(reopened + (body.match(/^- stopApp: com\.northline\.decanti$/gm)?.length ?? 0), restarts, flow)
    // One leaves the app for the home screen and comes back: forward again, which is no restart.
    const left = body.match(/^- pressKey: Home$/gm)?.length ?? 0
    assert.equal(left, flow === 'unsent-comes-back' ? 1 : 0, flow)
    assert.equal(body.match(/launchApp/g)?.length, 1 + reopened + left, flow)
    assert.equal(body.match(/stopApp: false/g)?.length, 1 + left, flow)
    assert.ok(!/- (killApp|clearState|openLink)/.test(body), flow)
    // Closed while it saves, with the server put right before it opens again.
    assert.equal(body.match(/^- stopApp$/gm)?.length ?? 0, flow === 'save-no-answer' ? 1 : 0, flow)
  }
})

const quick = (flow: string, env: Record<string, string> = {}) => shoot({ SIM_SCREENS: 'none', SIM_FLOWS: flow, SIM_TEXT_SIZES: LARGEST, ...env })

test('a flow fails on a measurement that is missing or failed, whatever Maestro says', () => {
  const good = quick('share-sheet')
  assert.equal(good.status, 0, good.output)
  assert.ok(good.logs.includes(`${SE}-${LARGEST}-flow-share-sheet-evidence.log`), good.logs.join(' '))
  const missing = quick('share-sheet', { FAKE_MISSING: 'share-closed-by-title' })
  assert.equal(missing.status, 1)
  assert.match(missing.output, /the app never logged a PASS for: share-closed-by-title\./)
  const failed = quick('tab-bar', { FAKE_LAYOUT_FAIL: '1' })
  assert.equal(failed.status, 1)
  assert.match(failed.output, /DECANTI_LAYOUT FAIL check=x .*"Cancel" is 4\.0px under the tab bar/)
  // The start screen is measured before the first tap can leave it.
  const early = quick('share-sheet', { FAKE_LATE_BAR: '1' })
  assert.equal(early.status, 0, early.output)
  // Prices hold characters that a regular expression would read differently.
  assert.match(quick('menu-prices', { FAKE_MISSING: 'menu-saved:$18/$72' }).output, /never logged a PASS for: menu-saved:\$18\/\$72\./)
})

test('a sample screen fails on its own measurement', () => {
  assert.equal(shoot({ SIM_SCREENS: 'menu wine' }).status, 0)
  for (const env of [{ FAKE_MISSING: 'wine-details' }, { FAKE_LAYOUT_FAIL: '1' }]) {
    const out = shoot({ SIM_SCREENS: 'wine', ...env })
    assert.equal(out.status, 1, out.output)
    assert.match(out.output, /light wine: (the app never logged a PASS for: wine-details|DECANTI_LAYOUT FAIL)/)
  }
})

test('a flow can change the text size with the app open, and is measured again', () => {
  const good = quick('menu-cards')
  assert.equal(good.status, 0, good.output)
  const from = good.calls.findIndex((call) => call.startsWith('maestro --device'))
  assert.deepEqual(good.calls.slice(from + 1, from + 5), ['launch U-27.2 com.apple.Preferences', 'ui U-27.2 content_size large', 'launch U-27.2 com.northline.decanti', `ui U-27.2 content_size ${LARGEST}`])
  assert.match(quick('menu-cards', { FAKE_NOT_RESIZED: 'menu-cards' }).output, /never logged a PASS at root 16 for: menu-cards/)
  // The app didn't follow the phone, or the run already had the size to change to.
  for (const [flow, env] of [['menu-prices', { FAKE_RESIZE_STUCK: '1' }], ['menu-cards', {}]] as const) {
    const same = quick(flow, { SIM_TEXT_SIZES: 'large', ...env })
    assert.equal(same.status, 1, same.output)
    assert.match(same.output, /the text was to change to \S+ with the app open, but stayed at root 16 px/)
  }
})

startPart(2)

test('app-icon passes only with exactly its own four restarts and no crash', () => {
  const env = { SIM_RUNTIME: '16.2', FAKE_RUNTIMES: '16.2', SIM_CONFIGURATION: 'Release', SIM_TEXT_SIZES: '' }
  const good = quick('app-icon', env)
  assert.equal(good.status, 0, good.output)
  for (const [bad, why] of [
    [{ FAKE_RELAUNCHES: '3' }, /the app opened 4 times, not once and then 4 more/],
    [{ FAKE_RELAUNCHES: '5' }, /the app opened 6 times/],
    [{ FAKE_RELAUNCH_CRASH: '1' }, /the app crashed during the flow/],
    [{ FAKE_NOT_RUNNING: '1' }, /the app wasn't running at the end/],
    [{ FAKE_MISSING: 'icon:3:red' }, /never logged a PASS for: icon:3:red/],
  ] as const) {
    const out = quick('app-icon', { ...env, ...bad })
    assert.equal(out.status, 1, out.output)
    assert.match(out.output, why)
  }
})

test('a launch with no process id is not taken for a running app', () => {
  const out = shoot({ ...OLD, FAKE_NO_PID: '1' })
  assert.equal(out.status, 1, out.output)
  assert.match(out.output, /simctl gave no process id/)
})

test('an older iOS run fails when the app would not pick the plain core', () => {
  const env = { SIM_RUNTIME: '16.2', SIM_SCREENS: 'ocr-plain', FAKE_RUNTIMES: '16.2' }
  const good = shoot(env)
  assert.equal(good.status, 0, good.output)
  const wrong = shoot({ ...env, FAKE_SIMD: 'true' })
  assert.equal(wrong.status, 1)
  assert.match(wrong.output, /The app didn't pick the plain OCR core by itself/)
  const newer = shoot({ ...env, SIM_RUNTIME: '26.5', FAKE_RUNTIMES: '26.5', FAKE_SIMD: 'true' })
  assert.equal(newer.status, 0, newer.output)
})

test('a Maestro that does not start stops the run before the build', () => {
  const out = run('sim-prepare.sh', { SIM_FLOWS: 'tab-bar', FAKE_MAESTRO_BROKEN: '1' }, { java: 'exit 0', curl: 'while [ "$1" != -o ]; do shift; done; echo x > "$2"', unzip: 'exit 0', shasum: `echo "${pinnedChecksum()}  zip"` })
  assert.equal(out.status, 1)
  assert.match(out.output, /Maestro doesn't start/)
})

test('a flow turned off is not expected, by the script or native_checks.py', () => {
  const out = shoot({ SIM_RUNTIME: '16.2', SIM_SCREENS: 'ocr-plain', SIM_FLOWS: 'none', FAKE_RUNTIMES: '16.2' })
  assert.equal(out.status, 0, out.output)
  assert.equal(out.flowLog, '')
  const py = `
import sys
sys.path.insert(0, 'scripts/codemagic')
import native_checks as n
print(n.flows_of({'SIM_FLOWS': ''}, True), n.flows_of({'SIM_FLOWS': 'none'}, True), [n.before_simd(v) for v in ('15.5', '16.2', '16.4', '26.5', None)])
`
  assert.equal(execFileSync('python3', ['-I', '-c', py], { cwd: ROOT, encoding: 'utf8' }).trim(), 'set() set() [True, True, False, False, False]')
})

test('native_checks.py reads lines that name the device, and wants simd=false on an old iOS', () => {
  const py = `
import contextlib, io, sys, tempfile
sys.path.insert(0, 'scripts/codemagic')
import native_checks as n
def run(name, log, **kw):
    n.cm = lambda m, url, raw=False: log.encode()
    build = {'status': 'finished', 'fileWorkflowId': 'w', 'buildActions': [], 'artefacts': [{'name': name, 'url': 'l'}]}
    with contextlib.redirect_stdout(io.StringIO()) as out:
        code = n.fetch('id', tempfile.mkdtemp(), {'ocr-plain'} if name == 'ocr-check.log' else None, build, **kw)
    return code, out.getvalue()
flow = 'DECANTI_FLOW PASS name=tab-bar size=large device=iPhone-SE-3rd-generation\\n'
passed = 'x: DECANTI_OCR_CHECK PASS core=plain ms=1 text=x\\n'
wrong = run('ocr-check.log', 'x: DECANTI_OCR_ENGINE simd=true\\n' + passed, no_simd=True)
print(run('flows.log', flow, flows={('tab-bar', 'large')})[0], wrong[0], 'simd=true' in wrong[1],
      run('ocr-check.log', 'x: DECANTI_OCR_ENGINE simd=false\\n' + passed, no_simd=True)[0])
`
  // The first run has no screenshot, so it is its flow line that proves it.
  assert.equal(execFileSync('python3', ['-I', '-c', py], { cwd: ROOT, encoding: 'utf8' }).trim(), '1 1 True 0')
})

test('the scrolling flows rely on neither one blind swipe nor a name off screen', () => {
  const app = ['src/App.tsx', 'src/components/RankingPreferenceModal.tsx', 'src/components/WineForm.tsx'].map((file) => readFileSync(join(ROOT, file), 'utf8')).join('\n')
  for (const flow of FLOWS) {
    const body = readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')
    assert.ok(!/centerElement/.test(body), flow)
    // Under a name only where the flow has already brought that name on screen.
    for (const [, anchor] of body.matchAll(/below: "(.*)"/g)) assert.ok(['Not enough to match this one', 'Fortified'].includes(anchor), `${flow}: ${anchor}`)
    // The iPhone's photo picker isn't the app's, so its photo is named by the flow alone.
    for (const [, anchor] of body.matchAll(/above: "(.*)"/g)) if (!(['menu-scan', 'photo-unreachable'].includes(flow) && anchor.startsWith('Photo, '))) assert.ok(app.includes(anchor.replace(/\.\*$/, '').replace(/\\/g, '')), `${flow}: ${anchor} isn't in the app`)
    // Maestro takes the match nearest to the anchor. A menu card behind the form has this button too, and can be nearer (run 1 of #648).
    assert.ok(!/text: "Add to cellar"\n +below: "Fortified"/.test(body), `${flow}: may tap a card behind the form`)
  }
  // A row of the new wine's form is tapped only once something further down has cleared the save button: Maestro's
  // `above` reads top edges, so a row's own name passes while the row is still under the button.
  const firstWine = readFileSync(join(ROOT, 'mobile/flows/first-wine-keyboard.yaml'), 'utf8')
  for (const [row, further] of [['Write a note', 'More details.*'], ['Where you drank it.*', 'Tried on.*'], ['City, restaurant, or winery', 'Tried on.*']]) {
    const before = firstWine.slice(0, firstWine.indexOf(`- tapOn: "${row}"\n`))
    assert.equal([...before.matchAll(/text: "(.*)"\n +above: "Add to cellar"/g)].at(-1)?.[1], further, row)
  }
  // Delete starts behind the wine sheet's pinned buttons too: tapped only once the message has gone and the sheet is swiped.
  const expired = readFileSync(join(ROOT, 'mobile/flows/expired-guest.yaml'), 'utf8')
  assert.match(expired.slice(0, expired.indexOf('- tapOn: "Delete Simulator Red"\n')), /notVisible: "Saved on this phone\.\*"[\s\S]*- swipe:\n +start: "50%,60%"\n +end: "50%,40%"/)
  // A menu wine's buttons show once it is open (#1017): each flow that taps one opens that wine by its name, in the order of the list.
  const sample = readFileSync(join(ROOT, 'src/screenshot/sampleScreens.ts'), 'utf8')
  for (const [flow, wines] of Object.entries({ 'menu-prices': 4, 'menu-cards': 5, 'menu-reminder': 2, 'menu-taste': 1, 'menu-no-type': 1 })) {
    const body = readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')
    const opened = [...body.matchAll(/^- tapOn: "(\d{4}) (.*)\.\*"$/gm)]
    assert.equal(opened.length, wines, flow)
    for (const [, year, name] of opened) assert.match(sample, new RegExp(`vintage: '${year}', name: '${name}`), `${flow}: ${name} isn't on the sample menu`)
    assert.ok(body.indexOf(opened[0][0]) < body.search(/^- tapOn:( "|\n    text: ")(Save to try|Typical|Add to cellar)/m), `${flow}: taps a button before its wine is open`)
  }
  assert.match(readFileSync(join(ROOT, 'mobile/flows/menu-reminder.yaml'), 'utf8'), /visible: "Want to try \?\\\\\(2\\\\\)"/)
})

startPart(3)

test('the first-run flows start on a fresh install, and fail without any one line of the app’s evidence', () => {
  // Sleeps are cut short here, so 2 "seconds" for the picture were too few on a busy machine.
  const env = { SIM_RUNTIME: '16.4', FAKE_RUNTIMES: '16.4', SIM_CONFIGURATION: 'Release', SIM_TEXT_SIZES: '', PHOTO_WAIT: '60' }
  for (const flow of ['first-run', 'menu-scan']) {
    const good = quick(flow, env)
    assert.equal(good.status, 0, good.output)
    // Reinstalled, then the picture, then the first launch of that install.
    const steps = good.calls.map((call) => call.split(' ')[0]).filter((call) => ['uninstall', 'install', 'addmedia', 'launch', 'maestro'].includes(call))
    assert.deepEqual(steps, ['install', 'uninstall', 'install', ...(flow === 'menu-scan' ? ['addmedia'] : []), 'launch', 'maestro'])
    for (const check of readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8').match(/^# needs: (.*)$/m)![1].split(' ')) {
      // The start screen's own measurement is logged by the stand-in app as well.
      const out = quick(flow, { ...env, FAKE_MISSING: check })
      assert.equal(out.status, 1, `${flow} passed without ${check}`)
      assert.match(out.output, new RegExp(`never logged a PASS for: ${check}\\.`))
      assert.deepEqual(out.flows, [`DECANTI_FLOW FAIL name=${flow} size=default device=${SE}`])
    }
  }
  const failed = quick('first-run', { ...env, FAKE_DATA_FAIL: '1' })
  assert.equal(failed.status, 1)
  assert.match(failed.output, /DECANTI_DATA FAIL check=start-empty wines=1/)
})

/**
 * A port no other test can take meanwhile (#556): each part of this file has its own thousand, and all are
 * below the ports a system hands out for `listen(0)`. One of those can go to another test in between, which then looks like our server left running.
 */
const PORTS = 20_000 + 1_000 * Number(process.env.TEST_PART ?? 1)
const freePort = () => execFileSync('python3', ['-c', `
import random, socket
for port in random.sample(range(${PORTS}, ${PORTS + 1_000}), 1000):
    with socket.socket() as s:
        try: s.bind(("127.0.0.1", port))
        except OSError: continue
    print(port)
    break`], { encoding: 'utf8' }).trim()

/** `guest-first-run` with the real stand-in server on a port of its own. */
function withServer(env: Record<string, string> = {}, flows = 'guest-first-run first-run') {
  const port = freePort()
  const out = shoot({ SIM_RUNTIME: '16.4', FAKE_RUNTIMES: '16.4', SIM_CONFIGURATION: 'Release', SIM_SCREENS: 'none', SIM_FLOWS: flows, SERVER_PORT: port, REACH_WAIT: '3', SERVER_WAIT: '1', ...env })
  const listening = spawnSync('python3', ['-c', `import socket; socket.create_connection(("127.0.0.1", ${port}), 1)`]).status === 0
  assert.ok(!listening, 'the stand-in server was left running')
  return { ...out, server: out.flowLog.split('\n').filter((line) => line.startsWith('DECANTI_SERVER_')) }
}
const verdicts = (guest: string, plain = 'PASS') => [`DECANTI_FLOW ${guest} name=guest-first-run size=default device=${SE}`, `DECANTI_FLOW ${plain} name=first-run size=default device=${SE}`]

test('guest-first-run has an app of its own, shows first that it reaches the server, and needs the server’s word', () => {
  const out = withServer()
  assert.equal(out.status, 0, out.output)
  assert.deepEqual(out.flows, verdicts('PASS'))
  assert.match(out.flowLog, /^needs-server name=guest-first-run$/m)
  assert.equal(out.server.length, 3, out.flowLog)
  assert.match(out.server[0], /^DECANTI_SERVER_CHECK PASS name=connection origin=capacitor:\/\/localhost requests=1 .*guests=0 wines=0/)
  assert.equal(out.server[1], `DECANTI_SERVER_REACH PASS exception=none device=${SE}`)
  assert.match(out.server[2], /^DECANTI_SERVER_CHECK PASS name=guest-first-run .*guests=1 wines=1 unknown=0/)
  // The proof, the guest's flow, then the app without a server for the rest.
  const steps = out.calls.filter((call) => /^(install|launch|maestro) /.test(call)).map((call) => (call.startsWith('install') ? (call.includes('stand-in') ? 'server app' : 'plain app') : call.split(' ')[0]))
  assert.deepEqual(steps, ['server app', 'launch', 'server app', 'launch', 'maestro', 'plain app', 'launch', 'maestro'])
  // A screen gets the app without a server, put back after the proof.
  const mixed = withServer({ SIM_SCREENS: 'menu' }, 'guest-first-run')
  assert.equal(mixed.status, 0, mixed.output)
  assert.deepEqual(mixed.calls.filter((call) => call.startsWith('install ')).map((call) => call.includes('stand-in')), [true, false, true])
  assert.deepEqual(out.serverApp.files, ['assets', 'cordova.js', 'index.html'], 'its web part is the other bundle, whole')
  for (const plist of [out.ios, out.serverApp.plist]) assert.ok(!plist.includes('NSAppTransportSecurity'))
})

test('a phone that may not reach the server is found out first, by name, and only the flow that needs it fails', () => {
  const out = withServer({ FAKE_BLOCKED: 'always' })
  assert.equal(out.status, 1)
  assert.deepEqual(out.flows, verdicts('FAIL'))
  assert.match(out.output, /flow guest-first-run at text size default: not run, because the app can't reach the stand-in server: DECANTI_DATA FAIL check=server-reached .*; the server says: DECANTI_SERVER_CHECK FAIL name=connection .*: no request from the app arrived/)
  assert.deepEqual(out.server.filter((line) => line.includes('_REACH')).map((line) => line.split(' ').slice(1, 3).join(' ')), ['FAIL exception=none', 'FAIL exception=NSAllowsLocalNetworking'])
  assert.equal(out.calls.filter((call) => call.startsWith('maestro') && call.includes('guest-first-run')).length, 0)

  // iOS 17 and later: the exception goes into this run's copy, never into the app that Xcode built.
  const later = withServer({ FAKE_BLOCKED: 'ats' })
  assert.equal(later.status, 0, later.output)
  assert.match(later.flowLog, /DECANTI_SERVER_REACH FAIL exception=none[\s\S]*DECANTI_SERVER_REACH PASS exception=NSAllowsLocalNetworking/)
  assert.ok(later.serverApp.plist.includes('NSAllowsLocalNetworking') && !later.ios.includes('NSAppTransportSecurity'))
})

test('a simulator that never had the app is fine, but an old app that stays, or a new one that is refused, fails by name', () => {
  // Nothing is installed when the proof starts, and the stand-in simctl minds that.
  const first = withServer({}, 'guest-first-run')
  assert.equal(first.calls.find((call) => /^(un)?install /.test(call))?.split(' ')[0], 'uninstall')
  assert.equal(first.status, 0, first.output)
  // Were it let through, "fresh" would be the old app with its data.
  const stuck = withServer({ FAKE_UNINSTALL_STUCK: '1' })
  assert.equal(stuck.status, 1)
  assert.deepEqual(stuck.flows, verdicts('FAIL', 'FAIL'))
  assert.match(stuck.output, /flow first-run at text size default: the app that was on the simulator couldn't be removed, so this wouldn't be a fresh install/)
  assert.ok(!stuck.calls.some((call) => call.startsWith('maestro')))
  const refused = withServer({ FAKE_NO_SERVER_INSTALL: '1' })
  assert.equal(refused.status, 1)
  assert.deepEqual(refused.flows, verdicts('FAIL'))
  assert.match(refused.output, /DECANTI_SERVER_REACH FAIL exception=none .*: the simulator didn't install App\.app/)
  // Alone, so no app is ever installed. The Mac's bash 3.2 ended this with exit code 0, at a variable that was never set.
  const alone = withServer({ FAKE_NO_SERVER_INSTALL: '1' }, 'guest-first-run')
  assert.equal(alone.status, 1)
  assert.doesNotMatch(alone.output, /unbound variable/)
  assert.deepEqual(alone.flows, verdicts('FAIL').slice(0, 1))
  assert.match(alone.output, /== Flows\n[\s\S]*No clean DECANTI_FLOW PASS for guest-first-run/)
  // And whatever else stops the script early: bash 3.2 forgets the error once there is an EXIT trap.
  const script = readFileSync(join(ROOT, 'scripts/sim-screenshots.sh'), 'utf8')
  assert.match(script, /^trap 'stop_server; \[ -n "\$FINISHED" \] \|\| exit 1' EXIT$/m)
  assert.match(script, /\nFINISHED=1\n$/)
})

test('guest-first-run fails on what the server saw, whatever the app says, and on any line the app leaves out', () => {
  for (const [wines, says] of [['2', /a wine arrived 2 times, not once/], ['0', /a wine arrived 0 times, not once/]] as const) {
    const out = withServer({ FAKE_WINES: wines })
    assert.equal(out.status, 1)
    assert.deepEqual(out.flows, verdicts('FAIL'))
    assert.match(out.output, says)
  }
  for (const check of ['start-empty', 'welcome', 'guest', 'empty-cellar', 'cellar:1:Simulator-Red']) {
    const out = withServer({ FAKE_MISSING: check }, 'guest-first-run')
    assert.equal(out.status, 1, `passed without ${check}`)
    assert.match(out.output, new RegExp(`never logged a PASS for: ${check}\\.`))
  }
  // The run also sees the verdict fail on the real simulator, before the first tap. One that passes there proves nothing.
  assert.match(withServer({}, 'guest-first-run').output, /Before the first tap: DECANTI_SERVER_CHECK FAIL name=guest-first-run .*0 guest accounts were made/)
  const early = withServer({ FAKE_EARLY: '1', FAKE_WINES: '1' }, 'guest-first-run')
  assert.equal(early.status, 1)
  assert.match(early.output, /the server's verdict was no FAIL before the first tap: DECANTI_SERVER_CHECK PASS/)
  // Without the app's own word, the proof itself fails.
  assert.match(withServer({ FAKE_MISSING: 'server-reached' }, 'guest-first-run').output, /the app never said whether it reached the server/)
})

test('friend-not-found needs the reply measured with the keyboard up, and one lookup at the server', () => {
  const good = withServer({}, 'friend-not-found')
  assert.equal(good.status, 0, good.output)
  assert.match(good.server[2], /^DECANTI_SERVER_CHECK PASS name=friend-not-found /)
  for (const [bad, why] of [
    [{ FAKE_MISSING: 'friend-reply:keyboard-up' }, /never logged a PASS for: friend-reply:keyboard-up\./],
    [{ FAKE_LOOKUPS: '2' }, /2 addresses were looked up, not 1/],
  ] as const) {
    const out = withServer(bad, 'friend-not-found')
    assert.equal(out.status, 1, out.output)
    assert.deepEqual(out.flows, [`DECANTI_FLOW FAIL name=friend-not-found size=default device=${SE}`])
    assert.match(out.output, why)
  }
})

/** The flows in which the server drops requests and the app stays open, but for one restart in offline-welcome: the modes each sets, and one line it can't do without. */
const STAYS_OPEN: Record<string, { modes: string[]; needs: string; calm: string }> = {
  'friend-request-fails': { modes: ['drop'], needs: 'friend-dropped:keyboard-up', calm: 'no second try was dropped' },
  'photo-unreachable': { modes: ['drop', 'drop', 'normal', 'normal'], needs: 'photo-said:removed', calm: '0 photo changes were dropped, not 2 or more' },
  'offline-badge': { modes: ['offline', 'normal'], needs: 'badge-toast:came-down', calm: 'nothing was tried without a connection' },
  'offline-welcome': { modes: ['offline', 'offline', 'normal', ...Array<string>(7).fill('offline')], needs: 'guide-offline:6', calm: 'the app never heard that the phone is offline' },
  'pro-sheet': { modes: ['normal', 'normal', 'normal', 'normal', 'offline', 'offline', 'offline', 'normal', 'normal'], needs: 'pro-parts:offline:24', calm: 'the app never heard that the phone is offline' },
  'unsent-comes-back': { modes: ['drop', 'normal', 'drop', 'normal'], needs: 'line-gone:1:after-background', calm: 'no try to save "Simulator Red" was dropped' },
  'way-in-unreachable': { modes: ['drop'], needs: 'email-said:keyboard-up:24', calm: 'no sign-in was dropped' },
}
for (const [flow, { modes, needs, calm }] of Object.entries(STAYS_OPEN)) {
  test(`${flow} passes on its own steps, and fails without a line of the app's or with a server that never drops anything`, () => {
    const good = withServer({ FLOW_WAIT: '400' }, flow)
    assert.equal(good.status, 0, good.output)
    assert.match(good.server[2], new RegExp(`^DECANTI_SERVER_CHECK PASS name=${flow} `))
    assert.deepEqual([...good.serverLog.matchAll(/^DECANTI_SERVER_MODE (.*)$/gm)].map(([, mode]) => mode), modes)
    for (const [bad, why] of [[{ FAKE_MISSING: needs }, `never logged a PASS for: ${needs}.`], [{ FAKE_NO_MODES: '1' }, calm]] as const) {
      const out = withServer({ FLOW_WAIT: '400', ...bad }, flow)
      assert.equal(out.status, 1, out.output)
      assert.deepEqual(out.flows, [`DECANTI_FLOW FAIL name=${flow} size=default device=${SE}`])
      assert.ok(out.output.includes(why), out.output)
    }
  })
}

test('offline-welcome knows each step of the guide by the name of its card, never by "1 of 6", which iOS lists as three texts', () => {
  const body = readFileSync(join(ROOT, 'mobile/flows/offline-welcome.yaml'), 'utf8')
  assert.deepEqual([...body.matchAll(/^ {4}visible: "(.*), \.\*dialog"$/gm)].map(([, name]) => name), USER_GUIDE_STEPS.map(({ title }) => title))
  // Nor by what lies behind the open guide, which iOS leaves out of its list.
  assert.doesNotMatch(body.slice(body.indexOf('App tour.*')), /isible: "You.re offline/)
  for (const flow of FLOWS) assert.ok(!/^[^#]*isible: "\d+ of \d+"/m.test(readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')), flow)
})

test('the flows in which the server hangs or drops requests switch it themselves, and what they do is what its verdict asks for', () => {
  const flows = ['expired-guest', 'relaunch-unreachable', 'save-no-answer']
  // The app stays open in the others, which have a test of their own, next.
  const all = FLOWS.filter((flow) => /stand-in\/mode/.test(readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')))
  assert.deepEqual(all.sort(), [...flows, ...Object.keys(STAYS_OPEN)].sort())
  // The fake "sleep" is short, so this is some 20 seconds, not 400.
  const slow = { FLOW_WAIT: '400' }
  const out = withServer(slow, flows.join(' '))
  assert.equal(out.status, 0, out.output)
  assert.deepEqual(out.flows, flows.map((flow) => `DECANTI_FLOW PASS name=${flow} size=default device=${SE}`))
  assert.deepEqual(out.server.slice(2).map((line) => line.split(' ').slice(1, 3).join(' ')), flows.map((flow) => `PASS name=${flow}`))
  // Each on a fresh install, with a server of its own: its log has every change of mode.
  assert.deepEqual([...out.serverLog.matchAll(/^DECANTI_SERVER_MODE (.*)$/gm)].map(([, mode]) => mode), [
    'short-token seconds=1', 'drop, and every token has ended', 'normal', 'drop', 'normal', 'hang', 'normal', 'hang', 'hang', 'normal',
  ])
  // Switches that change nothing: the server saw no trouble, whatever the app says.
  const calm = withServer({ ...slow, FAKE_NO_MODES: '1' }, flows.join(' '))
  assert.deepEqual(calm.flows, flows.map((flow) => `DECANTI_FLOW FAIL name=${flow} size=default device=${SE}`))
  for (const says of ['no request was dropped', 'no try to save the second wine was dropped', '0 tries to save the first wine']) assert.ok(calm.output.includes(says), says)
})

test('a server that comes back after a relaunch waits for the app to have measured the message', () => {
  // Maestro sees it through the launch screen, seconds before the app measures anything: put back at once, the message was gone by then (#648).
  for (const flow of FLOWS) {
    const yaml = readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')
    const needs = /^# needs: (.*)$/m.exec(yaml)?.[1].split(' ') ?? []
    yaml.split(/^- launchApp:\n    stopApp: true$/m).slice(1).forEach((part, i) => {
      const check = `line:${i + 2}:unreachable`
      for (const [, wish] of part.matchAll(/stand-in\/mode\?set=(normal[^']*)/g)) {
        if (needs.includes(check)) assert.equal(wish, `normal&after-seen=${check}`, flow)
      }
    })
  }
})

test('those flows may restart the app only as often as they say, and need each line of the app’s own', () => {
  for (const [bad, why] of [
    [{ FAKE_RELAUNCHES: '0' }, /the app opened 1 times, not once and then 1 more/],
    [{ FAKE_RELAUNCHES: '2' }, /the app opened 3 times/],
    [{ FAKE_RELAUNCH_CRASH: '1' }, /the app crashed during the flow/],
    [{ FAKE_MISSING: 'kept:2:1:Second-Red+Simulator-Red' }, /never logged a PASS for: kept:2:1:Second-Red\+Simulator-Red/],
    [{ FAKE_MISSING: 'line-gone:2' }, /never logged a PASS for: line-gone:2/],
  ] as const) {
    const out = withServer({ FLOW_WAIT: '400', ...bad }, 'relaunch-unreachable')
    assert.equal(out.status, 1, out.output)
    assert.match(out.output, why)
  }
})

test('the two apps can’t be mixed up, and a port in use is named', async () => {
  assert.match(withServer({ FAKE_LEAK: '1' }).output, /The ordinary simulator app has the stand-in server's address/)
  assert.match(withServer({ FAKE_NO_WEB: '1' }).output, /The second web bundle doesn't have the stand-in server's address/)
  for (const screen of ['welcome', 'welcome-offline']) assert.match(run('sim-prepare.sh', { SIM_SCREENS: `ocr ${screen}` }).output, /SIM_SCREENS can't have 'welcome'/)
  const taken = createServer().listen(0, '127.0.0.1')
  await once(taken, 'listening')
  const { port } = taken.address() as AddressInfo
  const out = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'guest-first-run', SERVER_PORT: String(port), REACH_WAIT: '3' })
  taken.close()
  assert.equal(out.status, 1)
  assert.match(out.output, /the stand-in server didn't start on this Mac: .*EADDRINUSE/)
  assert.equal(out.calls.filter((call) => call.startsWith('launch')).length, 0)
})

test('a run without such a flow builds no second web bundle and starts no server', () => {
  const none = run('stand-in-bundle.sh', { SIM_FLOWS: 'first-run' })
  assert.deepEqual([none.status, none.calls], [0, []])
  const made = run('stand-in-bundle.sh', { SIM_FLOWS: 'guest-first-run' })
  assert.equal(made.status, 0, made.output)
  assert.match(made.calls[0], /^npx vite build --mode mobile --outDir \S+\/build\/stand-in\/web --emptyOutDir$/)
  // Only a flow that asks for a stand-in store gets one, and shares its bundle with no other: whatever key the machine has.
  const key = { VITE_REVENUECAT_IOS_API_KEY: 'appl_real' }
  assert.match(run('stand-in-bundle.sh', { SIM_FLOWS: 'guest-first-run', ...key }).output, /^store=$/m)
  assert.match(run('stand-in-bundle.sh', { SIM_FLOWS: 'pro-sheet', ...key }).output, /^store=appl_decanti-stand-in$/m)
  assert.match(run('stand-in-bundle.sh', { SIM_FLOWS: 'pro-sheet first-run', ...key }).output, /^store=appl_decanti-stand-in$/m)
  assert.match(run('sim-prepare.sh', { SIM_FLOWS: 'pro-sheet guest-first-run' }).output, /can't mix pro-sheet, which has a stand-in store/)
  const plain = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'first-run' })
  assert.equal(plain.status, 0, plain.output)
  assert.ok(!plain.logs.includes('server.log') && !plain.calls.some((call) => call.startsWith('npx')) && !plain.flowLog.includes('SERVER'))
})

test('a picture goes into the photo library once, and a flow without it fails', () => {
  const twice = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'menu-scan', SIM_TEXT_SIZES: `large ${LARGEST}` })
  assert.equal(twice.status, 0, twice.output)
  assert.deepEqual(twice.calls.filter((call) => call.startsWith('addmedia')), [`addmedia U-27.2 ${join(ROOT, 'scripts/fixtures/sample-menu.jpg')}`])
  const none = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'menu-scan', FAKE_NO_PHOTOS: '1' })
  assert.equal(none.status, 1)
  assert.match(none.output, /flow menu-scan at text size default: the simulator didn't take the picture sample-menu\.jpg/)
  assert.ok(!none.calls.some((call) => call.startsWith('maestro')))
  // A photo library that never answers is stopped, once: more tries would use up the build.
  const hung = shoot({ SIM_SCREENS: 'none', SIM_FLOWS: 'menu-scan tab-bar', FAKE_PHOTOS_HANG: '1' })
  assert.equal(hung.status, 1)
  assert.match(hung.output, /flow menu-scan at text size default: the simulator's photo library didn't answer within 2 seconds, so the picture sample-menu\.jpg isn't in it/)
  assert.equal(hung.calls.filter((call) => call.startsWith('addmedia')).length, 1)
  assert.deepEqual(hung.flows, [`DECANTI_FLOW FAIL name=menu-scan size=default device=${SE}`, `DECANTI_FLOW PASS name=tab-bar size=default device=${SE}`])
  // As a screen it would find the wines of the one before it.
  assert.match(run('sim-prepare.sh', { SIM_SCREENS: 'ocr first-run' }).output, /SIM_SCREENS can't have 'first-run'/)
})

// Maestro calls text visible while a scrolling box hides it, so the first
// version of this flow passed without scrolling (#627).
test('ranking-dialog proves the list moved, and that "Not now" still works at its end', () => {
  const body = readFileSync(join(ROOT, 'mobile/flows/ranking-dialog.yaml'), 'utf8')
  const modal = readFileSync(join(ROOT, 'src/components/RankingPreferenceModal.tsx'), 'utf8')
  const steps = [
    '- takeScreenshot: top\n', '          duration: 60\n', '- assertNotVisible: "Personalize your rankings"\n',
    '    above: "Skip it and both count equally\\\\..*"\n', '- takeScreenshot: bottom\n', '- tapOn: "Not now"\n', '    notVisible: "Not now"\n',
  ].map((step) => body.indexOf(step))
  assert.ok(!steps.includes(-1) && steps.every((at, i) => i === 0 || at > steps[i - 1]), steps.join(' '))
  // The heading has to be inside the box that scrolls, and the note outside it.
  const box = modal.slice(modal.indexOf('ref={bodyRef}>'), modal.indexOf('ranking-onboarding-footer'))
  assert.ok(box.includes('Personalize your rankings') && !box.includes('Skip it and both count equally'))
  assert.ok(modal.includes('Skip it and both count equally.'))
})

test('no flow trusts scrollUntilVisible, and after-save photographs its own screen', () => {
  for (const flow of FLOWS) assert.ok(!/^\s*- scrollUntilVisible/m.test(readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8')), flow)
  assert.match(readFileSync(join(ROOT, 'mobile/flows/after-save.yaml'), 'utf8'), /- takeScreenshot: open\n- tapOn: "Done"/)
})

test('the sample screens are in a screenshot bundle and never in a release one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'decanti-samples-'))
  const bundle = (name: string, env: Record<string, string>) => {
    const out = join(dir, name)
    execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'mobile', '--outDir', out, '--logLevel', 'error'], {
      cwd: ROOT, env: { ...process.env, VITE_SCREENSHOT_MODE: '', VITE_TEST_SERVER: '', ...env }, stdio: 'pipe',
    })
    return readdirSync(join(out, 'assets')).filter((file) => file.endsWith('.js')).map((file) => `${file}\n${readFileSync(join(out, 'assets', file), 'utf8')}`).join('\n')
  }
  try {
    // A wine on the sample menu, MenuScan's way in, the evidence lines and the module itself.
    const marks = ['stand-in-launches', 'saved-here', 'Quarry Lane Number Seven', 'decanti:screenshot-menu', 'DECANTI_TEXT', 'DECANTI_SCREEN', 'sampleScreens', 'share-closed-by-', 'reminders-', 'decanti.screenshot-launch', 'DECANTI_DATA', 'start-empty', 'photo-picked', 'menu-read', 'friend-reply', 'friend-refused', 'way-in-said', 'email-said', 'photo-said', 'after-background', 'pretends to be ', 'stands in for the App Store', 'welcome-offline', 'guide-offline', 'badge-toast:', 'pro-parts', 'Moth and Lantern Merlot', 'Réserve Spéciale']
    const release = bundle('release', {})
    for (const mark of marks) assert.ok(!release.includes(mark), `${mark} is in a release bundle`)
    const screenshots = bundle('screenshots', { VITE_SCREENSHOT_MODE: '1' })
    // The stand-in server (#648) is in neither, and takes both flags: its address, its key and what asks for it.
    const ADDRESS = 'http://127.0.0.1:8787'
    const stand = ['http://127.0.0.1', 'decanti-stand-in']
    for (const mark of [...stand, 'server-reached']) assert.ok(!release.includes(mark), `${mark} is in a release bundle`)
    assert.ok(!screenshots.includes(stand[0]), 'the ordinary screenshot bundle has the address')
    const served = bundle('served', { VITE_SCREENSHOT_MODE: '1', VITE_TEST_SERVER: ADDRESS })
    for (const mark of [ADDRESS, ...stand, 'server-reached']) assert.ok(served.includes(mark), `${mark} isn't in the bundle for the stand-in server, so the check above proves nothing`)
    // Were the address set for a release by mistake, nothing would use it, and check_ios_links.py would stop the .ipa.
    const mistake = bundle('mistake', { VITE_TEST_SERVER: ADDRESS })
    for (const mark of [stand[1], 'server-reached']) assert.ok(!mistake.includes(mark), `${mark} is in a release bundle built with VITE_TEST_SERVER`)
    // The menu's picture is only ever in the simulator's photo library.
    for (const name of ['release', 'screenshots']) assert.deepEqual((readdirSync(join(dir, name), { recursive: true }) as string[]).filter((file) => /sample-menu/.test(file)), [])
    for (const mark of marks) assert.ok(screenshots.includes(mark), `${mark} isn't in the screenshot bundle, so the check above proves nothing`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
