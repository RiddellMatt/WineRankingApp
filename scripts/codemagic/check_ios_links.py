#!/usr/bin/env python3
"""Fail a build that can't start on the oldest iPhones it is offered to (#627), or that has parts of a test build (#648).

Usage: python3 scripts/codemagic/check_ios_links.py <App.ipa or App.app>

iOS stops an app before any of its code runs when a library it strongly links
to isn't there ("dyld: Library not loaded"). The store sees nothing wrong, and
a phone on a new iOS starts it. So this reads the load commands of the app and
of every library, framework and extension inside it, and fails if one strongly
links to a library in NEWER_THAN that came after the app's minimum iOS. A weak
link is fine: iOS leaves a missing one out.

It fails, too, on what only a simulator build may have: the address of the
stand-in server (http://127.0.0.1, src/lib/testServer.ts) or its made-up key in
any file that isn't a program, or an App Transport Security exception, which
nothing in ios/ asks for.

And when it can't read a program it expects to find. Exit codes: 0 fine, 1 a
bad link or a part of a test build, 2 couldn't check.

It proves only that none of the libraries in NEWER_THAN is strongly linked, not
that the app starts on an old iPhone.
"""

import os
import plistlib
import re
import struct
import sys
import zipfile

# Library -> the first iOS that has it. A name here can block a release, so add
# one only with evidence. Not a copy of the dates in Apple's documentation: it
# gives WebKit and JavaScriptCore as iOS 16, and both are far older.
NEWER_THAN = {
    # Crashed the test build on iOS 16.2, and reported by others on iOS 17
    # (developer.apple.com/forums/thread/858073).
    "/System/Library/Frameworks/SwiftUICore.framework/SwiftUICore": (18, 0),
    # Dates from Apple's documentation. Xcode weakly links the first two in this
    # app (TestFlight build 129), which agrees with them.
    "/System/Library/Frameworks/AppIntents.framework/AppIntents": (16, 0),
    "/System/Library/Frameworks/MarketplaceKit.framework/MarketplaceKit": (17, 4),
    "/System/Library/Frameworks/CoreTransferable.framework/CoreTransferable": (16, 0),
    "/System/Library/Frameworks/Symbols.framework/Symbols": (17, 0),
    "/usr/lib/swift/libswift_StringProcessing.dylib": (16, 0),  # Swift's Regex
    "/usr/lib/swift/libswiftObservation.dylib": (17, 0),
}

# Never in a release: src/lib/testServer.ts and scripts/sim-screenshots.sh.
TEST_ONLY = {b"http://127.0.0.1": "the stand-in server's address", b"decanti-stand-in": "the stand-in server's key"}

# Load commands that name a library (mach-o/loader.h). Only the weak one lets
# the app start without it. An older iOS goes by the command alone, whatever
# newer flags sit beside it.
STRONG = {0xC, 0x8000001F, 0x80000023, 0x20}  # load, re-export, upward, lazy
WEAK = {0x80000018}
MACH_O = {b"\xcf\xfa\xed\xfe": "<", b"\xfe\xed\xfa\xcf": ">", b"\xce\xfa\xed\xfe": "<", b"\xfe\xed\xfa\xce": ">"}
WIDE = {b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf"}
FAT = {b"\xca\xfe\xba\xbe": 20, b"\xca\xfe\xba\xbf": 32}  # size of one slice's entry


class Unreadable(Exception):
    pass


def links(data):
    """Every (library, is strong) that a Mach-O file names, in all its slices."""
    magic = data[:4]
    try:
        if magic in FAT:
            count = struct.unpack_from(">I", data, 4)[0]
            if not 0 < count < 32:
                raise Unreadable("a universal file with %d slices" % count)
            found = []
            for i in range(count):
                at = 8 + i * FAT[magic]
                offset, size = struct.unpack_from(">QQ" if FAT[magic] == 32 else ">II", data, at + 8)
                piece = data[offset:offset + size]
                if len(piece) != size or piece[:4] not in MACH_O:
                    raise Unreadable("a slice that isn't a program")
                found += links(piece)
            return found
        if magic not in MACH_O:
            raise Unreadable("not a Mach-O program")
        order = MACH_O[magic]
        count, size = struct.unpack_from(order + "II", data, 16)
        at = start = 32 if magic in WIDE else 28
        if start + size > len(data):
            raise Unreadable("cut off inside its load commands")
        found = []
        for _ in range(count):
            command, length = struct.unpack_from(order + "II", data, at)
            if length < 8 or at + length > start + size:
                raise Unreadable("a load command that runs past the others")
            if command in STRONG or command in WEAK:
                name = struct.unpack_from(order + "I", data, at + 8)[0]
                text = data[at + name:at + length].split(b"\0")[0].decode("utf-8", "replace")
                if name < 12 or not text:
                    raise Unreadable("a library with no name")
                found.append((text, command in STRONG))
            at += length
        if at != start + size:
            raise Unreadable("load commands that don't add up")
        return found
    except struct.error:
        raise Unreadable("cut off")


def open_app(path):
    """The app's files as {path inside the .app: read function}."""
    if os.path.isdir(path):
        files = {}
        for folder, _, names in os.walk(path):
            for name in names:
                full = os.path.join(folder, name)
                files[os.path.relpath(full, path)] = lambda full=full: open(full, "rb").read()
        return files
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as error:
        raise Unreadable("%s: %s" % (path, error))
    inside = [re.match(r"Payload/([^/]+\.app)/(.+[^/])$", name) for name in archive.namelist()]
    if len({match.group(1) for match in inside if match}) != 1:
        raise Unreadable("%s: expected one app in Payload/" % path)
    return {match.group(2): lambda name=match.string: archive.read(name) for match in inside if match}


def info(files, bundle):
    name = os.path.join(bundle, "Info.plist")
    try:
        return plistlib.loads(files[name]())
    except Exception as error:
        raise Unreadable("%s: %s" % (name, error if name in files else "missing"))


def minimum(files, bundle):
    value = str(info(files, bundle).get("MinimumOSVersion", ""))
    if not re.match(r"\d+(\.\d+)*$", value):
        raise Unreadable("no MinimumOSVersion in %s" % os.path.join(bundle, "Info.plist"))
    return tuple(int(n) for n in (value + ".0").split(".")[:2])


def check(files):
    """Prints what each program links to. Returns the bad links, in words."""
    # Every bundle that must hold a program, with "" for the app itself.
    bundles = {""}
    for name in files:
        parts = name.split("/")
        bundles |= {"/".join(parts[:i]) for i in range(1, len(parts)) if re.search(r"\.(app|appex|framework)$", parts[i - 1])}
    expected = {os.path.join(bundle, str(info(files, bundle).get("CFBundleExecutable", "?"))) for bundle in bundles}
    missing = sorted(expected - set(files))
    if missing:
        raise Unreadable("%s: missing" % ", ".join(missing))

    bad = []
    for name in sorted(files):
        data = files[name]()
        if name not in expected and data[:4] not in MACH_O and data[:4] not in FAT:
            continue
        try:
            found = links(data)
        except Unreadable as error:
            raise Unreadable("%s: %s" % (name, error))
        # An extension may ask for a newer iOS than the app; a framework runs in whatever loads it.
        owner = max((b for b in bundles if not b.endswith(".framework") and (name.startswith(b + "/") or not b)), key=len)
        oldest = minimum(files, owner)
        print("%s: %d strong and %d weak links, for iOS %d.%d and later"
              % (name, sum(strong for _, strong in found), sum(not strong for _, strong in found), *oldest))
        for library, strong in sorted(set(found)):
            since = NEWER_THAN.get(library)
            if since and since > oldest:
                print("  %s %s (iOS %d.%d)" % ("STRONG" if strong else "weak, fine:", library, *since))
                if strong:
                    bad.append("%s needs %s, which came with iOS %d.%d, but is offered to iOS %d.%d"
                               % (name, library, *since, *oldest))
    return bad


def test_parts(files):
    """What this app has that only a test build may have, in words."""
    found = []
    for name in sorted(files):
        data = files[name]()
        if data[:4] in MACH_O or data[:4] in FAT:
            continue
        found += ["%s has %s" % (name, what) for text, what in TEST_ONLY.items() if text in data]
    security = info(files, "").get("NSAppTransportSecurity")
    if security:
        found.append("Info.plist has an App Transport Security exception: %s" % security)
    return found


def main(paths):
    if len(paths) != 1:
        print("IOS_LINKS FAIL: expected one .ipa or .app, got %d." % len(paths), file=sys.stderr)
        return 2
    try:
        files = open_app(paths[0])
        bad = check(files)
        parts = test_parts(files)
    except (Unreadable, OSError, zipfile.BadZipFile) as error:
        print("IOS_LINKS FAIL: couldn't check the app, so it isn't safe to ship. %s" % error, file=sys.stderr)
        return 2
    for line in bad:
        print("IOS_LINKS FAIL: %s. It would crash at launch there." % line, file=sys.stderr)
    for line in parts:
        print("IOS_LINKS FAIL: %s. Only a test build may have that." % line, file=sys.stderr)
    if not bad and not parts:
        print("IOS_LINKS PASS")
    return 1 if bad or parts else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
