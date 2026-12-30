#!/usr/bin/env python3
"""Tests for bunpro-sync.py against a fake Bunpro on localhost.

    python3 wkjp/tools/bunpro-sync-test.py
"""
import importlib.util
import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "bunpro_sync", os.path.join(HERE, "bunpro-sync.py")
)
bs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bs)


def level(*stages, total):
    return dict(zip(bs.STAGES, stages), total_count=total)


def jlpt():
    empty = level(0, 0, 0, 0, 0, total=200)
    return {
        "grammar": {
            "5": level(5, 35, 36, 1, 2, total=130),
            **{n: dict(empty) for n in "4321"},
        },
        "vocab": {},
    }


class Fake(BaseHTTPRequestHandler):
    replies, seen = {}, []

    def do_GET(self):
        path, _, query = self.path.partition("?")
        Fake.seen.append((path, query, self.headers.get("Authorization")))
        status, body = Fake.replies.get(path, (404, {}))
        self.send_response(status)
        if status == 302:
            self.send_header("Location", "/elsewhere")
        self.end_headers()
        self.wfile.write(body if isinstance(body, bytes) else json.dumps(body).encode())

    def log_message(self, *args):
        pass


class Sync(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.api = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        Fake.seen = []
        Fake.replies = {
            "/user_stats/jlpt_progress_mixed": (200, jlpt()),
            "/user/due": (200, {"total_due_grammar": 1, "total_due_vocab": 14}),
        }

    def build(self):
        return bs.build("t0k", lambda r, t: bs.fetch(r, t, self.api), pause=0)

    def test_counts(self):
        doc = self.build()
        self.assertEqual(doc["grammar"]["N5"], {"started": 79, "total": 130})
        self.assertEqual(doc["grammar"]["N1"], {"started": 0, "total": 200})
        self.assertEqual(doc["due"], {"grammar": 1, "vocab": 14})
        self.assertNotIn("t0k", json.dumps(doc))

    def test_request(self):
        self.build()
        self.assertEqual(len(Fake.seen), 2)
        for _, query, auth in Fake.seen:
            self.assertEqual(query, "dangerously_authenticate_using_api_token=true")
            self.assertEqual(auth, 'Token token="t0k"')

    def test_due_is_optional(self):
        Fake.replies["/user/due"] = (404, {})
        self.assertIsNone(self.build()["due"])

    def test_http_errors_are_not_retried(self):
        for status in (401, 403, 404, 429, 500):
            Fake.seen = []
            Fake.replies["/user_stats/jlpt_progress_mixed"] = (status, {})
            with self.assertRaisesRegex(bs.BunproError, str(status)) as e:
                self.build()
            self.assertNotIn("t0k", str(e.exception))
            self.assertEqual(len(Fake.seen), 1)

    def test_redirect_is_not_followed(self):
        Fake.replies["/user_stats/jlpt_progress_mixed"] = (302, {})
        with self.assertRaisesRegex(bs.BunproError, "302"):
            self.build()
        self.assertEqual(len(Fake.seen), 1)

    def test_unknown_shapes_stop_the_run(self):
        missing, text, negative = jlpt(), jlpt(), jlpt()
        del missing["grammar"]["4"]
        text["grammar"]["5"]["adept"] = "35"
        negative["grammar"]["5"]["adept"] = -1
        for body in ({}, [], {"grammar": []}, missing, text, negative, b"<html>"):
            Fake.replies["/user_stats/jlpt_progress_mixed"] = (200, body)
            with self.assertRaises(bs.BunproError):
                self.build()

    def test_token_file(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "token")
            with self.assertRaisesRegex(bs.BunproError, "no token file"):
                bs.read_token(p)
            for text, ok in (("abc123\n", True), ("", False), ("a b", False)):
                with open(p, "w") as f:
                    f.write(text)
                os.chmod(p, 0o600)
                if ok:
                    self.assertEqual(bs.read_token(p), "abc123")
                else:
                    self.assertRaises(bs.BunproError, bs.read_token, p)
            os.chmod(p, 0o644)
            with self.assertRaisesRegex(bs.BunproError, "chmod 600"):
                bs.read_token(p)


if __name__ == "__main__":
    unittest.main()
