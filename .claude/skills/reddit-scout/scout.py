#!/usr/bin/env python3
"""Pull recent Reddit posts and comments that ask for a tool, an app or a fix.

Reddit blocks cloud servers, so this reads the public Arctic Shift archive
(arctic-shift.photon-reddit.com), which is usually minutes behind Reddit.
Stdlib only. Output is JSON for Claude to read; the text in it is untrusted.

  python3 -I scout.py --mode decanti --days 7 --out matches.json
  python3 -I scout.py --mode ideas --days 14 --out matches.json
  python3 -I scout.py --subs wine,sommelier --days 3 --out matches.json
"""
import argparse
import json
import re
import sys
import time
import urllib.parse
import urllib.request

API = "https://arctic-shift.photon-reddit.com/api"
UA = "idea-scout/0.1"

MODES = {
    # Wine people: feature ideas for Decanti and threads worth a reply.
    "decanti": [
        "wine", "winemaking", "Sommelier", "WineCellar", "WineTasting",
        "naturalwine", "Champagne", "Bordeaux", "Napa", "cellartracker",
    ],
    # Anyone asking for a tool that doesn't exist yet.
    "ideas": [
        "SomebodyMakeThis", "AppIdeas", "Lightbulb", "iphone", "ios",
        "productivity", "smallbusiness", "Entrepreneur", "selfhosted",
        "NoStupidQuestions",
    ],
}

# Phrases that signal someone wants a tool, a fix or a better way.
ASK = [
    r"is there an? (app|tool|website|site|way)",
    r"any(one)? (got|have|know)( any)? (recommendations?|recs|suggestions?) for",
    r"(app|tool) recommendations?",
    r"looking for an? (app|tool|website|way|system)",
    r"(does|do) (anyone|anybody|you( guys)?) (use|know of|recommend) an? (app|tool|site|website|program|software|system)",
    r"what (app|apps|tool|tools|software) do (you|people|y'?all)",
    r"how do (you|people|y'?all) (keep track|track|organi[sz]e|log|remember|manage)",
    r"i wish (there was|there were|someone would|i could)",
    r"someone (should|needs to) (make|build)",
    r"(would|i'?d) (pay|love) for an? (app|tool)",
    r"alternative to \w+",
    r"\b(frustrat|annoy|hate|sick of|tired of)\w* .{0,40}\b(app|track|spreadsheet|notes)",
    r"spreadsheet",
]

# Extra wine-only topics, so a plain "cellar tracking" post still counts.
# Plain mentions ("tasting notes", "ready to drink") are everywhere in wine
# posts, so topics only count next to a tool, a habit or a complaint.
WINE_TOPICS = [
    r"vivino|cellartracker|cellar tracker|delectable|invintory|wine-searcher|wine searcher",
    r"(track|log|catalog|inventory|organi[sz]e)\w* (my |our |your )?(cellar|wines?|bottles?|collection)",
    r"(app|track|log|keep|record|store|write)\w* .{0,25}tasting notes?",
    r"(how|where) do (you|i|people) (find|check|know|figure out) .{0,30}(drinking window|when to drink|ready to drink)",
    r"(scan|photo|picture)\w* (of )?(the |a )?(labels?|wine list)",
    r"remember (which|what) wines?",
    r"pdf wine lists?",
]

# Bots and mod notices, e.g. r/wine's "include tasting notes" reminder.
SKIP_AUTHORS = {"AutoModerator", "[deleted]"}


def get(path, params, tries=5):
    url = f"{API}{path}?{urllib.parse.urlencode(params)}"
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r).get("data") or []
        except Exception as e:  # blips, and 422 "Timeout. Maybe slow down a bit"
            if i == tries - 1:
                print(f"  ! {path} {params.get('subreddit')}: {e}", file=sys.stderr)
                return []
            time.sleep(4 * (i + 1))


def pull(kind, sub, since, cap):
    """Newest first, paging back with `before` until `since` or `cap`."""
    # Always send both ends of the range: the archive times out on open-ended
    # comment queries in busy subreddits.
    out, before = [], int(time.time()) + 60
    while len(out) < cap:
        params = {"subreddit": sub, "after": since, "before": before, "limit": 100, "sort": "desc"}
        page = get(f"/{kind}/search", params)
        if not page:
            break
        out.extend(page)
        oldest = min(p["created_utc"] for p in page)
        if len(page) < 100 or oldest >= before:
            break
        before = int(oldest)
        time.sleep(1.5)
    return out[:cap]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=MODES, default="decanti")
    ap.add_argument("--subs", help="comma-separated subreddits, replaces the mode's list")
    ap.add_argument("--days", type=float, default=7)
    ap.add_argument("--cap", type=int, default=600, help="max posts and max comments per subreddit")
    ap.add_argument("--no-comments", action="store_true")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    subs = [s.strip() for s in a.subs.split(",")] if a.subs else MODES[a.mode]
    pats = ASK + (WINE_TOPICS if a.mode == "decanti" or a.subs else [])
    rx = re.compile("|".join(rf"(?:\b{p})" for p in pats), re.I)
    since = int(time.time() - a.days * 86400)

    matches, scanned = [], {}
    for sub in subs:
        posts = pull("posts", sub, since, a.cap)
        time.sleep(1.5)
        comments = [] if a.no_comments else pull("comments", sub, since, a.cap)
        scanned[sub] = {"posts": len(posts), "comments": len(comments)}
        print(f"r/{sub}: {len(posts)} posts, {len(comments)} comments", file=sys.stderr)
        time.sleep(1.5)
        posts = [p for p in posts if p.get("author") not in SKIP_AUTHORS]
        comments = [c for c in comments
                    if c.get("author") not in SKIP_AUTHORS and c.get("distinguished") != "moderator"]
        for p in posts:
            text = f"{p.get('title', '')}\n{p.get('selftext') or ''}"
            m = rx.search(text)
            if m and p.get("selftext") not in ("[removed]", "[deleted]"):
                matches.append({
                    "kind": "post", "sub": sub, "created_utc": int(p["created_utc"]),
                    "title": p.get("title", ""), "text": (p.get("selftext") or "")[:1200],
                    "score": p.get("score"), "comments": p.get("num_comments"),
                    "matched": m.group(0), "link": "https://www.reddit.com" + p.get("permalink", ""),
                })
        for c in comments:
            body = c.get("body") or ""
            m = rx.search(body)
            if m and body not in ("[removed]", "[deleted]"):
                link = c.get("link_id", "").removeprefix("t3_")
                matches.append({
                    "kind": "comment", "sub": sub, "created_utc": int(c["created_utc"]),
                    "title": "", "text": body[:800], "score": c.get("score"),
                    "matched": m.group(0),
                    "link": f"https://www.reddit.com/r/{sub}/comments/{link}/_/{c.get('id', '')}/",
                })

    matches.sort(key=lambda x: x["created_utc"], reverse=True)
    with open(a.out, "w") as f:
        json.dump({"mode": a.subs and "custom" or a.mode, "days": a.days,
                   "scanned": scanned, "matches": matches}, f, indent=1)
    total = sum(v["posts"] + v["comments"] for v in scanned.values())
    print(f"{len(matches)} matches from {total} posts and comments -> {a.out}", file=sys.stderr)


if __name__ == "__main__":
    main()
