#!/usr/bin/env python3
"""Send the learner's GENKI lesson data to wkjp's /genki/, for the Genki tab.

Runs on base-station from a systemd user timer (wkjp/tools/systemd/). The data
lives in ~/Documents/Nihongo/derived and is never in git: it comes from the
learner's own copies of the books. Only the files nginx accepts are sent:

  index.json, lessons.json, vocab/LNN.json, wb/NNN.json (worksheet text for
  typed answers), pages/{tb,wb}-NNN.png

Graded answers (genki/hw/) are written by the app and never sent from here.

Each file is PUT only when its SHA-256 differs from what was last sent. If the
VM has lost the data (index.json gives 404, e.g. after a rebuild), everything
is sent again.

    wkjp-genki-sync [--dir PATH] [--url URL] [--dry-run] [--all]
"""

import argparse
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.request

DIR = os.path.expanduser("~/Documents/Nihongo/derived")
URL = "https://wkjp.labxp.io/genki/"
STATE = os.path.expanduser("~/.cache/wkjp-genki-sync/sent.json")
# Must match nginx's /genki/ location in wkjp/nginx/default.conf.
ALLOWED = re.compile(
    r"^(index\.json|lessons\.json|vocab/L\d{2}\.json|wb/\d{3}\.json|pages/(tb|wb)-\d{3}\.png)$"
)
UA = {"User-Agent": "wkjp-genki-sync/1"}


def files(root):
    out = []
    for dirpath, _, names in os.walk(root):
        for n in names:
            rel = os.path.relpath(os.path.join(dirpath, n), root).replace(os.sep, "/")
            if ALLOWED.match(rel):
                out.append(rel)
    # index.json last: the tab appears only once everything else is there.
    return sorted(out, key=lambda r: (r == "index.json", r))


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def remote_has_index(base):
    req = urllib.request.Request(base + "index.json", method="HEAD", headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=30):
            return True
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return False
        raise


def load_state():
    try:
        with open(STATE) as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def save_state(state):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(state, f, indent=1, sort_keys=True)
    os.replace(tmp, STATE)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dir", default=DIR, help="derived data folder")
    ap.add_argument("--url", default=URL, help="base URL ending in /genki/")
    ap.add_argument("--dry-run", action="store_true", help="list, send nothing")
    ap.add_argument("--all", action="store_true", help="send every file")
    a = ap.parse_args()
    base = a.url if a.url.endswith("/") else a.url + "/"

    if not os.path.isfile(os.path.join(a.dir, "index.json")):
        sys.exit(f"no index.json in {a.dir}; nothing to send")
    rels = files(a.dir)
    state = {} if a.all else load_state()
    if state and not a.dry_run and not remote_has_index(base):
        print("wkjp has no genki/index.json; sending everything again")
        state = {}

    todo = []
    for rel in rels:
        digest = sha(os.path.join(a.dir, rel))
        if state.get(rel) != digest:
            todo.append((rel, digest))
    print(f"{len(rels)} files, {len(todo)} to send")
    if a.dry_run:
        for rel, _ in todo:
            print("  " + rel)
        return

    for rel, digest in todo:
        ctype = "image/png" if rel.endswith(".png") else "application/json"
        with open(os.path.join(a.dir, rel), "rb") as f:
            body = f.read()
        req = urllib.request.Request(
            base + rel,
            data=body,
            method="PUT",
            headers={"Content-Type": ctype, **UA},
        )
        with urllib.request.urlopen(req, timeout=60) as r:
            if r.status not in (200, 201, 204):
                sys.exit(f"{rel}: HTTP {r.status}")
        state[rel] = digest
        save_state(state)
    if todo:
        print(f"sent {len(todo)}")
    else:
        print("unchanged; nothing sent")


if __name__ == "__main__":
    main()
