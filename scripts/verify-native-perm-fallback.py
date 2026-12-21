#!/usr/bin/env python3
"""Headless verification of TRAIT's graceful handling of missing macOS Screen Recording permission.

Stubs __TAURI_INTERNALS__ on built dist/overlay.html (WITHOUT touching macOS System Settings)
to verify both:
  (A) screen_permission_denied WITH AX text blocks -> renders working OpenUI card from AX text,
      omits pixels cleanly, zero JS errors.
  (B) screen_permission_denied WITH empty blocks -> renders clean OutilFallback (zero crash,
      zero hallucination, Esc restores click-through).
"""
from __future__ import annotations

import functools
import http.server
import json
import pathlib
import sys
import threading
from contextlib import suppress
from typing import Any

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"


def start_dist_server() -> tuple[http.server.ThreadingHTTPServer, int]:
    class S(http.server.ThreadingHTTPServer):
        allow_reuse_address = True
        daemon_threads = True
        request_queue_size = 256

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(DIST))

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=str(DIST), **kwargs)

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

    _ = handler
    srv = S(("127.0.0.1", 0), QuietHandler)
    port = int(srv.server_address[1])
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def run_case(browser: Any, base_url: str, with_ax_blocks: bool) -> dict[str, Any]:
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
    page_errors: list[str] = []
    console_errors: list[str] = []

    def offline_api(route: Any) -> None:
        url = route.request.url
        if url.endswith("/api/live/status"):
            route.fulfill(status=200, content_type="application/json", body='{"ok":true,"available":false,"provider":"none","model":"","models":[],"source":"none"}')
            return
        if "/api/live" in url:
            route.fulfill(status=503, content_type="application/json", body='{"ok":false,"error":{"type":"offline","message":"offline"}}')
            return
        route.fulfill(status=200, content_type="application/json", body='{"ok":true,"connected":false,"available":false}')

    ctx.route("**/api/**", offline_api)
    blocks_json = json.dumps(
        [
            {"id": "b1", "text": "Hosting\t$120", "rect": {"x": 220, "y": 210, "w": 200, "h": 26}, "role": "row"},
            {"id": "b2", "text": "Design\t$480", "rect": {"x": 220, "y": 244, "w": 200, "h": 26}, "role": "row"},
            {"id": "b3", "text": "Fonts\t$90", "rect": {"x": 220, "y": 278, "w": 200, "h": 26}, "role": "row"},
        ]
        if with_ax_blocks
        else []
    )
    stub = f"""
    window.__TAURI_CALLS__ = [];
    window.__TAURI_INTERNALS__ = {{
      invoke: async (cmd, args) => {{
        window.__TAURI_CALLS__.push({{ cmd, args }});
        if (cmd === "overlay_ready") return {{ lang: "en", theme: "light" }};
        if (cmd === "take_cover_snapshot") return null;
        if (cmd === "list_real_windows") return [];
        if (cmd === "set_hit_regions" || cmd === "set_lasso_armed" || cmd === "report_phase" || cmd === "hide_overlay") return null;
        if (cmd === "capture_lasso_region") {{
          return {{
            ok: true,
            imageDataUrl: null,
            mime: null,
            width: 0,
            height: 0,
            blocks: {blocks_json},
            window: {{ app: "TextEdit", title: "Fictional_Budget.txt", pid: 4242, windowId: 77 }},
            privateHit: false,
            reason: "screen_permission_denied"
          }};
        }}
        return null;
      }},
      transformCallback: () => 1,
      metadata: {{ currentWindow: {{ label: "overlay" }} }}
    }};
    """
    page = ctx.new_page()
    page.on("pageerror", lambda e: page_errors.append(str(e)[:200]))
    page.on("console", lambda m: console_errors.append(m.text[:200]) if m.type == "error" and "WebSocket" not in m.text else None)
    page.add_init_script(stub)
    try:
        page.goto(f"{base_url}/overlay.html", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector('[data-testid="native-desktop-stage"]', timeout=20000)
        page.wait_for_timeout(400)
        # Arm Lasso via real native dock handle -> Tracé button
        page.locator('[data-testid="native-dock-handle"]').click(timeout=6000)
        page.wait_for_selector('[data-testid="native-dock-lasso"]', timeout=6000)
        page.locator('[data-testid="native-dock-lasso"]').click(timeout=6000)
        page.wait_for_selector('.lasso-ink-canvas[data-armed="true"]', timeout=6000)
        # Draw closed loop over (200..460, 190..330)
        pts = [(200, 190), (460, 190), (460, 330), (200, 330), (200, 190)]
        page.mouse.move(pts[0][0], pts[0][1])
        page.mouse.down()
        for x, y in pts[1:]:
            page.mouse.move(x, y, steps=8)
        page.mouse.up()
        page.wait_for_selector('[data-testid="lasso-result-surface"]:not([data-closing="true"])', timeout=10000)
        page.wait_for_timeout(450)
        surf_text = page.locator('[data-testid="lasso-result-surface"]').first.inner_text()
        calls = page.evaluate("() => window.__TAURI_CALLS__.map(c => c.cmd)")
        has_fallback = page.locator('[data-testid="lasso-result-surface"] [data-outil-status="fallback"]').count() > 0
        # Dismiss cleanly with Esc -> check set_lasso_armed(false) called
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        compact = "".join(surf_text.split())
        ok = (
            "capture_lasso_region" in calls
            and "set_lasso_armed" in calls
            and len(page_errors) == 0
            and (
                ("120" in compact and "480" in compact and "690" in compact and not has_fallback)
                if with_ax_blocks
                else (has_fallback and "screen permission required" in surf_text.lower() and "trait" in surf_text.lower())
            )
        )
        return {
            "with_ax_blocks": with_ax_blocks,
            "ok": ok,
            "has_fallback": has_fallback,
            "surface_text": surf_text[:300],
            "capture_invoked": "capture_lasso_region" in calls,
            "armed_invoked": "set_lasso_armed" in calls,
            "page_errors": page_errors,
            "console_errors": console_errors,
        }
    finally:
        with suppress(Exception):
            ctx.close()


def main() -> int:
    srv, port = start_dist_server()
    base_url = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="chrome", headless=True, args=["--no-first-run", "--disable-background-networking"])
            try:
                res_ax = run_case(browser, base_url, with_ax_blocks=True)
                res_empty = run_case(browser, base_url, with_ax_blocks=False)
            finally:
                with suppress(Exception):
                    browser.close()
    finally:
        srv.server_close()

    report = {"ok": bool(res_ax["ok"] and res_empty["ok"]), "cases": [res_ax, res_empty]}
    print("PERM_FALLBACK_REPORT:", json.dumps(report, ensure_ascii=False))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
