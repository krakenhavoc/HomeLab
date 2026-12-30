#!/usr/bin/env python3
"""Send the learner's Bunpro grammar progress and due counts to wkjp.

Runs on base-station from a systemd user timer (wkjp/tools/systemd/). Two
read-only requests to Bunpro, then one PUT of wkjp's /bunpro/status.json:

  - /user_stats/jlpt_progress_mixed: grammar points in each SRS stage per JLPT
    level. Started = the five stages added up.
  - /user/due: reviews waiting now. Optional: without it the grammar counts
    still go.

    wkjp-bunpro-sync [--token-file PATH] [--url URL] [--dry-run]

Bunpro has no official API. It allows the community to use its website's one
(https://community.bunpro.jp/t/164173), which can change without warning; the
routes are written up at https://github.com/cbullard-dev/bunpro-community-api.
The token is the one in Bunpro's Settings > API, kept in a file only its owner
can read. It goes to api.bunpro.jp in a header and nowhere else: not to wkjp,
not into a URL, not into the log. Requests are throttled, so there are no
retries; the next run tries again. An answer in an unknown shape stops the
run, and wkjp keeps what it had.

Output: {"v":1, "at", "grammar": {"N5": {"started", "total"}, ... "N1"},
"due": {"grammar", "vocab"} or null}
"""
import argparse
import json
import os
import stat
import sys
import time
import urllib.error
import urllib.request

API = "https://api.bunpro.jp/api/frontend"
TOKEN_FILE = os.path.expanduser("~/.config/wkjp-bunpro/token")
STAGES = ("beginner", "adept", "seasoned", "expert", "master")


class BunproError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """urllib would send the token along to wherever a redirect points."""

    def redirect_request(self, *args, **kwargs):
        return None


def read_token(path):
    try:
        mode = os.stat(path).st_mode
        with open(path, encoding="utf-8") as f:
            token = f.read().strip()
    except FileNotFoundError:
        raise BunproError(f"no token file at {path}; see wkjp/README.md") from None
    if stat.S_IMODE(mode) & 0o077:
        raise BunproError(f"{path} is readable by others; run: chmod 600 {path}")
    if not token or any(c.isspace() or c == '"' or not c.isprintable() for c in token):
        raise BunproError(f"{path} should hold the token and nothing else")
    return token


def fetch(route, token, api=API):
    req = urllib.request.Request(
        f"{api}{route}?dangerously_authenticate_using_api_token=true",
        headers={
            "Authorization": f'Token token="{token}"',
            "Accept": "application/json",
            "User-Agent": "wkjp-bunpro-sync/1",
        },
    )
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        e.close()
        why = {
            401: "token refused; copy it again from Bunpro's Settings > API",
            403: "token refused for this route",
            404: "route gone; Bunpro has changed its API",
            429: "throttled; the next run tries again",
        }.get(e.code, "unexpected answer")
        raise BunproError(f"{route}: HTTP {e.code}, {why}") from None
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        raise BunproError(f"{route}: {type(e).__name__}") from None


def count(o, key):
    n = o.get(key) if isinstance(o, dict) else None
    if isinstance(n, bool) or not isinstance(n, int) or n < 0:
        raise BunproError(f"no usable {key!r} in the answer; Bunpro's format changed?")
    return n


def grammar_levels(doc):
    """{"N5": {"started", "total"}, ...} from jlpt_progress_mixed."""
    grammar = doc.get("grammar") if isinstance(doc, dict) else None
    if not isinstance(grammar, dict):
        raise BunproError("no 'grammar' in the answer; Bunpro's format changed?")
    out = {}
    for n in "54321":
        lv = grammar.get(n)
        out["N" + n] = {
            "started": sum(count(lv, s) for s in STAGES),
            "total": count(lv, "total_count"),
        }
    return out


def due_counts(doc):
    return {
        "grammar": count(doc, "total_due_grammar"),
        "vocab": count(doc, "total_due_vocab"),
    }


def build(token, get=fetch, pause=1.0):
    grammar = grammar_levels(get("/user_stats/jlpt_progress_mixed", token))
    time.sleep(pause)
    try:
        due = due_counts(get("/user/due", token))
    except BunproError as e:
        print(f"due counts skipped: {e}", file=sys.stderr)
        due = None
    return {
        "v": 1,
        "at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "grammar": grammar,
        "due": due,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--token-file", default=TOKEN_FILE)
    ap.add_argument("--url", default="https://wkjp.labxp.io/bunpro/status.json")
    ap.add_argument(
        "--dry-run", action="store_true", help="print the result, send nothing to wkjp"
    )
    a = ap.parse_args()
    try:
        doc = build(read_token(a.token_file))
    except BunproError as e:
        sys.exit(f"bunpro: {e}")
    print(
        "started: "
        + ", ".join(
            f"{k} {v['started']}/{v['total']}" for k, v in doc["grammar"].items()
        )
    )
    if doc["due"]:
        print(f"due: {doc['due']['grammar']} grammar, {doc['due']['vocab']} vocab")
    if a.dry_run:
        return
    req = urllib.request.Request(
        a.url,
        data=json.dumps(doc).encode(),
        method="PUT",
        headers={
            "Content-Type": "application/json",
            "User-Agent": "wkjp-bunpro-sync/1",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        print(f"sent: HTTP {r.status}")


if __name__ == "__main__":
    main()
