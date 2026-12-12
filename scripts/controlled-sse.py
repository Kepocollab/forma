#!/usr/bin/env python3
"""Controlled SSE relay for verification only (never shipped, never used at runtime).

Forwards every /api/* request to the real Rust engine. For POST /api/stream it
reads the engine's complete SSE answer, then replays the very same frames to the
browser at a fixed, slow cadence so a multi-second generation can be observed
(tab indicator 1/3, switching workspaces mid-stream). Results produced through
this relay must be reported as "SSE contrôlé (simulé)", not as a real network.

Usage: python3 scripts/controlled-sse.py --port 4392 --upstream http://127.0.0.1:4391 --line-ms 250 --story-line-ms 2500
"""
from __future__ import annotations

import argparse
import http.server
import time
import urllib.error
import urllib.request


def build_handler(upstream: str, line_ms: int, story_line_ms: int):
    class Relay(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: object) -> None:  # quiet console
            return

        def _forward(self, method: str) -> None:
            length = int(self.headers.get("Content-Length") or 0)
            if self.path.startswith("/api/live"):
                # Verification never spends a real Live key: Live reports itself unavailable.
                self.rfile.read(length)
                unavailable = b'{"ok":true,"available":false,"provider":"none","model":"","models":[],"source":"none"}'
                status = 200 if self.path.startswith("/api/live/status") else 503
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(unavailable)))
                self.end_headers()
                self.wfile.write(unavailable)
                return
            body = self.rfile.read(length) if length else None
            request = urllib.request.Request(upstream + self.path, data=body, method=method)
            for key in ("Content-Type", "Accept"):
                if self.headers.get(key):
                    request.add_header(key, self.headers[key])
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    payload = response.read()
                    status = response.status
                    ctype = response.headers.get("Content-Type", "application/json")
            except urllib.error.HTTPError as error:
                payload, status, ctype = error.read(), error.code, error.headers.get("Content-Type", "text/plain")
            except OSError:
                payload, status, ctype = b'{"error":"upstream unavailable"}', 502, "application/json"
            if self.path.startswith("/api/stream") and status == 200:
                self._replay(payload)
                return
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def _replay(self, payload: bytes) -> None:
            text = payload.decode("utf-8")
            pace = story_line_ms if "StoryBoard(" in text else line_ms
            frames = [frame for frame in text.split("\n\n") if frame.strip()]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self.end_headers()
            try:
                for frame in frames:
                    if frame.startswith("event: line"):
                        time.sleep(pace / 1000)
                    self.wfile.write((frame + "\n\n").encode("utf-8"))
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                return  # the browser aborted (Stop, replacement or deletion)
            self.close_connection = True

        def do_GET(self) -> None:
            self._forward("GET")

        def do_POST(self) -> None:
            self._forward("POST")

        def do_DELETE(self) -> None:
            self._forward("DELETE")

    return Relay


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4392)
    parser.add_argument("--upstream", default="http://127.0.0.1:4391")
    parser.add_argument("--line-ms", type=int, default=900)
    parser.add_argument("--story-line-ms", type=int, default=0, help="slower pace for storyboards (0 = same as --line-ms)")
    args = parser.parse_args()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), build_handler(args.upstream.rstrip("/"), args.line_ms, args.story_line_ms or args.line_ms))
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
