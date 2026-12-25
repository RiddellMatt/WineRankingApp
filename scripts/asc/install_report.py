"""Installs by source type and by campaign link, from Apple's App Downloads report (#538).

asc_request.py runs this for an entry like {"report": "installs", "app": "6829230183", "days": 7}.
It only reads. Apple makes the files once a day after someone has asked for them (one
"ongoing" analyticsReportRequest, a write that needs the owner's approval); until then this
says so and shows the request.

Two of Apple's files are used, because each lacks something:
- "Standard", daily: exact counts by source type, no campaigns.
- "Detailed", weekly: campaigns, but Apple leaves out any row with fewer than 5 people and
  shifts the rest by a few. Weekly loses fewer rows than daily. Each week is published the
  Friday after it ends, so it can be older than the days above it.
https://developer.apple.com/documentation/analytics-reports/app-download
"""

import csv
import gzip
import io
from collections import defaultdict
from datetime import date, timedelta
from urllib.parse import urlencode

# Updates and restores from a backup are in the same file and aren't installs.
FIRST, AGAIN = "first-time download", "redownload"
NO_CAMPAIGN = "(no campaign link)"


class ReportError(Exception):
    """Something the reader has to act on; the message says what."""


def ongoing_request(app: str) -> dict:
    return {"method": "POST", "path": "/v1/analyticsReportRequests", "body": {"data": {
        "type": "analyticsReportRequests", "attributes": {"accessType": "ONGOING"},
        "relationships": {"app": {"data": {"type": "apps", "id": app}}}}}}


def rows_of(raw: bytes) -> list[dict]:
    """A report file's rows, by column name: Apple moves columns and doesn't promise case."""
    lines = csv.reader(io.StringIO(gzip.decompress(raw).decode("utf-8-sig")), delimiter="\t",
                       quoting=csv.QUOTE_NONE)
    head = [name.strip().lower() for name in next(lines, [])]
    missing = {"date", "app apple identifier", "download type", "source type", "counts"} - set(head)
    if missing:
        raise ReportError(f"Apple's file has no {sorted(missing)} column. It has: {head}")
    return [dict(zip(head, (v.strip() for v in line))) for line in lines if line]


def tally(rows: list[dict], column: str, empty: str) -> dict[str, dict[str, int]]:
    """{value of column: {"first": n, "again": n}}, most first-time downloads first."""
    out: dict[str, dict[str, int]] = defaultdict(lambda: {"first": 0, "again": 0})
    for row in rows:
        kind = {FIRST: "first", AGAIN: "again"}.get(row["download type"].lower())
        if kind:
            out[row.get(column) or empty][kind] += int(row["counts"])
    return dict(sorted(out.items(), key=lambda item: (-item[1]["first"], -item[1]["again"], item[0])))


class InstallReport:
    """`get(path)` returns one parsed API answer; `download(url)` a file's bytes."""

    def __init__(self, get, download, app: str):
        self.get, self.download, self.app = get, download, app

    def all(self, path: str, **query) -> list[dict]:
        page = f"{path}?{urlencode({**query, 'limit': 200})}"
        found = []
        while page:
            answer = self.get(page)
            found += answer["data"]
            page = answer.get("links", {}).get("next")
        return found

    def reports(self) -> dict[str, str]:
        """Ids of the two download reports, by level."""
        asked = self.all(f"/v1/apps/{self.app}/analyticsReportRequests", **{"filter[accessType]": "ONGOING"})
        live = [r for r in asked if not r["attributes"].get("stoppedDueToInactivity")]
        if not live:
            why = "Apple stopped it because nobody read it" if asked else "nobody has asked Apple for it"
            raise ReportError(f"No install report is being made: {why}. Starting one is a write, so it needs "
                              f"the owner's approval; the first files come 1 to 2 days later:\n{ongoing_request(self.app)}")
        listed = self.all(f"/v1/analyticsReportRequests/{live[0]['id']}/reports", **{"filter[category]": "COMMERCE"})
        names = {r["attributes"]["name"].lower(): r["id"] for r in listed}
        found = {level: names.get(f"app downloads {level}") for level in ("standard", "detailed")}
        if not all(found.values()):
            raise ReportError(f"Apple lists no App Downloads report under the expected name. It lists: {sorted(names)}")
        return found

    def instances(self, report: str, granularity: str) -> dict[date, str]:
        listed = self.all(f"/v1/analyticsReports/{report}/instances", **{"filter[granularity]": granularity})
        return {date.fromisoformat(i["attributes"]["processingDate"]): i["id"] for i in listed}

    def rows(self, instance: str) -> list[dict]:
        segments = self.all(f"/v1/analyticsReportInstances/{instance}/segments")
        rows = [row for s in segments for row in rows_of(self.download(s["attributes"]["url"]))]
        return [r for r in rows if r["app apple identifier"] == self.app]

    def by_source(self, report: str, days: int) -> dict | None:
        """The last `days` finished days. A day is finished two days later."""
        made = self.instances(report, "DAILY")
        if not made:
            return None
        end = max(made) - timedelta(days=2)
        start = end - timedelta(days=days - 1)
        by_day: dict[str, list[dict]] = {}
        # Oldest first: a newer file replaces a day, it doesn't add to it.
        for processed in sorted(d for d in made if d > start):
            fresh = defaultdict(list)
            for row in self.rows(made[processed]):
                fresh[row["date"]].append(row)
            by_day.update(fresh)
        wanted = [(start + timedelta(days=n)).isoformat() for n in range(days)]
        rows = [row for day in wanted for row in by_day.get(day, [])]
        return {"from": wanted[0], "to": wanted[-1], "days_without_data": [d for d in wanted if d not in by_day],
                "installs": tally(rows, "source type", "Unavailable")}

    def by_campaign(self, report: str) -> dict | None:
        """The newest finished week, Monday to Sunday."""
        made = self.instances(report, "WEEKLY")
        if not made:
            return None
        rows = self.rows(made[max(made)])
        if not rows:
            return None
        week = max(row["date"] for row in rows)
        return {"from": week, "to": (date.fromisoformat(week) + timedelta(days=6)).isoformat(),
                "installs": tally([r for r in rows if r["date"] == week], "campaign", NO_CAMPAIGN)}

    def read(self, days: int = 7) -> dict:
        ids = self.reports()
        return {"by_source": self.by_source(ids["standard"], days), "by_campaign": self.by_campaign(ids["detailed"])}


def as_text(result: dict) -> str:
    out = []
    for title, part, note in (
        ("Installs by source type", result["by_source"], ""),
        ("Installs by campaign link", result["by_campaign"],
         "Apple leaves out rows under 5 people and shifts the others by a few."),
    ):
        if part is None:
            out.append(f"{title}: Apple has no file yet.")
            continue
        out.append(f"{title}, {part['from']} to {part['to']} (first-time / again)")
        out += [f"  {name}: {n['first']} / {n['again']}" for name, n in part["installs"].items()] or ["  none"]
        if part.get("days_without_data"):
            out.append(f"  No data from Apple for: {', '.join(part['days_without_data'])}")
        if note:
            out.append(f"  {note}")
    return "\n".join(out)
