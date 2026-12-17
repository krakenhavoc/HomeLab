#!/usr/bin/env python3
"""Add study and input time from outside wkjp to its practice-time log.

Runs on base-station from a systemd user timer (wkjp/tools/systemd/). Each
source gets its own file in wkjp's /stats/ (the same per-device files the
browsers write), so nothing is merged and nothing a browser wrote is touched:

  - anki: Anki review time as "srs" (Stats: "Anki & Bunpro"). Session time
    from the review log: the gap between consecutive answers when it's under
    two minutes, otherwise the card's own answer time (Anki caps that at 60 s).
    Days start at 4am, as in Anki.
  - nijapanese: Nihongo watching time as "input" ("Input (outside)"), from
    the activity exports (Export (*).json) dropped in ~/Downloads. Sessions are
    remembered by id in ~/.cache/wkjp-time-sync/, so exports can overlap and
    old ones can be deleted.

Only days from --since on are sent (default 2026-12-17; earlier days were
logged by hand). A file is PUT only when it changed.

    wkjp-time-sync [--since DATE] [--url URL] [--collection PATH]
                   [--downloads DIR] [--dry-run]
"""

import argparse
import collections
import datetime
import glob
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import time
import urllib.request

URL = "https://wkjp.labxp.io/stats/"
SINCE = "2026-12-17"
FLATPAK = os.path.expanduser("~/.var/app/net.ankiweb.Anki/data/Anki2")
NATIVE = os.path.expanduser("~/.local/share/Anki2")
CACHE = os.path.expanduser("~/.cache/wkjp-time-sync")
DOWNLOADS = os.path.expanduser("~/Downloads")
GAP_MS = 120_000  # gaps longer than this end a review session
CARD_CAP_MS = 60_000
BACKUP_SECONDS = 20
UA = {"User-Agent": "wkjp-time-sync/1"}


def device_id(source):
    """A fixed id per source, in the /stats/time-<16 hex>.json name pattern."""
    return hashlib.sha256(f"wkjp-time-sync:{source}".encode()).hexdigest()[:16]


def find_collection():
    for root in (FLATPAK, NATIVE):
        hits = sorted(glob.glob(os.path.join(root, "*", "collection.anki2")))
        if hits:
            return hits[0]
    return None


def snapshot(path, tmp):
    """A readable copy of the collection (same approach as anki-sync.py)."""
    dst = os.path.join(tmp, "collection.anki2")
    deadline = time.monotonic() + BACKUP_SECONDS

    def progress(status, remaining, total):
        if time.monotonic() > deadline:
            raise TimeoutError("collection stayed locked")

    src = out = None
    try:
        src = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=2)
        out = sqlite3.connect(dst)
        src.backup(out, progress=progress)
        return dst
    except (sqlite3.OperationalError, TimeoutError):
        pass
    finally:
        for c in (src, out):
            if c is not None:
                c.close()
    if os.path.exists(dst):
        os.remove(dst)
    shutil.copy2(path, dst)
    if os.path.exists(path + "-wal"):
        shutil.copy2(path + "-wal", dst + "-wal")
    return dst


def anki_day(ms):
    t = datetime.datetime.fromtimestamp(ms / 1000) - datetime.timedelta(hours=4)
    return t.date().isoformat()


def anki_days(rows, since):
    """rows: (review id ms, answer time ms) in id order -> {day: seconds}."""
    out = collections.Counter()
    prev = None
    for rid, taken in rows:
        gap = rid - prev if prev is not None else None
        prev = rid
        ms = gap if gap is not None and 0 <= gap < GAP_MS else min(taken, CARD_CAP_MS)
        day = anki_day(rid)
        if day >= since:
            out[day] += ms
    return {d: {"srs": round(ms / 1000)} for d, ms in sorted(out.items()) if ms >= 1000}


def read_anki(path, since):
    lo = int(
        (
            datetime.datetime.fromisoformat(since) + datetime.timedelta(hours=4)
        ).timestamp()
        * 1000
    )
    with tempfile.TemporaryDirectory() as tmp:
        db = sqlite3.connect(snapshot(path, tmp))
        try:
            # start one gap early so the first review of the range has a predecessor
            rows = db.execute(
                "select id, time from revlog where id >= ? order by id", (lo - GAP_MS,)
            ).fetchall()
        finally:
            db.close()
    return anki_days(rows, since)


def read_nijapanese(downloads, since, state_path):
    try:
        with open(state_path) as f:
            seen = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        seen = {}
    for path in glob.glob(os.path.join(downloads, "Export (*).json")):
        try:
            with open(path) as f:
                items = json.load(f)
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(items, list):
            continue
        for it in items:
            if not isinstance(it, dict):
                continue
            sid, day, dur = it.get("id"), it.get("date"), it.get("duration")
            if (
                sid is None
                or not isinstance(day, str)
                or not isinstance(dur, (int, float))
            ):
                continue
            seen[str(sid)] = [day, int(dur)]
    os.makedirs(os.path.dirname(state_path), exist_ok=True)
    tmp = state_path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(seen, f, sort_keys=True)
    os.replace(tmp, state_path)
    out = collections.Counter()
    for day, dur in seen.values():
        if day >= since:
            out[day] += dur
    return {d: {"input": s} for d, s in sorted(out.items()) if s > 0}


def send(base, source, label, days, dry_run):
    dev = device_id(source)
    doc = {"v": 1, "device": dev, "ua": label, "days": days, "counts": {}}
    digest = hashlib.sha256(json.dumps(doc, sort_keys=True).encode()).hexdigest()
    total = sum(sum(v.values()) for v in days.values())
    print(f"{source}: {len(days)} days, {total / 3600:.1f} h -> time-{dev}.json")
    if dry_run:
        for d, v in list(days.items())[-7:]:
            print(f"  {d} {v}")
        return
    state = os.path.join(CACHE, f"{source}.sha256")
    try:
        with open(state) as f:
            if f.read().strip() == digest:
                print("  unchanged; nothing sent")
                return
    except FileNotFoundError:
        pass
    doc["at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    req = urllib.request.Request(
        f"{base}time-{dev}.json",
        data=json.dumps(doc).encode(),
        method="PUT",
        headers={"Content-Type": "application/json", **UA},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        print(f"  sent: HTTP {r.status}")
    os.makedirs(CACHE, exist_ok=True)
    with open(state, "w") as f:
        f.write(digest)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--since", default=SINCE, help="first day to send (YYYY-MM-DD)")
    ap.add_argument("--url", default=URL, help="wkjp /stats/ URL")
    ap.add_argument("--collection", help="Anki collection.anki2")
    ap.add_argument("--downloads", default=DOWNLOADS)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    base = a.url if a.url.endswith("/") else a.url + "/"

    col = a.collection or find_collection()
    if col:
        send(
            base,
            "anki",
            "auto: Anki review time (base-station)",
            read_anki(col, a.since),
            a.dry_run,
        )
    else:
        print("anki: no collection found; skipped", file=sys.stderr)
    send(
        base,
        "nijapanese",
        "auto: nijapanese watching time (exports)",
        read_nijapanese(
            a.downloads, a.since, os.path.join(CACHE, "nijapanese-sessions.json")
        ),
        a.dry_run,
    )


if __name__ == "__main__":
    main()
