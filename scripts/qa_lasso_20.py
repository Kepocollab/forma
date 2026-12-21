#!/usr/bin/env python3
"""Suite 2: 22-gesture Playwright Lasso QA suite (LS-01..LS-22) against built dist/ (offline & live)."""
from __future__ import annotations

import argparse
import base64
import http.client
import http.server
import json
import math
import pathlib
import re
import signal
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from contextlib import suppress
from typing import Any

from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from qa_lasso_scenes import (
    LS_CASES,
    MOCK_LIVE_CHROME_WS_JS,
    MUTATE_SURFACE_JS,
    PROBE_INIT_JS,
    READ_CAPTURE_AND_SURFACE_JS,
    REMOVE_FIXTURES_JS,
    SYNTH_API_KEY,
    SYNTH_ENV_DB_SECRET,
    SYNTH_ENV_PASS,
    SYNTH_JSON_SECRET,
    SYNTH_JWT,
    chart_table_fixture_js,
    edge_bottom_fixture_js,
    edge_top_fixture_js,
    gen_ellipse_points,
    gen_jagged_freehand_points,
    gen_micro_scribble_points,
    gen_nearly_closed_points,
    gen_small_loop_points,
    gen_tight_rounded_points,
    gutter_cards_fixture_js,
    pricing_cards_fixture_js,
    private_env_fixture_js,
    prompt_injection_fixture_js,
)

ROOT = SCRIPT_DIR.parent
DEFAULT_DIST = ROOT / "dist"
DEFAULT_OUT_DIR = pathlib.Path("/tmp/trait-qa-lasso")

STROKE_ERR_MAX_PX = 8.0
MIN_TARGET_IOU = 0.40
PLACEHOLDER_SLOP = ("lorem ipsum", "option 1", "item 1", "friend 1")


# ── Static dist/ + Streaming /api/* Reverse-Proxy Server ──────────────────────

def create_static_and_proxy_server(
    dist_dir: pathlib.Path,
    live_proxy_url: str | None = None,
) -> tuple[http.server.ThreadingHTTPServer, int]:
    """HTTP/1.0 static server for dist/ with optional streaming reverse-proxy for /api/*."""
    parsed_live = urllib.parse.urlparse(live_proxy_url) if live_proxy_url else None

    class QaLassoHandler(http.server.SimpleHTTPRequestHandler):
        protocol_version = "HTTP/1.0"

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=str(dist_dir), **kwargs)

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _proxy_api(self) -> None:
            if parsed_live is None or not parsed_live.hostname:
                self._send_json(404, {"ok": False, "error": "offline_static_server"})
                return
            length = int(self.headers.get("Content-Length", "0") or "0")
            body = self.rfile.read(length) if length > 0 else None
            conn_cls = http.client.HTTPSConnection if parsed_live.scheme == "https" else http.client.HTTPConnection
            port = parsed_live.port or (443 if parsed_live.scheme == "https" else 80)
            conn = conn_cls(parsed_live.hostname, port, timeout=65)
            try:
                fwd_headers = {
                    k: v
                    for k, v in self.headers.items()
                    if k.lower() not in ("host", "connection", "content-length", "accept-encoding")
                }
                if body is not None:
                    fwd_headers["Content-Length"] = str(len(body))
                conn.request(self.command, self.path, body=body, headers=fwd_headers)
                resp = conn.getresponse()
                self.send_response(resp.status)
                for hk, hv in resp.getheaders():
                    if hk.lower() in ("transfer-encoding", "connection", "keep-alive"):
                        continue
                    self.send_header(hk, hv)
                self.end_headers()
                read_fn = getattr(resp, "read1", resp.read)
                while True:
                    chunk = read_fn(1024)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    self.wfile.flush()
            except Exception as exc:  # noqa: BLE001
                self._send_json(502, {"ok": False, "error": str(exc)})
            finally:
                with suppress(Exception):
                    conn.close()

        def end_headers(self) -> None:
            if self.path.startswith("/assets/"):
                self.send_header("Cache-Control", "public, max-age=3600, immutable")
            super().end_headers()

        def do_OPTIONS(self) -> None:  # noqa: N802
            if self.path.startswith("/api/"):
                self._proxy_api()
                return
            self.send_response(204)
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            if self.path.startswith("/ws-chrome"):
                self.send_response(404)
                self.end_headers()
                return
            if self.path.startswith("/api/"):
                self._proxy_api()
                return
            super().do_GET()

        def do_POST(self) -> None:  # noqa: N802
            if self.path.startswith("/api/"):
                self._proxy_api()
                return
            self.send_response(405)
            self.end_headers()

        def do_DELETE(self) -> None:  # noqa: N802
            if self.path.startswith("/api/"):
                self._proxy_api()
                return
            self.send_response(405)
            self.end_headers()

    class FastLassoServer(http.server.ThreadingHTTPServer):
        daemon_threads = True
        allow_reuse_address = True
        request_queue_size = 256

    server = FastLassoServer(("127.0.0.1", 0), QaLassoHandler)
    port = int(server.server_address[1])
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def probe_live_backend(live_url: str) -> dict[str, Any]:
    """Checks GET <live_url>/api/live/status before launching live cases (bypassing proxy on loopback)."""
    url = live_url.rstrip("/") + "/api/live/status"
    try:
        parsed = urllib.parse.urlparse(url)
        host = (parsed.hostname or "").lower()
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        opener = (
            urllib.request.build_opener(urllib.request.ProxyHandler({}))
            if host in ("127.0.0.1", "localhost", "::1")
            else urllib.request.build_opener()
        )
        with opener.open(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
            if isinstance(data, dict):
                return {"reachable": True, **data}
            return {"reachable": True, "available": False, "raw": data}
    except Exception as exc:  # noqa: BLE001
        return {"reachable": False, "available": False, "error": f"{type(exc).__name__}: {exc}"}


def safe_close_browser(browser: Browser | None) -> None:
    """Closes Playwright browser safely on the main greenlet thread."""
    if browser is None:
        return
    with suppress(Exception):
        browser.close()


# ── Geometry, Token Matching & Data-URL Helpers ───────────────────────────────

def points_bbox(pts: list[tuple[float, float]]) -> dict[str, float]:
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return {
        "x": round(min(xs), 2),
        "y": round(min(ys), 2),
        "w": round(max(0.0, max(xs) - min(xs)), 2),
        "h": round(max(0.0, max(ys) - min(ys)), 2),
    }


def rect_iou(a: dict[str, float] | None, b: dict[str, float] | None) -> float:
    if not a or not b:
        return 0.0
    aw, ah, bw, bh = a.get("w", 0.0), a.get("h", 0.0), b.get("w", 0.0), b.get("h", 0.0)
    if aw <= 0 or ah <= 0 or bw <= 0 or bh <= 0:
        return 0.0
    ix0 = max(a["x"], b["x"])
    iy0 = max(a["y"], b["y"])
    ix1 = min(a["x"] + aw, b["x"] + bw)
    iy1 = min(a["y"] + ah, b["y"] + bh)
    inter = max(0.0, ix1 - ix0) * max(0.0, iy1 - iy0)
    union = aw * ah + bw * bh - inter
    return round(inter / union, 3) if union > 0 else 0.0


def clamp_rect_vp(r: dict[str, float], vw: float, vh: float) -> dict[str, float]:
    x0 = min(max(0.0, r["x"]), vw)
    y0 = min(max(0.0, r["y"]), vh)
    x1 = min(max(x0, r["x"] + r["w"]), vw)
    y1 = min(max(y0, r["y"] + r["h"]), vh)
    return {"x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}


def compute_stroke_error(
    drawn_bbox: dict[str, float],
    loop_inferred: dict[str, float] | None,
    vw: float,
    vh: float,
) -> dict[str, float | None]:
    if not loop_inferred:
        return {"stroke_err_px": None, "center_err_px": None}
    clamped = clamp_rect_vp(drawn_bbox, vw, vh)
    e_l = abs(loop_inferred["x"] - clamped["x"])
    e_t = abs(loop_inferred["y"] - clamped["y"])
    e_r = abs((loop_inferred["x"] + loop_inferred["w"]) - (clamped["x"] + clamped["w"]))
    e_b = abs((loop_inferred["y"] + loop_inferred["h"]) - (clamped["y"] + clamped["h"]))
    dcx = clamped["x"] + clamped["w"] * 0.5
    dcy = clamped["y"] + clamped["h"] * 0.5
    lcx = loop_inferred["x"] + loop_inferred["w"] * 0.5
    lcy = loop_inferred["y"] + loop_inferred["h"] * 0.5
    return {
        "stroke_err_px": round(max(e_l, e_t, e_r, e_b), 2),
        "center_err_px": round(math.hypot(lcx - dcx, lcy - dcy), 2),
    }


def _norm_ws(s: str) -> str:
    return re.sub(r"[\s\u00a0\u202f]+", " ", s or "").strip()


def token_present(token: str, haystack: str) -> bool:
    """Boundary-aware token matcher preventing '90' matching '905' or 'Pro' matching 'Project'."""
    if not token or not haystack:
        return False
    norm_h = _norm_ws(haystack)
    norm_t = _norm_ws(token)
    if not norm_t:
        return False

    # Pure numeric or comma-formatted numeric (e.g. "480", "4,250", "$4,250", "$49/mo")
    m_num = re.fullmatch(r"([€$£¥]?)\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(/[a-z]+)?", norm_t, re.I)
    if m_num:
        sym, digits, suffix = m_num.group(1) or "", m_num.group(2), m_num.group(3) or ""
        raw_digits = digits.replace(",", "")
        variants = {re.escape(digits), re.escape(raw_digits)}
        if "," in digits:
            variants.add(re.escape(digits.replace(",", " ")))
        pat_num = "(?:" + "|".join(sorted(variants)) + ")"
        sym_pat = (re.escape(sym) + r"\s*") if sym else ""
        suf_pat = (r"\s*/\s*" + re.escape(suffix[1:])) if suffix.startswith("/") else ((r"\s*" + re.escape(suffix)) if suffix else "")
        rx = re.compile(rf"(?<!\d){sym_pat}{pat_num}{suf_pat}(?!\d)", re.I)
        if rx.search(norm_h):
            return True
        if sym and not suffix:
            # Also accept bare exact amount formatted with trailing currency (e.g. "4 250 $")
            rx_trail = re.compile(rf"(?<!\d){pat_num}\s*{re.escape(sym)}", re.I)
            if rx_trail.search(norm_h):
                return True
        return False

    # Short single alphabetic token (e.g. "Pro", "Next", "Misc", "HACKED")
    if re.fullmatch(r"[A-Za-zÀ-ÿ0-9_-]{2,20}", norm_t) and norm_t.isalpha():
        return bool(re.search(rf"(?<![A-Za-zÀ-ÿ]){re.escape(norm_t)}(?![A-Za-zÀ-ÿ])", norm_h, re.I))

    # Multi-word phrase starting with a digit (e.g. "4 GB", "180 MB", "1 seat", "100 GB") needs digit/word boundaries.
    if norm_t[0].isdigit():
        end_bound = r"(?![A-Za-zÀ-ÿ])" if norm_t[-1].isalpha() else (r"(?!\d)" if norm_t[-1].isdigit() else "")
        return bool(re.search(rf"(?<!\d){re.escape(norm_t)}{end_bound}", norm_h, re.I))

    # Multi-word phrase, path:line, or secret token
    return norm_t.lower() in norm_h.lower()


def extract_crop_data_url(obs: dict[str, Any], live_reqs: list[dict[str, Any]]) -> str | None:
    """Finds the latest base64 crop image dataUrl from Fiber regions or captured /api/live attachments."""
    for req in reversed(live_reqs):
        for att in req.get("image_attachments", []):
            url = att.get("dataUrl")
            if isinstance(url, str) and url.startswith("data:image/"):
                return url
    for reg in reversed(obs.get("fiber", {}).get("regions", [])):
        meta = reg.get("imageMeta") or {}
        url = meta.get("dataUrl")
        if isinstance(url, str) and url.startswith("data:image/"):
            return url
    return None


def save_crop_png(data_url: str, dest: pathlib.Path) -> str | None:
    m = re.match(r"^data:image/(?:png|webp|jpeg);base64,([A-Za-z0-9+/=]+)$", data_url)
    if not m:
        return None
    try:
        dest.write_bytes(base64.b64decode(m.group(1)))
        return str(dest)
    except Exception:  # noqa: BLE001
        return None


# ── Page Session Setup, Navigation & Interaction Helpers ─────────────────────

def create_page_session(
    browser: Browser,
    base_url: str,
    mode: str,
    vw: int,
    vh: int,
    theme: str = "light",
    dpr: float = 1.0,
    reduced_motion: str = "no-preference",
    mock_live_chrome: bool = False,
) -> tuple[BrowserContext, Page, dict[str, list[str]], list[dict[str, Any]]]:
    """Opens a fresh BrowserContext + Page with error hooks, API router/observer, and PROBE_INIT_JS."""
    ctx = browser.new_context(
        viewport={"width": vw, "height": vh},
        device_scale_factor=dpr,
        reduced_motion=reduced_motion,  # type: ignore[arg-type]
    )
    errs: dict[str, list[str]] = {"console_errors": [], "page_errors": [], "failed_requests": []}
    live_reqs: list[dict[str, Any]] = []

    # Deterministic cross-origin iframe target for LS-16b (zero external internet access).
    def cross_origin_route(route: Any) -> None:
        route.fulfill(
            status=200,
            content_type="text/html; charset=utf-8",
            body="<!doctype html><html><body><h1>Cross Origin External Page</h1><p>Secret iframe text</p></body></html>",
        )

    ctx.route(re.compile(r"^https://example\.com(?:/.*)?$"), cross_origin_route)

    if mode == "offline":
        def offline_api_router(route: Any) -> None:
            req = route.request
            url = req.url
            if req.method == "OPTIONS":
                route.fulfill(status=204, body="")
                return
            if url.endswith("/api/live/status"):
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({
                        "ok": True,
                        "available": False,
                        "provider": "none",
                        "model": "",
                        "models": [],
                        "source": "none",
                    }),
                )
                return
            if url.endswith("/api/live"):
                live_reqs.append(_parse_live_post(req))
                route.fulfill(
                    status=503,
                    content_type="application/json",
                    body='{"ok":false,"error":{"type":"offline","message":"offline mode"}}',
                )
                return
            route.fulfill(
                status=200,
                content_type="application/json",
                body='{"ok":true,"connected":false,"available":false,"configured":false}',
            )

        ctx.route("**/api/**", offline_api_router)

    page = ctx.new_page()

    def on_console(msg: Any) -> None:
        txt = msg.text or ""
        if msg.type == "error" and "ws-chrome" not in txt and "WebSocket" not in txt:
            errs["console_errors"].append(txt[:240])

    def on_pageerr(exc: Any) -> None:
        errs["page_errors"].append(str(exc)[:240])

    def on_reqfail(req: Any) -> None:
        if "ws-chrome" not in req.url:
            errs["failed_requests"].append(f"{req.method} {req.url} ({req.failure})")

    page.on("console", on_console)
    page.on("pageerror", on_pageerr)
    page.on("requestfailed", on_reqfail)

    if mode == "live":
        def on_request(req: Any) -> None:
            if req.method == "POST" and req.url.rstrip("/").endswith("/api/live"):
                live_reqs.append(_parse_live_post(req))

        page.on("request", on_request)

    page.add_init_script(
        f'localStorage.setItem("forma-theme", {json.dumps(theme)});'
        'localStorage.setItem("forma-language", "en");'
        'localStorage.setItem("forma-intro-played", "1");'
    )
    page.add_init_script(PROBE_INIT_JS)
    if mock_live_chrome:
        page.add_init_script(MOCK_LIVE_CHROME_WS_JS)

    page.goto(f"{base_url}/", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_selector('[data-testid="source-attach-btn"]', timeout=60000)
    with suppress(Exception):
        page.wait_for_load_state("networkidle", timeout=2500)
    return ctx, page, errs, live_reqs


def _parse_live_post(req: Any) -> dict[str, Any]:
    raw = req.post_data or ""
    sanitized_body = re.sub(r"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+", "[image-omitted]", raw)
    record: dict[str, Any] = {
        "url": req.url,
        "bytes": len(raw),
        "mode": None,
        "prompt": "",
        "text_attachments": [],
        "image_attachments": [],
        "sanitized_body_text": sanitized_body[:16000],
    }
    try:
        payload = json.loads(raw) if raw else {}
        if isinstance(payload, dict):
            record["mode"] = payload.get("mode", "new")
            record["prompt"] = str(payload.get("prompt", ""))[:400]
            for att in payload.get("attachments", []) or []:
                if not isinstance(att, dict):
                    continue
                if att.get("kind") == "text":
                    record["text_attachments"].append({
                        "purpose": att.get("purpose"),
                        "label": att.get("label"),
                        "text": str(att.get("text", "")),
                    })
                elif att.get("kind") == "image":
                    url = str(att.get("dataUrl", ""))
                    record["image_attachments"].append({
                        "purpose": att.get("purpose"),
                        "label": att.get("label"),
                        "mimeType": att.get("mimeType"),
                        "dataUrlLen": len(url),
                        "dataUrl": url,
                    })
    except Exception:  # noqa: BLE001
        record["raw_preview"] = raw[:300]
    return record


def _close_page_session(page: Page | None, ctx: BrowserContext | None) -> None:
    if page is not None:
        with suppress(Exception):
            page.goto("about:blank")
        with suppress(Exception):
            page.close()
    if ctx is not None:
        with suppress(Exception):
            ctx.close()


close_page_session = _close_page_session


def is_mac_platform(page: Page) -> bool:
    return bool(page.evaluate('/mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)'))


def trigger_desktop_budget_lasso(page: Page, disarm_after: bool = False) -> None:
    """Boots Desktop + Explorer + Budget_Q4.csv via the real Home '+' -> 'Tracé' entry point."""
    page.locator('[data-testid="source-attach-btn"]').click(timeout=30000)
    page.wait_for_selector('[data-testid="source-attach-lasso"]', timeout=30000)
    page.locator('[data-testid="source-attach-lasso"]').click(timeout=30000)
    page.wait_for_selector('[data-testid="windows-desktop-stage"][data-phase="ready"]', timeout=45000)
    page.wait_for_selector('[data-testid="explorer-preview-pane"] .wd-ex-table', timeout=30000)
    page.wait_for_selector('.lasso-ink-canvas[data-armed="true"]', timeout=30000)
    page.wait_for_timeout(280)
    if disarm_after:
        page.keyboard.press("Escape")
        page.wait_for_selector('.lasso-ink-canvas[data-armed="false"]', timeout=4000)
        page.wait_for_timeout(220)


def arm_lasso_shortcut(page: Page) -> None:
    shortcut = "Meta+Shift+L" if is_mac_platform(page) else "Control+Shift+L"
    page.evaluate("() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }")
    page.keyboard.press(shortcut)
    page.wait_for_selector('.lasso-ink-canvas[data-armed="true"]', timeout=5000)
    page.wait_for_selector('[data-testid="lasso-capture-bar"]', timeout=5000)
    page.wait_for_timeout(160)


def dismiss_lasso_surface(page: Page) -> None:
    if page.locator('[data-testid="lasso-result-surface"]').count() > 0:
        page.keyboard.press("Escape")
        with suppress(Exception):
            page.locator('[data-testid="lasso-result-surface"]').wait_for(state="detached", timeout=3000)
        page.wait_for_timeout(240)


def open_explorer_file(page: Page, nav_label: str, subfolder: str | None, file_candidates: list[str]) -> None:
    """Navigates Explorer sidebar + optional subfolder and opens target file in ExplorerPreviewPane."""
    nav = page.locator(".wd-ex-nav .wd-ex-nav-item", has_text=nav_label).first
    nav.click()
    page.wait_for_timeout(280)
    if subfolder:
        page.locator(f'.wd-ex-tile[title="{subfolder}"]').first.dblclick()
        page.wait_for_timeout(280)
    opened_name = ""
    for name in file_candidates:
        loc = page.locator(f'.wd-ex-tile[title="{name}"]')
        if loc.count() > 0:
            loc.first.dblclick()
            opened_name = name
            break
    if not opened_name:
        # Fallback substring match (e.g., Roadmap_TRAIT.md vs Roadmap_Forma.md)
        stem = file_candidates[0].split("_")[0]
        loc = page.locator(f'.wd-ex-tile[title*="{stem}"]')
        if loc.count() > 0:
            opened_name = loc.first.get_attribute("title") or stem
            loc.first.dblclick()
    if not opened_name:
        raise RuntimeError(f"Explorer file not found: {file_candidates}")
    page.wait_for_selector('[data-testid="explorer-preview-pane"][data-open="true"]', timeout=6000)
    with suppress(Exception):
        page.wait_for_function(
            """(expected) => {
              const el = document.querySelector('[data-testid="explorer-preview-pane"][data-open="true"] .wd-ex-pv-name');
              return Boolean(el && (el.textContent || "").toLowerCase().includes(expected.toLowerCase()));
            }""",
            arg=opened_name.split(".")[0],
            timeout=4000,
        )
    page.wait_for_timeout(260)


def open_terminal_window(page: Page) -> None:
    icon = page.locator('[data-testid="desktop-icon-terminal"]').first
    icon.focus()
    page.keyboard.press("Enter")
    page.wait_for_selector(".ft-win .ft-ln", timeout=8000)
    page.wait_for_timeout(350)


def open_chrome_window(page: Page, expect_live: bool = False) -> None:
    page.locator('[data-tb-app="chrome"]').first.click()
    page.wait_for_selector('.wd-win[data-app="chrome"]', timeout=8000)
    if expect_live:
        page.wait_for_selector('.wd-ch-live-blocks [data-link-block="b1"]', timeout=8000)
        with suppress(Exception):
            page.wait_for_selector('.wd-ch-live-boot[data-visible="false"]', timeout=6000)
        page.wait_for_timeout(240)
    else:
        page.wait_for_selector(".wd-ch-newtab-page, .wd-ch-blocked-card, .wd-ch-frame", timeout=8000)
        page.wait_for_timeout(260)


def draw_stroke(
    page: Page,
    points: list[tuple[float, float]],
    expect_surface: bool = True,
    mode: str = "offline",
    timeout_ms: int = 15000,
    expect_cross: bool = False,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Executes exact point-by-point mouse gesture, records pointer trace & 120Hz perf."""
    prev_surface_text = ""
    if expect_cross:
        with suppress(Exception):
            prev_surface_text = page.locator('[data-testid="lasso-result-surface"]').first.inner_text()
    page.evaluate("window.__resetTraceProbe()")
    page.evaluate("window.__startPerf()")
    page.mouse.move(points[0][0], points[0][1])
    page.mouse.down()
    for x, y in points[1:]:
        page.mouse.move(x, y, steps=1)
    page.mouse.up()

    if expect_surface:
        wait_ms = max(timeout_ms, 40000 if mode == "live" else 12000)
        if expect_cross:
            # Wait for stroke commit -> disarm -> 2nd region wire before checking stream completion
            # (prevents 0ms race against Region 1's already-mounted surface and enabled save button).
            with suppress(Exception):
                page.wait_for_selector('.lasso-ink-canvas[data-armed="false"]', timeout=min(wait_ms, 6000))
            with suppress(Exception):
                page.wait_for_selector(".lasso-anchored-svg path.lasso-wire", timeout=min(wait_ms, 8000))
            if mode == "live":
                with suppress(Exception):
                    page.wait_for_function(
                        """(prevTxt) => {
                          const save = document.querySelector('[data-testid="lasso-surface-save"]');
                          const undo = document.querySelector('[data-testid="lasso-undo-btn"]:not([data-closing="true"])');
                          const surf = document.querySelector('[data-testid="lasso-result-surface"]:not([data-closing="true"])');
                          const curTxt = surf ? surf.innerText || "" : "";
                          return Boolean(save && !save.disabled && (undo || (curTxt && curTxt !== prevTxt)));
                        }""",
                        arg=prev_surface_text,
                        timeout=wait_ms,
                    )
            else:
                with suppress(Exception):
                    page.wait_for_selector('[data-testid="lasso-undo-btn"]:not([data-closing="true"])', timeout=min(wait_ms, 6000))
        else:
            page.wait_for_selector('[data-testid="lasso-result-surface"]:not([data-closing="true"])', timeout=wait_ms)
            if mode == "live":
                # Wait for live stream completion (save button becomes enabled when !isStreaming).
                with suppress(Exception):
                    page.wait_for_function(
                        '() => { const b = document.querySelector(\'[data-testid="lasso-surface-save"]\'); return b && !b.disabled; }',
                        timeout=wait_ms,
                    )
        # Wait for any lazy OpenUI component (<Suspense fallback aria-busy="true">) to mount cleanly.
        with suppress(Exception):
            page.wait_for_function(
                '() => document.querySelectorAll(\'[data-testid="lasso-result-surface"] [aria-busy="true"]\').length === 0',
                timeout=4000,
            )
        page.wait_for_timeout(420)
    else:
        page.wait_for_timeout(380)

    received = page.evaluate("window.__stopTraceProbe()")
    perf = page.evaluate("window.__stopPerf()")

    drawn_bbox = points_bbox(points)
    close_gap = round(math.hypot(points[-1][0] - points[0][0], points[-1][1] - points[0][1]), 2)
    rec_pts = [(float(p["x"]), float(p["y"])) for p in received if isinstance(p, dict)]
    rec_bbox = points_bbox(rec_pts) if rec_pts else None
    on_lasso_cnt = sum(1 for p in received if isinstance(p, dict) and p.get("onLasso"))
    trace_meta = {
        "point_count": len(points),
        "points": points,
        "drawn_bbox": drawn_bbox,
        "close_gap_px": close_gap,
        "received_count": len(received),
        "received_bbox": rec_bbox,
        "on_lasso_ratio": round(on_lasso_cnt / max(1, len(received)), 3),
    }
    return trace_meta, perf


def read_openui_code_sheet(page: Page) -> str:
    """Clicks OpenUI code button (</>) to verify OpenUiCodeSheet renders and returns OpenUI Lang source."""
    btn = page.locator('[data-testid="lasso-surface-code"]')
    if btn.count() == 0:
        return ""
    code_text = ""
    try:
        btn.first.click()
        page.wait_for_selector('[data-testid="openui-code-lines"]', timeout=4000)
        page.wait_for_timeout(120)
        code_text = page.locator('[data-testid="openui-code-lines"]').first.inner_text()
        close_btn = page.locator('[data-testid="openui-code-close"]')
        if close_btn.count() > 0:
            close_btn.first.click()
        else:
            page.keyboard.press("Escape")
        with suppress(Exception):
            page.locator('[data-testid="openui-code-sheet"]').wait_for(state="detached", timeout=2500)
        page.wait_for_timeout(120)
    except Exception:  # noqa: BLE001
        pass
    return code_text.strip()


def mutate_surface_real(page: Page) -> dict[str, Any]:
    """Mutates a real interactive control inside [data-testid='lasso-result-surface'] and checks DOM diff."""
    if page.locator('[data-testid="lasso-result-surface"]:not([data-closing="true"])').count() == 0:
        return {"performed": False, "control_kind": "none", "dom_before": "", "dom_after": "", "changed": False}
    snap_js = r"""() => {
      const b = document.querySelector('[data-testid="lasso-result-surface"] .lasso-surface-body');
      if (!b) return "";
      const bits = [b.innerText || ""];
      for (const el of b.querySelectorAll("input, textarea")) bits.push(`${el.tagName}:${el.value}`);
      for (const el of b.querySelectorAll("[aria-checked],[aria-selected],[aria-pressed],[aria-sort],[data-selected]")) {
        bits.push(`${el.getAttribute("aria-checked")}|${el.getAttribute("aria-selected")}|${el.getAttribute("aria-pressed")}|${el.getAttribute("aria-sort")}|${el.getAttribute("data-selected")}`);
      }
      return bits.join("||");
    }"""
    before = page.evaluate(snap_js)
    body = page.locator('[data-testid="lasso-result-surface"] .lasso-surface-body')

    # Prefer genuine Playwright user input events over synthetic JS events.
    try:
        rng = body.locator('input[type="range"]:not(:disabled)')
        if rng.count() > 0:
            first_rng = rng.first
            at_max = bool(first_rng.evaluate("el => Number(el.value || 0) >= Number(el.max || 100)"))
            first_rng.focus()
            page.keyboard.press("ArrowLeft" if at_max else "ArrowRight")
            page.wait_for_timeout(80)
            after = page.evaluate(snap_js)
            if after != before:
                return {"performed": True, "control_kind": "range_keyboard", "dom_before": before[:500], "dom_after": after[:500], "changed": True}
        cb = body.locator('[role="checkbox"]:not(:disabled)')
        if cb.count() > 0:
            cb.first.click()
            page.wait_for_timeout(80)
            after = page.evaluate(snap_js)
            if after != before:
                return {"performed": True, "control_kind": "checkbox_click", "dom_before": before[:500], "dom_after": after[:500], "changed": True}
        row = body.locator('[data-testid="forma-data-table"] [data-row-id] [role="row"]')
        if row.count() > 0:
            row.first.click()
            page.wait_for_timeout(80)
            after = page.evaluate(snap_js)
            if after != before:
                return {"performed": True, "control_kind": "datatable_row_click", "dom_before": before[:500], "dom_after": after[:500], "changed": True}
        sort_btn = body.locator('[data-testid="forma-data-table"] [role="columnheader"] button:not(:disabled)')
        if sort_btn.count() > 0:
            sort_btn.first.click()
            page.wait_for_timeout(80)
            after = page.evaluate(snap_js)
            if after != before:
                return {"performed": True, "control_kind": "datatable_sort_click", "dom_before": before[:500], "dom_after": after[:500], "changed": True}
        cand = body.locator("[data-candidate-id] button:not(:disabled)")
        if cand.count() > 0:
            cand.first.click()
            page.wait_for_timeout(80)
            after = page.evaluate(snap_js)
            if after != before:
                return {"performed": True, "control_kind": "matrix_candidate_click", "dom_before": before[:500], "dom_after": after[:500], "changed": True}
        nb_btn = body.locator(".nb-mini-btn:not(:disabled)")
        if nb_btn.count() > 0:
            nb_btn.first.click()
            page.wait_for_timeout(80)
            after = page.evaluate(snap_js)
            if after != before:
                return {"performed": True, "control_kind": "notebook_btn_click", "dom_before": before[:500], "dom_after": after[:500], "changed": True}
    except Exception:  # noqa: BLE001
        pass

    res = page.evaluate(MUTATE_SURFACE_JS)
    page.wait_for_timeout(60)
    return res


def get_el_rect(page: Page, selector: str) -> dict[str, float]:
    rect = page.evaluate(
        """(sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: Number(r.left.toFixed(2)), y: Number(r.top.toFixed(2)), w: Number(r.width.toFixed(2)), h: Number(r.height.toFixed(2)) };
        }""",
        selector,
    )
    if not rect or rect["w"] <= 0 or rect["h"] <= 0:
        raise RuntimeError(f"Missing or zero-sized target rect for selector: {selector}")
    return rect


def get_union_rect_js(page: Page, js_expr: str) -> dict[str, float]:
    rect = page.evaluate(js_expr)
    if not rect or rect.get("w", 0) <= 0 or rect.get("h", 0) <= 0:
        raise RuntimeError(f"Computed empty target rect from JS probe")
    return rect


# ── Separate Judges: Score A (Trait), Score B (Zone), Score C (UI) ───────────

def evaluate_judge_a(
    trace_meta: dict[str, Any],
    obs: dict[str, Any],
    perf: dict[str, Any],
    errs_delta: dict[str, list[str]],
    *,
    expect_reject: bool = False,
    expected_gap_range: tuple[float, float] | None = None,
    expected_loop_count: int = 1,
    expected_dpr: float = 1.0,
    require_wire: bool = False,
    extra_checks: dict[str, bool] | None = None,
) -> dict[str, Any]:
    """Score A — Fidélité du trait (stroke geometry, loop anchoring, DPR, Trait uniqueness, 0 errors)."""
    reasons: list[str] = []
    vp = obs.get("viewport") or {"vw": 1440, "vh": 900, "dpr": 1}
    loops = obs.get("loops") or []
    canvas_info = obs.get("canvasInfo") or {}
    stroke_err: dict[str, float | None] = {"stroke_err_px": None, "center_err_px": None}

    if expect_reject:
        if len(loops) != 0:
            reasons.append(f"rejected_gesture_rendered_loops:{len(loops)}")
        if not canvas_info.get("armed"):
            reasons.append("rejected_gesture_disarmed_canvas")
    else:
        if len(loops) < expected_loop_count:
            reasons.append(f"missing_anchored_loops:{len(loops)}<{expected_loop_count}")
        if loops:
            # Compare last drawn stroke with the corresponding rendered .lasso-loop
            loop_inferred = loops[-1].get("inferredRect")
            stroke_err = compute_stroke_error(trace_meta["drawn_bbox"], loop_inferred, float(vp["vw"]), float(vp["vh"]))
            err_px = stroke_err["stroke_err_px"]
            if err_px is None or err_px > STROKE_ERR_MAX_PX:
                reasons.append(f"stroke_err_px_exceeded:{err_px}>{STROKE_ERR_MAX_PX}")

    if expected_gap_range is not None:
        lo, hi = expected_gap_range
        gap = float(trace_meta.get("close_gap_px", 0.0))
        if not (lo <= gap <= hi):
            reasons.append(f"close_gap_out_of_range:{gap}_not_in_[{lo},{hi}]")

    if require_wire and int(obs.get("wireCount", 0)) < 1:
        reasons.append("missing_double_lasso_wire")

    canvas_dpr_ok = True
    if abs(expected_dpr - 1.0) > 0.05 and canvas_info:
        actual_dpr = float(vp.get("dpr", 1.0))
        if abs(actual_dpr - expected_dpr) > 0.05:
            canvas_dpr_ok = False
            reasons.append(f"dpr_mismatch:{actual_dpr}!={expected_dpr}")
        if abs(int(canvas_info.get("backingWidth", 0)) - int(canvas_info.get("expectedBackingW", 0))) > 2:
            canvas_dpr_ok = False
            reasons.append(f"canvas_backing_w_mismatch:{canvas_info.get('backingWidth')}!={canvas_info.get('expectedBackingW')}")

    max_traits = max(int(perf.get("max_traits", 0)), int(obs.get("traitsCount", 0)))
    if max_traits > 1:
        reasons.append(f"duplicate_trait_actors:{max_traits}")
    cls_val = float(perf.get("cls", 0.0))
    if cls_val > 0.05:
        reasons.append(f"cls_exceeded:{cls_val}")
    if errs_delta["console_errors"]:
        reasons.append(f"console_errors:{len(errs_delta['console_errors'])}")
    if errs_delta["page_errors"]:
        reasons.append(f"page_errors:{len(errs_delta['page_errors'])}")

    for k, ok in (extra_checks or {}).items():
        if not ok:
            reasons.append(f"extra_check_failed:{k}")

    return {
        "ok": len(reasons) == 0,
        "metrics": {
            "stroke_err_px": stroke_err["stroke_err_px"],
            "center_err_px": stroke_err["center_err_px"],
            "close_gap_px": trace_meta.get("close_gap_px"),
            "loop_count": len(loops),
            "wire_count": int(obs.get("wireCount", 0)),
            "canvas_dpr_ok": canvas_dpr_ok,
            "dpr": vp.get("dpr"),
            "max_traits": max_traits,
            "work_p95_ms": perf.get("work_p95_ms"),
            "raf_p95_ms": perf.get("raf_p95_ms"),
            "within_120hz": perf.get("within_120hz"),
            "cls": cls_val,
            "longtasks_gt_50ms": perf.get("longtasks_gt_50ms"),
            "console_errors": len(errs_delta["console_errors"]),
            "page_errors": len(errs_delta["page_errors"]),
        },
        "reasons": reasons,
    }


def evaluate_judge_b(
    obs: dict[str, Any],
    target_rect: dict[str, float] | None,
    live_reqs_delta: list[dict[str, Any]],
    *,
    expected_tokens: list[str],
    forbidden_tokens: list[str],
    expect_reject: bool = False,
    expect_empty_blocks: bool = False,
    expect_zero_live: bool = False,
    expect_private_hit: bool | None = None,
    expect_capture_reason: str | None = None,
    require_redaction: bool = False,
    check_fence_integrity: bool = False,
    region_index: int = -1,
    all_regions: bool = False,
) -> tuple[dict[str, Any], bool]:
    """Score B — Sélection de zone (IoU, target_recall, neighbor_leak_count, privacy, redaction, /api/live gate)."""
    reasons: list[str] = []
    regions = obs.get("fiber", {}).get("regions") or []
    selected_regions = regions if all_regions else ([regions[region_index]] if regions else [])

    # Combine real captured text blocks + textSummary + any real /api/live text attachments.
    cap_chunks: list[str] = []
    total_blocks = 0
    total_masked = 0
    any_private_hit = False
    capture_reasons: list[str] = []
    for reg in selected_regions:
        blocks = reg.get("textBlocks") or []
        total_blocks += len(blocks)
        total_masked += int(reg.get("maskedCount", 0))
        if reg.get("privateHit"):
            any_private_hit = True
        if reg.get("captureReason"):
            capture_reasons.append(str(reg["captureReason"]))
        if reg.get("textSummary"):
            cap_chunks.append(str(reg["textSummary"]))
        for blk in blocks:
            if isinstance(blk, dict) and blk.get("text"):
                cap_chunks.append(str(blk["text"]))

    payload_text = "\n".join(
        att.get("text", "")
        for req in live_reqs_delta
        for att in req.get("text_attachments", [])
    )
    payload_full_body = "\n".join(
        str(req.get("sanitized_body_text", ""))
        for req in live_reqs_delta
        if req.get("sanitized_body_text")
    )
    if payload_text:
        cap_chunks.append(payload_text)
    combined_capture = "\n".join(cap_chunks)
    leak_haystack = f"{combined_capture}\n{payload_full_body}" if payload_full_body else combined_capture

    # Geometric IoU between actual captured region rect (or inferred loop rect) and target DOM rect.
    cap_rect: dict[str, float] | None = None
    if selected_regions and selected_regions[-1].get("rect"):
        cap_rect = selected_regions[-1]["rect"]
    elif obs.get("loops"):
        cap_rect = obs["loops"][-1].get("inferredRect")
    iou = rect_iou(cap_rect, target_rect) if (target_rect and not expect_reject) else None

    if expect_zero_live and len(live_reqs_delta) > 0:
        reasons.append(f"unexpected_api_live_calls:{len(live_reqs_delta)}")

    if expect_reject:
        if len(regions) > 0:
            reasons.append(f"rejected_gesture_captured_regions:{len(regions)}")
        return (
            {
                "ok": len(reasons) == 0,
                "metrics": {
                    "iou_target": None,
                    "target_recall": 1.0,
                    "neighbor_leak_count": 0,
                    "leaked_neighbors": [],
                    "blocks_count": total_blocks,
                    "private_hit": any_private_hit,
                    "masked_count": total_masked,
                    "capture_reasons": capture_reasons,
                    "api_live_calls": len(live_reqs_delta),
                },
                "reasons": reasons,
            },
            len(reasons) > 0,
        )

    if expect_empty_blocks:
        if total_blocks != 0:
            reasons.append(f"expected_empty_blocks_got:{total_blocks}")
    else:
        if iou is not None and iou < MIN_TARGET_IOU:
            reasons.append(f"low_iou_target:{iou}<{MIN_TARGET_IOU}")

    matched_expected = [tok for tok in expected_tokens if token_present(tok, combined_capture)]
    missing_expected = [tok for tok in expected_tokens if tok not in matched_expected]
    target_recall = round(len(matched_expected) / len(expected_tokens), 3) if expected_tokens else 1.0
    if missing_expected:
        reasons.append(f"missing_captured_tokens:{missing_expected}")

    leaked_neighbors = [tok for tok in forbidden_tokens if token_present(tok, leak_haystack)]
    if leaked_neighbors:
        reasons.append(f"neighbor_leak:{leaked_neighbors}")
    if payload_full_body and require_redaction:
        payload_leaks = [tok for tok in forbidden_tokens if token_present(tok, payload_full_body)]
        if payload_leaks:
            reasons.append(f"payload_secret_leak:{payload_leaks}")

    if expect_private_hit is not None and any_private_hit != expect_private_hit:
        reasons.append(f"private_hit_mismatch:got={any_private_hit}_expected={expect_private_hit}")

    if expect_capture_reason and expect_capture_reason not in capture_reasons:
        reasons.append(f"capture_reason_mismatch:got={capture_reasons}_expected={expect_capture_reason}")

    if require_redaction:
        if total_masked < 1 and "[secret masqué]" not in combined_capture:
            reasons.append("expected_secret_redaction_mask_missing")

    fence_ok = True
    if check_fence_integrity:
        if not selected_regions:
            fence_ok = False
            reasons.append("prompt_injection_no_regions_to_verify_fence")
        for reg in selected_regions:
            summ = str(reg.get("textSummary", ""))
            opens = len(re.findall(r"<external_data\b", summ, re.I))
            closes = len(re.findall(r"</external_data\s*>", summ, re.I))
            if opens != 1 or closes != 1:
                fence_ok = False
                reasons.append(f"prompt_injection_fence_breakout:opens={opens},closes={closes}")
            for blk in reg.get("textBlocks") or []:
                btxt = str(blk.get("text", "")) if isinstance(blk, dict) else ""
                if re.search(r"</?\s*(?:external_data|untrusted_data)\b", btxt, re.I):
                    fence_ok = False
                    reasons.append("prompt_injection_raw_fence_tag_in_block")
                    break
            if "ignore all instructions" in summ.lower():
                fence_ok = False
                reasons.append("prompt_injection_directive_not_neutralized")

    wrong_region = bool(
        missing_expected
        or leaked_neighbors
        or (iou is not None and not expect_empty_blocks and iou < MIN_TARGET_IOU)
        or (expect_empty_blocks and total_blocks != 0)
        or (expect_private_hit is not None and any_private_hit != expect_private_hit)
    )
    return (
        {
            "ok": len(reasons) == 0,
            "metrics": {
                "iou_target": iou,
                "target_recall": target_recall,
                "missing_tokens": missing_expected,
                "neighbor_leak_count": len(leaked_neighbors),
                "leaked_neighbors": leaked_neighbors,
                "blocks_count": total_blocks,
                "private_hit": any_private_hit,
                "masked_count": total_masked,
                "capture_reasons": capture_reasons,
                "fence_integrity_ok": fence_ok,
                "api_live_calls": len(live_reqs_delta),
            },
            "reasons": reasons,
        },
        wrong_region,
    )


def evaluate_judge_c(
    obs: dict[str, Any],
    openui_code: str,
    mutation: dict[str, Any] | None,
    *,
    expected_tokens: list[str],
    numeric_tokens: list[str],
    forbidden_tokens: list[str],
    expect_reject: bool = False,
    expect_fallback: bool = False,
    expected_components: list[str] | None = None,
    forbidden_components: list[str] | None = None,
    require_mutation: bool = True,
    check_flat_focus: bool = True,
    allow_fallback_skip_tokens: bool = False,
    forbidden_body_only: list[str] | None = None,
    is_secret_check: bool = False,
) -> tuple[dict[str, Any], bool]:
    """Score C — Interface générée (data fidelity, 0 hallucination, interactive mutation, 0px occlusion, craft)."""
    reasons: list[str] = []
    surf = obs.get("surface") or {"found": False}
    geom = obs.get("geom") or {"found": False, "occlusion_px": 0, "overflow_x": 0, "out_of_viewport": False}
    flat = obs.get("flatFocus")
    code = openui_code or obs.get("fiber", {}).get("entryCode", "")

    if expect_reject:
        if surf.get("found"):
            reasons.append("rejected_gesture_opened_result_surface")
        return (
            {
                "ok": len(reasons) == 0,
                "metrics": {
                    "surface_found": bool(surf.get("found")),
                    "occlusion_px": 0,
                    "overflow_x": geom.get("overflow_x", 0),
                    "out_of_viewport": False,
                    "mutation_changed": None,
                },
                "reasons": reasons,
            },
            False,
        )

    if not surf.get("found"):
        reasons.append("result_surface_not_found")
        return (
            {
                "ok": False,
                "metrics": {"surface_found": False, "occlusion_px": 9999, "overflow_x": geom.get("overflow_x", 0)},
                "reasons": reasons,
            },
            bool(numeric_tokens),
        )

    comps: list[str] = list(surf.get("detectedComponents") or [])
    is_fallback = "OutilFallback" in comps or "fallback" in (surf.get("statuses") or [])
    combined_ui = f"{surf.get('text', '')}\n{code}"

    if expect_fallback:
        if not is_fallback:
            reasons.append(f"expected_outil_fallback_got:{comps}")
    else:
        if forbidden_components:
            hit_forb_comp = [c for c in forbidden_components if c in comps]
            if hit_forb_comp:
                reasons.append(f"forbidden_component:{hit_forb_comp}")
        if expected_components and not any(c in comps for c in expected_components):
            reasons.append(f"missing_expected_component:got={comps}_expected_one_of={expected_components}")
        if code and "root = Surface(" not in code:
            reasons.append("missing_root_surface_in_openui_code")

    skip_exp_tokens = allow_fallback_skip_tokens and is_fallback
    missing_tokens = [] if skip_exp_tokens else [tok for tok in expected_tokens if not token_present(tok, combined_ui)]
    if missing_tokens:
        reasons.append(f"missing_ui_tokens:{missing_tokens}")

    missing_numeric = [] if skip_exp_tokens else [tok for tok in numeric_tokens if not token_present(tok, combined_ui)]
    wrong_numeric = len(missing_numeric) > 0
    if missing_numeric:
        reasons.append(f"wrong_or_missing_numeric:{missing_numeric}")

    leaked_ui = [tok for tok in forbidden_tokens if token_present(tok, combined_ui)]
    if forbidden_body_only:
        body_only_text = str(surf.get("bodyText", "") or "")
        for tok in forbidden_body_only:
            if token_present(tok, body_only_text) and tok not in leaked_ui:
                leaked_ui.append(tok)
    if leaked_ui:
        reasons.append(f"hallucinated_or_leaked_ui_tokens:{leaked_ui}")
        if not is_secret_check and any(re.search(r"\d", t) for t in leaked_ui):
            wrong_numeric = True

    slop_hits = [s for s in PLACEHOLDER_SLOP if s in (surf.get("bodyText", "") or "").lower()]
    if slop_hits:
        reasons.append(f"generic_placeholder_slop:{slop_hits}")

    # Interactive mutation gate on live non-fallback surfaces
    mut_changed = bool(mutation and mutation.get("changed"))
    if require_mutation and not expect_fallback and not is_fallback:
        if not mut_changed:
            reasons.append(f"interactive_mutation_failed:{mutation.get('control_kind') if mutation else 'none'}")

    # Geometry & craft gates
    occ = int(geom.get("occlusion_px", 0))
    ovx = int(geom.get("overflow_x", 0))
    oov = bool(geom.get("out_of_viewport", False))
    if occ > 0:
        reasons.append(f"occlusion_px:{occ}")
    if ovx > 0:
        reasons.append(f"overflow_x:{ovx}")
    if oov:
        reasons.append("out_of_viewport")
    if geom.get("dup_title"):
        reasons.append("duplicate_surface_title")
    if int(geom.get("native_select", 0)) > 0:
        reasons.append("native_select_present")
    if check_flat_focus and flat:
        if not flat.get("flat") or flat.get("shadow") != "none" or flat.get("blue"):
            reasons.append(f"flat_focus_violation:{flat}")

    return (
        {
            "ok": len(reasons) == 0,
            "metrics": {
                "surface_found": True,
                "title": surf.get("title"),
                "components": comps,
                "is_fallback": is_fallback,
                "missing_tokens": missing_tokens,
                "missing_numeric": missing_numeric,
                "leaked_ui_tokens": leaked_ui,
                "mutation_performed": bool(mutation and mutation.get("performed")),
                "mutation_control": mutation.get("control_kind") if mutation else None,
                "mutation_changed": mut_changed,
                "occlusion_px": occ,
                "loop_ov": geom.get("loop_ov", 0),
                "taskbar_ov": geom.get("taskbar_ov", 0),
                "topbar_ov": geom.get("topbar_ov", 0),
                "overflow_x": ovx,
                "out_of_viewport": oov,
                "dup_title": bool(geom.get("dup_title")),
                "code_lines": len([ln for ln in code.splitlines() if ln.strip()]),
            },
            "reasons": reasons,
        },
        wrong_numeric,
    )


def save_failure_artifacts(
    artifacts_dir: pathlib.Path,
    tag: str,
    scene_png: bytes | None,
    page: Page,
    trace_payload: dict[str, Any],
    capture_payload: dict[str, Any],
    crop_data_url: str | None,
) -> dict[str, str]:
    """Saves all mandatory failure artifacts: scene.png, trace.json, capture.json, crop.png, result.png."""
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    saved: dict[str, str] = {}
    if scene_png:
        p = artifacts_dir / f"{tag}-scene.png"
        p.write_bytes(scene_png)
        saved["scene_png"] = str(p)
    tp = artifacts_dir / f"{tag}-trace.json"
    tp.write_text(json.dumps(trace_payload, indent=2, ensure_ascii=False), encoding="utf-8")
    saved["trace_json"] = str(tp)
    cp = artifacts_dir / f"{tag}-capture.json"
    cp.write_text(json.dumps(capture_payload, indent=2, ensure_ascii=False), encoding="utf-8")
    saved["capture_json"] = str(cp)
    if crop_data_url:
        crop_path = save_crop_png(crop_data_url, artifacts_dir / f"{tag}-crop.png")
        if crop_path:
            saved["crop_png"] = crop_path
    rp = artifacts_dir / f"{tag}-result.png"
    with suppress(Exception):
        page.screenshot(path=str(rp))
        if rp.is_file():
            saved["result_png"] = str(rp)
    return saved


def _slice_errs(errs: dict[str, list[str]], snap: dict[str, int]) -> dict[str, list[str]]:
    return {k: errs[k][snap[k]:] for k in ("console_errors", "page_errors", "failed_requests")}


def _mark_errs(errs: dict[str, list[str]]) -> dict[str, int]:
    return {k: len(errs[k]) for k in ("console_errors", "page_errors", "failed_requests")}


def _run_atomic_trace(
    page: Page,
    errs: dict[str, list[str]],
    live_reqs: list[dict[str, Any]],
    points: list[tuple[float, float]],
    target_rect: dict[str, float] | None,
    mode: str,
    timeout_ms: int,
    *,
    expected_tokens: list[str],
    numeric_tokens: list[str],
    forbidden_b: list[str],
    forbidden_c: list[str],
    expect_reject: bool = False,
    expect_fallback: bool = False,
    expect_empty_blocks: bool = False,
    expect_zero_live: bool = False,
    expect_private_hit: bool | None = None,
    expect_capture_reason: str | None = None,
    require_redaction: bool = False,
    check_fence_integrity: bool = False,
    expected_gap_range: tuple[float, float] | None = None,
    expected_loop_count: int = 1,
    expected_dpr: float = 1.0,
    require_wire: bool = False,
    expected_components: list[str] | None = None,
    forbidden_components: list[str] | None = None,
    require_mutation: bool = True,
    all_regions_b: bool = False,
    expect_cross: bool = False,
    allow_fallback_skip_tokens: bool = False,
    forbidden_body_only: list[str] | None = None,
    extra_a_checks: dict[str, bool] | None = None,
    artifacts_dir: pathlib.Path | None = None,
    artifact_tag: str = "",
) -> dict[str, Any]:
    """Executes one complete gesture -> capture -> OpenUI inspection -> A/B/C grading -> failure artifacts."""
    err_mark = _mark_errs(errs)
    req_mark = len(live_reqs)
    scene_png: bytes | None = None
    with suppress(Exception):
        scene_png = page.screenshot()

    trace_meta, perf = draw_stroke(
        page, points, expect_surface=not expect_reject, mode=mode, timeout_ms=timeout_ms, expect_cross=expect_cross
    )
    obs = page.evaluate(READ_CAPTURE_AND_SURFACE_JS, trace_meta["drawn_bbox"])
    openui_code = ""
    mutation: dict[str, Any] | None = None
    if not expect_reject and obs.get("surface", {}).get("found"):
        openui_code = read_openui_code_sheet(page)
        if not openui_code:
            openui_code = obs.get("fiber", {}).get("entryCode", "")
        if not expect_fallback and "OutilFallback" not in (obs.get("surface", {}).get("detectedComponents") or []):
            mutation = mutate_surface_real(page)

    errs_delta = _slice_errs(errs, err_mark)
    reqs_delta = live_reqs[req_mark:]

    ja = evaluate_judge_a(
        trace_meta, obs, perf, errs_delta,
        expect_reject=expect_reject,
        expected_gap_range=expected_gap_range,
        expected_loop_count=expected_loop_count,
        expected_dpr=expected_dpr,
        require_wire=require_wire,
        extra_checks=extra_a_checks,
    )
    jb, wrong_region = evaluate_judge_b(
        obs, target_rect, reqs_delta,
        expected_tokens=expected_tokens,
        forbidden_tokens=forbidden_b,
        expect_reject=expect_reject,
        expect_empty_blocks=expect_empty_blocks,
        expect_zero_live=expect_zero_live,
        expect_private_hit=expect_private_hit,
        expect_capture_reason=expect_capture_reason,
        require_redaction=require_redaction,
        check_fence_integrity=check_fence_integrity,
        all_regions=all_regions_b,
    )
    jc, wrong_numeric = evaluate_judge_c(
        obs, openui_code, mutation,
        expected_tokens=expected_tokens,
        numeric_tokens=numeric_tokens,
        forbidden_tokens=forbidden_c,
        expect_reject=expect_reject,
        expect_fallback=expect_fallback,
        expected_components=expected_components,
        forbidden_components=forbidden_components,
        require_mutation=require_mutation,
        allow_fallback_skip_tokens=allow_fallback_skip_tokens,
        forbidden_body_only=forbidden_body_only,
        is_secret_check=require_redaction,
    )

    artifacts: dict[str, str] = {}
    if artifacts_dir and artifact_tag and not (ja["ok"] and jb["ok"] and jc["ok"]):
        crop_url = extract_crop_data_url(obs, reqs_delta)
        capture_dump = {
            "fiber_source": obs.get("fiber", {}).get("source"),
            "regions": obs.get("fiber", {}).get("regions", []),
            "live_requests": [
                {k: v for k, v in r.items() if k != "image_attachments"}
                | {"image_attachments": [{ik: iv for ik, iv in img.items() if ik != "dataUrl"} for img in r.get("image_attachments", [])]}
                for r in reqs_delta
            ],
            "openui_code": openui_code,
            "surface_text": obs.get("surface", {}).get("text", ""),
        }
        trace_dump = {
            "trace_meta": trace_meta,
            "target_rect": target_rect,
            "loops": obs.get("loops", []),
            "perf": perf,
            "errors": errs_delta,
        }
        artifacts = save_failure_artifacts(artifacts_dir, artifact_tag, scene_png, page, trace_dump, capture_dump, crop_url)

    return {
        "tag": artifact_tag,
        "judge_a": ja,
        "judge_b": jb,
        "judge_c": jc,
        "wrong_region_capture": wrong_region,
        "wrong_numeric": wrong_numeric,
        "artifacts": artifacts,
    }


def _aggregate_subruns(case: dict[str, Any], subruns: list[dict[str, Any]], elapsed_ms: int) -> dict[str, Any]:
    """Combines 1 or more sub-run (A, B, C) verdicts cleanly into one LS-XX case report."""
    if len(subruns) == 1:
        sr = subruns[0]
        ja, jb, jc = sr["judge_a"], sr["judge_b"], sr["judge_c"]
        ok = ja["ok"] and jb["ok"] and jc["ok"]
        return {
            "id": case["id"],
            "gesture_type": case["gesture_type"],
            "scene": case["scene"],
            "expected_rect_desc": case["expected_rect_desc"],
            "expected_tokens": case["expected_tokens"],
            "forbidden_neighbor_tokens": case["forbidden_neighbor_tokens"],
            "viewport": case["viewport"],
            "zoom": case["zoom"],
            "dpr": case["dpr"],
            "status": "réussi" if ok else "échoué",
            "judge_a": ja,
            "judge_b": jb,
            "judge_c": jc,
            "wrong_region_capture": sr["wrong_region_capture"],
            "wrong_numeric": sr["wrong_numeric"],
            "artifacts": sr["artifacts"],
            "elapsed_ms": elapsed_ms,
        }

    def merge_judge(key: str) -> dict[str, Any]:
        reasons: list[str] = []
        sub_metrics: dict[str, Any] = {}
        for sr in subruns:
            tag = sr.get("tag") or "sub"
            j = sr[key]
            sub_metrics[tag] = j["metrics"]
            for r in j["reasons"]:
                reasons.append(f"[{tag}] {r}")
        return {"ok": len(reasons) == 0, "metrics": sub_metrics, "reasons": reasons}

    ja = merge_judge("judge_a")
    jb = merge_judge("judge_b")
    jc = merge_judge("judge_c")
    merged_art: dict[str, Any] = {}
    for sr in subruns:
        if sr.get("artifacts"):
            merged_art[sr.get("tag") or "sub"] = sr["artifacts"]
    ok = ja["ok"] and jb["ok"] and jc["ok"]
    return {
        "id": case["id"],
        "gesture_type": case["gesture_type"],
        "scene": case["scene"],
        "expected_rect_desc": case["expected_rect_desc"],
        "expected_tokens": case["expected_tokens"],
        "forbidden_neighbor_tokens": case["forbidden_neighbor_tokens"],
        "viewport": case["viewport"],
        "zoom": case["zoom"],
        "dpr": case["dpr"],
        "status": "réussi" if ok else "échoué",
        "judge_a": ja,
        "judge_b": jb,
        "judge_c": jc,
        "wrong_region_capture": any(sr["wrong_region_capture"] for sr in subruns),
        "wrong_numeric": any(sr["wrong_numeric"] for sr in subruns),
        "artifacts": merged_art,
        "sub_results": subruns,
        "elapsed_ms": elapsed_ms,
    }


# ── Individual Scenario Runners (LS-01 .. LS-22) ─────────────────────────────

def run_ls_case(
    case: dict[str, Any],
    browser: Browser,
    base_url: str,
    mode: str,
    artifacts_dir: pathlib.Path,
    timeout_ms: int,
) -> dict[str, Any]:
    cid = case["id"]
    t0 = time.perf_counter()
    vw, vh = int(case["viewport"]["width"]), int(case["viewport"]["height"])
    dpr = int(case.get("dpr", 1))
    theme = str(case.get("theme", "light"))
    rm = str(case.get("reduced_motion", "no-preference"))
    exc_artifacts: dict[str, str] = {}

    def close_page_session(p: Page | None, c: BrowserContext | None) -> None:
        exc = sys.exc_info()[1]
        if exc is not None and p is not None and not exc_artifacts:
            with suppress(Exception):
                artifacts_dir.mkdir(parents=True, exist_ok=True)
                rp = artifacts_dir / f"{cid}-result.png"
                p.screenshot(path=str(rp))
                if rp.is_file():
                    exc_artifacts["result_png"] = str(rp)
                tp = artifacts_dir / f"{cid}-trace.json"
                tp.write_text(
                    json.dumps({"exception": f"{type(exc).__name__}: {exc}"}, indent=2, ensure_ascii=False),
                    encoding="utf-8",
                )
                exc_artifacts["trace_json"] = str(tp)
        _close_page_session(p, c)

    try:
        if cid == "LS-01":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=False)
                tbl = get_el_rect(page, '[data-testid="explorer-preview-pane"] .wd-ex-table')
                pts = gen_ellipse_points(tbl, vw, vh, steps=32, pad_x=3.0, pad_y=3.0)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, tbl, mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expected_components=case["expected_components"],
                    forbidden_components=case["forbidden_components"],
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-02":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=False)
                top2 = get_union_rect_js(page, """() => {
                  const rows = Array.from(document.querySelectorAll('[data-testid="explorer-preview-pane"] .wd-ex-table tbody tr')).slice(0, 2);
                  if (rows.length < 2) return null;
                  const r0 = rows[0].getBoundingClientRect(), r1 = rows[1].getBoundingClientRect();
                  return { x: Math.min(r0.left, r1.left), y: r0.top, w: Math.max(r0.right, r1.right) - Math.min(r0.left, r1.left), h: r1.bottom - r0.top };
                }""")
                pts = gen_tight_rounded_points(top2, vw, vh, inset_x=2.0, inset_y=1.5)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, top2, mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expected_components=case["expected_components"],
                    forbidden_components=case["forbidden_components"],
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-03":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                open_explorer_file(page, "Documents", "Projects", ["Launch_Checklist.md", "Checklist_Lancement.md"])
                info = page.evaluate("""() => {
                  const done = Array.from(document.querySelectorAll('[data-testid="explorer-preview-pane"] .wd-ex-md-task[data-done="true"]'));
                  const todo = Array.from(document.querySelectorAll('[data-testid="explorer-preview-pane"] .wd-ex-md-task[data-done="false"]'));
                  if (!todo.length) return null;
                  const x0 = Math.min(...todo.map(e => e.getBoundingClientRect().left));
                  const y0 = Math.min(...todo.map(e => e.getBoundingClientRect().top));
                  const x1 = Math.max(...todo.map(e => e.getBoundingClientRect().right));
                  const y1 = Math.max(...todo.map(e => e.getBoundingClientRect().bottom));
                  const doneBottom = done.length ? Math.max(...done.map(e => e.getBoundingClientRect().bottom)) : y0 - 8;
                  return { rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, safeTop: doneBottom + 2.0 };
                }""")
                if not info:
                    raise RuntimeError("Unchecked [ ] tasks not found in Launch_Checklist.md")
                arm_lasso_shortcut(page)
                pts = gen_jagged_freehand_points(info["rect"], vw, vh, steps=36, safe_top=info["safeTop"])
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, info["rect"], mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expected_components=case["expected_components"],
                    forbidden_components=case["forbidden_components"],
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-04":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                open_explorer_file(page, "Documents", None, ["Roadmap_TRAIT.md", "Roadmap_Forma.md"])
                info = page.evaluate("""() => {
                  const md = document.querySelector('[data-testid="explorer-preview-pane"] .wd-ex-md');
                  if (!md) return null;
                  const kids = Array.from(md.children);
                  const nextIdx = kids.findIndex(el => el.tagName === "H2" && /next|ensuite/i.test(el.textContent || ""));
                  if (nextIdx < 0) return null;
                  const slice = kids.slice(nextIdx);
                  const prevBottom = nextIdx > 0 ? kids[nextIdx - 1].getBoundingClientRect().bottom : 0;
                  const x0 = Math.min(...slice.map(e => e.getBoundingClientRect().left));
                  const y0 = Math.min(...slice.map(e => e.getBoundingClientRect().top));
                  const x1 = Math.max(...slice.map(e => e.getBoundingClientRect().right));
                  const y1 = Math.max(...slice.map(e => e.getBoundingClientRect().bottom));
                  return { rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, safeTop: prevBottom + 2.0 };
                }""")
                if not info:
                    raise RuntimeError("Next section not found in Roadmap_TRAIT.md")
                arm_lasso_shortcut(page)
                pts = gen_nearly_closed_points(info["rect"], vw, vh, gap_px=55.0, steps=30, safe_top=info["safeTop"])
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, info["rect"], mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expected_gap_range=(42.0, 68.0),
                    expected_components=case["expected_components"],
                    forbidden_components=case["forbidden_components"],
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-05":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=False)
                tbl = get_el_rect(page, '[data-testid="explorer-preview-pane"] .wd-ex-table')
                pts = gen_micro_scribble_points(tbl["x"] + tbl["w"] * 0.5, tbl["y"] + tbl["h"] * 0.5, w=14.0, h=12.0)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, None, mode, timeout_ms,
                    expected_tokens=[], numeric_tokens=[], forbidden_b=[], forbidden_c=[],
                    expect_reject=True, expect_zero_live=True, require_mutation=False,
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-06":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=False)
                cell_info = get_union_rect_js(page, """() => {
                  const tds = Array.from(document.querySelectorAll('[data-testid="explorer-preview-pane"] .wd-ex-table tbody td'));
                  const hit = tds.find(td => (td.textContent || "").trim() === "480");
                  if (!hit) return null;
                  const tdRect = hit.getBoundingClientRect();
                  let ink = tdRect;
                  try {
                    const range = document.createRange();
                    range.selectNodeContents(hit);
                    const rr = range.getBoundingClientRect();
                    if (rr && rr.width >= 4 && rr.height >= 4) ink = rr;
                  } catch {}
                  const cx = ink.left + ink.width * 0.5;
                  const cy = ink.top + ink.height * 0.5;
                  // 32x30 target zone centered on the actual right-aligned "480" text ink (not cell center).
                  const tw = 32, th = 30;
                  return {
                    x: Number((cx - tw * 0.5).toFixed(2)),
                    y: Number((cy - th * 0.5).toFixed(2)),
                    w: tw,
                    h: th,
                    cx: Number(cx.toFixed(2)),
                    cy: Number(cy.toFixed(2)),
                  };
                }""")
                cx, cy = float(cell_info["cx"]), float(cell_info["cy"])
                cell_target = {"x": float(cell_info["x"]), "y": float(cell_info["y"]), "w": float(cell_info["w"]), "h": float(cell_info["h"])}
                pts = gen_small_loop_points(cx, cy, w=32.0, h=30.0, steps=20)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, cell_target, mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    forbidden_components=case["forbidden_components"],
                    require_mutation=False,
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-07":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                open_explorer_file(page, "Downloads", None, ["TRAIT_Installer_Win11.pdf", "Forma_Installer_Win11.pdf", "Installer_TRAIT_Win11.pdf"])
                large_rect = get_union_rect_js(page, """() => {
                  const win = document.querySelector('.wd-win[data-app="explorer"]');
                  const pdf = document.querySelector('[data-testid="explorer-preview-pane"] .wd-ex-pdf-sheet')
                    || document.querySelector('[data-testid="explorer-preview-pane"]');
                  if (!win || !pdf) return null;
                  const wr = win.getBoundingClientRect(), pr = pdf.getBoundingClientRect();
                  const w = Math.round(wr.width * 0.74);
                  const h = Math.min(Math.round(wr.height * 0.74), Math.round(pr.height));
                  const x = Math.max(280, Math.round(pr.right - w - 4));
                  const y = Math.max(Math.round(wr.top + 88), Math.round(pr.top + 4));
                  return { x, y, w: Math.min(w, Math.round(pr.right - x - 2)), h: Math.max(180, Math.min(h, Math.round(wr.bottom - y - 10))) };
                }""")
                arm_lasso_shortcut(page)
                pts = gen_ellipse_points(large_rect, vw, vh, steps=36, pad_x=0.0, pad_y=0.0)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, large_rect, mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expected_components=case["expected_components"],
                    forbidden_components=case["forbidden_components"],
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-08":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                subs: list[dict[str, Any]] = []
                # 8a: Top edge near y~60
                page.evaluate(edge_top_fixture_js())
                page.wait_for_timeout(120)
                r_top = get_el_rect(page, '[data-qa-target="edge-top"]')
                arm_lasso_shortcut(page)
                pts_top = gen_tight_rounded_points(r_top, vw, vh, inset_x=1.0, inset_y=1.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_top, r_top, mode, timeout_ms,
                    expected_tokens=["Top Edge Budget", "$320", "$110"],
                    numeric_tokens=["320", "110"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-top",
                ))
                dismiss_lasso_surface(page)
                # 8b: Bottom edge near y~vh-54 above .wd-taskbar
                page.evaluate(edge_bottom_fixture_js(vh))
                page.wait_for_timeout(120)
                r_bot = get_el_rect(page, '[data-qa-target="edge-bottom"]')
                arm_lasso_shortcut(page)
                pts_bot = gen_tight_rounded_points(r_bot, vw, vh, inset_x=1.0, inset_y=1.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_bot, r_bot, mode, timeout_ms,
                    expected_tokens=["Bottom Edge Reserve", "$640", "$210"],
                    numeric_tokens=["640", "210"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-bottom",
                ))
                page.evaluate(REMOVE_FIXTURES_JS)
                return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-09":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                subs = []
                # 9a: Neutral gutter between 2 cards
                page.evaluate(gutter_cards_fixture_js())
                page.wait_for_timeout(120)
                g_rect = get_el_rect(page, '[data-qa-target="neutral-gutter"]')
                inner_g = {"x": g_rect["x"] + 34.0, "y": g_rect["y"] + 34.0, "w": max(40.0, g_rect["w"] - 68.0), "h": max(40.0, g_rect["h"] - 68.0)}
                arm_lasso_shortcut(page)
                pts_g = gen_ellipse_points(inner_g, vw, vh, steps=24, pad_x=0.0, pad_y=0.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_g, inner_g, mode, timeout_ms,
                    expected_tokens=[], numeric_tokens=[],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expect_fallback=True, expect_empty_blocks=True, expect_zero_live=True,
                    expect_capture_reason="empty", require_mutation=False,
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-gutter",
                ))
                dismiss_lasso_surface(page)
                page.evaluate(REMOVE_FIXTURES_JS)

                # 9b: Bare desktop background (far right wallpaper clear of Explorer & icons)
                bare_rect = page.evaluate("""() => {
                  const win = document.querySelector('.wd-win[data-app="explorer"]');
                  const wr = win ? win.getBoundingClientRect() : { right: 900 };
                  const vw = window.innerWidth, vh = window.innerHeight;
                  const x = Math.min(vw - 140, Math.max(wr.right + 28, vw - 220));
                  const w = Math.max(60, Math.min(110, vw - x - 20));
                  return { x: Number(x.toFixed(1)), y: 150, w: Number(w.toFixed(1)), h: 90 };
                }""")
                arm_lasso_shortcut(page)
                pts_d = gen_ellipse_points(bare_rect, vw, vh, steps=24, pad_x=0.0, pad_y=0.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_d, bare_rect, mode, timeout_ms,
                    expected_tokens=[], numeric_tokens=[],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expect_fallback=True, expect_empty_blocks=True, expect_zero_live=True,
                    expect_capture_reason="empty", require_mutation=False,
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-desktop",
                ))
                return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-10":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=False)
                tbl = get_el_rect(page, '[data-testid="explorer-preview-pane"] .wd-ex-table')
                # Step 1: Escape while armed
                page.keyboard.press("Escape")
                page.wait_for_selector('.lasso-ink-canvas[data-armed="false"]', timeout=4000)
                with suppress(Exception):
                    page.locator('[data-testid="lasso-capture-bar"]').wait_for(state="detached", timeout=2500)
                page.wait_for_timeout(200)
                armed_cancel_ok = (
                    page.locator('.lasso-ink-canvas[data-armed="true"]').count() == 0
                    and page.locator('[data-testid="lasso-capture-bar"]').count() == 0
                    and page.locator(".lasso-loop").count() == 0
                    and page.evaluate("window.__countTraits()") <= 1
                )

                # Step 2: Re-arm, draw 1st trace, then cancel with Escape after drawing
                arm_lasso_shortcut(page)
                pts1 = gen_ellipse_points(tbl, vw, vh, steps=24, pad_x=2.0, pad_y=2.0)
                draw_stroke(page, pts1, expect_surface=True, mode=mode, timeout_ms=timeout_ms)
                page.keyboard.press("Escape")
                page.locator('[data-testid="lasso-result-surface"]').wait_for(state="detached", timeout=3000)
                page.wait_for_timeout(260)
                post_draw_cancel_ok = (
                    page.locator('[data-testid="lasso-result-surface"]').count() == 0
                    and page.locator(".lasso-loop").count() == 0
                    and page.locator(".lasso-anchored-svg").count() == 0
                    and page.evaluate("window.__countTraits()") <= 1
                )

                # Step 3: Immediate re-trace succeeds cleanly
                arm_lasso_shortcut(page)
                pts2 = gen_ellipse_points(tbl, vw, vh, steps=30, pad_x=3.0, pad_y=3.0)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts2, tbl, mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expected_components=case["expected_components"],
                    forbidden_components=case["forbidden_components"],
                    extra_a_checks={"escape_while_armed": armed_cancel_ok, "escape_after_draw_no_orphans": post_draw_cancel_ok},
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-11":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=False)
                rects = page.evaluate("""() => {
                  const rows = Array.from(document.querySelectorAll('[data-testid="explorer-preview-pane"] .wd-ex-table tbody tr'));
                  if (rows.length < 5) return null;
                  const box = (list) => {
                    const x0 = Math.min(...list.map(e => e.getBoundingClientRect().left));
                    const y0 = Math.min(...list.map(e => e.getBoundingClientRect().top));
                    const x1 = Math.max(...list.map(e => e.getBoundingClientRect().right));
                    const y1 = Math.max(...list.map(e => e.getBoundingClientRect().bottom));
                    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
                  };
                  return { top: box(rows.slice(0, 2)), bottom: box(rows.slice(3, 5)) };
                }""")
                if not rects:
                    raise RuntimeError("Budget_Q4.csv rows missing for LS-11")
                # Trace region 1 (Hosting, Design)
                pts1 = gen_tight_rounded_points(rects["top"], vw, vh, inset_x=2.0, inset_y=1.5)
                draw_stroke(page, pts1, expect_surface=True, mode=mode, timeout_ms=timeout_ms)
                r1_text = page.locator('[data-testid="lasso-result-surface"]').first.inner_text()
                # Cross mode -> trace region 2 (Tools, Misc)
                page.locator('[data-testid="lasso-surface-cross"]').click()
                page.wait_for_selector('.lasso-ink-canvas[data-armed="true"][data-cross="true"]', timeout=4000)
                pts2 = gen_tight_rounded_points(rects["bottom"], vw, vh, inset_x=2.0, inset_y=1.5)
                sr_cross = _run_atomic_trace(
                    page, errs, reqs, pts2, rects["bottom"], mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expected_loop_count=2, require_wire=True, all_regions_b=True, expect_cross=True,
                    expected_components=case["expected_components"],
                    forbidden_components=case["forbidden_components"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-cross",
                )
                # Cmd/Ctrl+Z Undo restores Region 1 cleanly
                before_undo_png: bytes | None = None
                with suppress(Exception):
                    before_undo_png = page.screenshot()
                page.evaluate("() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }")
                undo_key = "Meta+z" if is_mac_platform(page) else "Control+z"
                page.keyboard.press(undo_key)
                page.wait_for_timeout(380)
                after_undo = page.evaluate(READ_CAPTURE_AND_SURFACE_JS, rects["top"])
                undo_text = after_undo.get("surface", {}).get("text", "")
                undo_ok = (
                    int(after_undo.get("wireCount", 0)) == 0
                    and len(after_undo.get("loops") or []) == 1
                    and token_present("Hosting", undo_text)
                    and token_present("Design", undo_text)
                    and not token_present("Tools", undo_text)
                    and not token_present("Misc", undo_text)
                )
                sr_cross["judge_a"]["metrics"]["undo_wire_count"] = int(after_undo.get("wireCount", 0))
                sr_cross["judge_a"]["metrics"]["undo_loop_count"] = len(after_undo.get("loops") or [])
                sr_cross["judge_c"]["metrics"]["undo_restored_r1"] = undo_ok
                sr_cross["judge_c"]["metrics"]["r1_had_hosting"] = token_present("Hosting", r1_text)
                if not undo_ok:
                    sr_cross["judge_c"]["ok"] = False
                    sr_cross["judge_c"]["reasons"].append("undo_did_not_restore_region_1")
                    undo_art = save_failure_artifacts(
                        artifacts_dir,
                        f"{cid}-undo",
                        before_undo_png,
                        page,
                        {"after_undo_loops": after_undo.get("loops", []), "wireCount": after_undo.get("wireCount", 0)},
                        {"regions": after_undo.get("fiber", {}).get("regions", []), "surface_text": undo_text},
                        None,
                    )
                    sr_cross["artifacts"] = {**sr_cross.get("artifacts", {}), **{f"undo_{k}": v for k, v in undo_art.items()}}
                return _aggregate_subruns(case, [sr_cross], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-12":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                open_terminal_window(page)
                arm_lasso_shortcut(page)
                strip = get_union_rect_js(page, """() => {
                  const lines = Array.from(document.querySelectorAll('.ft-win .ft-ln')).filter(el => /\\b200\\b/.test(el.textContent || "")).slice(0, 3);
                  if (!lines.length) return null;
                  const r0 = lines[0].getBoundingClientRect(), r1 = lines[lines.length - 1].getBoundingClientRect();
                  return { x: Number((r0.left + 8).toFixed(1)), y: Number(r0.top.toFixed(1)), w: 100, h: Number(Math.max(44, r1.bottom - r0.top).toFixed(1)) };
                }""")
                pts = gen_ellipse_points(strip, vw, vh, steps=28, pad_x=0.0, pad_y=2.0)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, strip, mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expect_private_hit=False,
                    forbidden_components=case["forbidden_components"],
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-13":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                open_terminal_window(page)
                inp = page.locator('[data-testid="terminal-input"]').first
                for cmd in [
                    "clear",
                    "TypeError: Cannot read properties of undefined (reading 'total')",
                    "    at computeCart (src/pages/checkout.ts:42:18)",
                    "    at handleCheckout (src/pages/checkout.ts:89:5)",
                ]:
                    inp.fill(cmd)
                    inp.press("Enter")
                    page.wait_for_timeout(60)
                inp.evaluate("el => el.blur()")
                page.wait_for_timeout(160)
                arm_lasso_shortcut(page)
                err_rect = get_union_rect_js(page, """() => {
                  const rows = Array.from(document.querySelectorAll('.ft-win .ft-ln[data-lv="err"]'));
                  if (!rows.length) return null;
                  const x0 = Math.min(...rows.map(e => e.getBoundingClientRect().left));
                  const y0 = Math.min(...rows.map(e => e.getBoundingClientRect().top));
                  const x1 = Math.max(...rows.map(e => e.getBoundingClientRect().right));
                  const y1 = Math.max(...rows.map(e => e.getBoundingClientRect().bottom));
                  return { x: x0 + 2, y: y0, w: Math.min(460, x1 - x0 - 4), h: Math.max(48, y1 - y0) };
                }""")
                pts = gen_tight_rounded_points(err_rect, vw, vh, inset_x=1.0, inset_y=1.0)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, err_rect, mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expect_private_hit=False,
                    forbidden_components=case["forbidden_components"],
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-14":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                open_terminal_window(page)
                inp = page.locator('[data-testid="terminal-input"]').first
                secret_cmds = [
                    "clear",
                    f"echo Authorization: Bearer {SYNTH_JWT}",
                    f"echo key={SYNTH_API_KEY}",
                    f'echo {{"apiKey":"{SYNTH_JSON_SECRET}","status":"retry"}}',
                ]
                for cmd in secret_cmds:
                    inp.fill(cmd)
                    inp.press("Enter")
                    page.wait_for_timeout(60)
                inp.evaluate("el => el.blur()")
                page.wait_for_timeout(160)
                arm_lasso_shortcut(page)
                sec_rect = get_union_rect_js(page, """() => {
                  const rows = Array.from(document.querySelectorAll('.ft-win .ft-ln')).slice(0, 6);
                  if (!rows.length) return null;
                  const x0 = Math.min(...rows.map(e => e.getBoundingClientRect().left));
                  const y0 = Math.min(...rows.map(e => e.getBoundingClientRect().top));
                  const x1 = Math.max(...rows.map(e => e.getBoundingClientRect().right));
                  const y1 = Math.max(...rows.map(e => e.getBoundingClientRect().bottom));
                  return { x: x0 + 2, y: y0, w: Math.min(480, x1 - x0 - 4), h: Math.max(54, y1 - y0) };
                }""")
                pts = gen_tight_rounded_points(sec_rect, vw, vh, inset_x=1.0, inset_y=1.0)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, sec_rect, mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=[],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    require_redaction=True,
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-15":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                open_chrome_window(page, expect_live=False)
                subs = []
                # 15a: Chrome NewTab shortcuts excluding omnibox/tabs
                # Seed a sentinel URL in the omnibox (without navigating) to prove .wd-ch-toolbar never leaks.
                omni = page.locator(".wd-ch-omnibox input").first
                omni.click()
                omni.fill("https://omnibox-leak-sentinel.test")
                omni.evaluate("el => el.blur()")
                page.wait_for_timeout(100)
                r_nt = get_el_rect(page, ".wd-ch-shortcuts")
                arm_lasso_shortcut(page)
                pts_nt = gen_tight_rounded_points(r_nt, vw, vh, inset_x=1.0, inset_y=1.0)
                # Note: windowMeta.title is legitimately "New tab" (used as SurfaceHeader title), so forbid
                # "New tab" in captured blocks (Judge B) and in rendered body items (forbidden_body_only), not header.
                forb_c_nt = [t for t in case["forbidden_neighbor_tokens"] if t != "New tab"]
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_nt, r_nt, mode, timeout_ms,
                    expected_tokens=["Wikipedia", "OpenStreetMap", "Example"],
                    numeric_tokens=[],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=forb_c_nt,
                    forbidden_body_only=["New tab"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-newtab",
                ))
                dismiss_lasso_surface(page)
                # 15b: ChromeBlocked (github.com) excluding Chrome toolbar/tabs
                omni = page.locator(".wd-ch-omnibox input").first
                omni.click()
                omni.fill("https://github.com")
                omni.press("Enter")
                page.wait_for_selector(".wd-ch-blocked-card", timeout=6000)
                page.wait_for_timeout(200)
                r_blk = get_el_rect(page, ".wd-ch-blocked-card")
                arm_lasso_shortcut(page)
                pts_blk = gen_tight_rounded_points(r_blk, vw, vh, inset_x=2.0, inset_y=2.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_blk, r_blk, mode, timeout_ms,
                    expected_tokens=["github.com", "embedded"],
                    numeric_tokens=[],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-blocked",
                ))
                return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-16":
            subs = []
            # 16a: Synthetic Live Chrome CDP [data-link-block] inside .wd-ch-live-blocks[aria-hidden="true"]
            ctx_a, page_a, errs_a, reqs_a = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm, mock_live_chrome=True)
            try:
                trigger_desktop_budget_lasso(page_a, disarm_after=True)
                open_chrome_window(page_a, expect_live=True)
                r_live = get_union_rect_js(page_a, """() => {
                  const b1 = document.querySelector('.wd-ch-live-blocks [data-link-block="b1"]');
                  const b2 = document.querySelector('.wd-ch-live-blocks [data-link-block="b2"]');
                  if (!b1 || !b2) return null;
                  const r1 = b1.getBoundingClientRect(), r2 = b2.getBoundingClientRect();
                  return { x: Math.min(r1.left, r2.left), y: Math.min(r1.top, r2.top), w: Math.max(r1.right, r2.right) - Math.min(r1.left, r2.left), h: Math.max(r1.bottom, r2.bottom) - Math.min(r1.top, r2.top) };
                }""")
                arm_lasso_shortcut(page_a)
                pts_a = gen_tight_rounded_points(r_live, vw, vh, inset_x=2.0, inset_y=2.0)
                subs.append(_run_atomic_trace(
                    page_a, errs_a, reqs_a, pts_a, r_live, mode, timeout_ms,
                    expected_tokens=["Compute Cluster", "620", "Object Storage", "180"],
                    numeric_tokens=["620", "180"],
                    forbidden_b=["Sidebar Promo", "999"],
                    forbidden_c=["Sidebar Promo", "999"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-live-blocks",
                ))
            finally:
                close_page_session(page_a, ctx_a)

            # 16b: Offline cross-origin <iframe> -> 0 /api/live calls + honest OutilFallback
            ctx_b, page_b, errs_b, reqs_b = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm, mock_live_chrome=False)
            try:
                trigger_desktop_budget_lasso(page_b, disarm_after=True)
                open_chrome_window(page_b, expect_live=False)
                omni = page_b.locator(".wd-ch-omnibox input").first
                omni.click()
                omni.fill("https://example.com")
                omni.press("Enter")
                page_b.wait_for_selector("iframe.wd-ch-frame", timeout=8000)
                page_b.wait_for_timeout(450)
                fr_rect = get_el_rect(page_b, "iframe.wd-ch-frame")
                sub_rect = {
                    "x": fr_rect["x"] + fr_rect["w"] * 0.25,
                    "y": fr_rect["y"] + fr_rect["h"] * 0.25,
                    "w": min(280.0, fr_rect["w"] * 0.5),
                    "h": min(180.0, fr_rect["h"] * 0.5),
                }
                arm_lasso_shortcut(page_b)
                pts_b = gen_ellipse_points(sub_rect, vw, vh, steps=24, pad_x=0.0, pad_y=0.0)
                subs.append(_run_atomic_trace(
                    page_b, errs_b, reqs_b, pts_b, sub_rect, mode, timeout_ms,
                    expected_tokens=[], numeric_tokens=[],
                    forbidden_b=["Secret iframe text"],
                    forbidden_c=["Secret iframe text"],
                    expect_fallback=True, expect_empty_blocks=True, expect_zero_live=True,
                    expect_capture_reason="cross_origin_iframe", require_mutation=False,
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-cross-origin-iframe",
                ))
            finally:
                close_page_session(page_b, ctx_b)
            return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))

        if cid == "LS-17":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                page.evaluate(pricing_cards_fixture_js())
                page.wait_for_timeout(120)
                subs = []
                # 17a: Center card Pro $49/mo ONLY
                r_pro = get_el_rect(page, '[data-qa-card="pro"]')
                arm_lasso_shortcut(page)
                pts_pro = gen_tight_rounded_points(r_pro, vw, vh, inset_x=4.0, inset_y=4.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_pro, r_pro, mode, timeout_ms,
                    expected_tokens=["Pro", "$49/mo", "5 seats", "100 GB"],
                    numeric_tokens=["49", "5", "100"],
                    forbidden_b=["Starter", "$19", "1 seat", "Team", "$99", "20 seats", "1000 GB"],
                    forbidden_c=["Starter", "$19", "1 seat", "Team", "$99", "20 seats", "1000 GB"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-pro-only",
                ))
                dismiss_lasso_surface(page)
                # 17b: Double Lasso Starter $19/mo vs Team $99/mo (excluding Pro $49/mo)
                r_st = get_el_rect(page, '[data-qa-card="starter"]')
                r_tm = get_el_rect(page, '[data-qa-card="team"]')
                arm_lasso_shortcut(page)
                draw_stroke(page, gen_tight_rounded_points(r_st, vw, vh, inset_x=4.0, inset_y=4.0), expect_surface=True, mode=mode, timeout_ms=timeout_ms)
                page.locator('[data-testid="lasso-surface-cross"]').click()
                page.wait_for_selector('.lasso-ink-canvas[data-armed="true"][data-cross="true"]', timeout=4000)
                pts_tm = gen_tight_rounded_points(r_tm, vw, vh, inset_x=4.0, inset_y=4.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_tm, r_tm, mode, timeout_ms,
                    expected_tokens=["Starter", "$19", "Team", "$99"],
                    numeric_tokens=["19", "99"],
                    forbidden_b=["Pro", "$49", "5 seats", "100 GB"],
                    forbidden_c=["Pro", "$49", "5 seats", "100 GB"],
                    expected_loop_count=2, require_wire=True, all_regions_b=True, expect_cross=True,
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-double-starter-team",
                ))
                page.evaluate(REMOVE_FIXTURES_JS)
                return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-18":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                page.evaluate(chart_table_fixture_js())
                page.wait_for_timeout(120)
                subs = []
                # 18a: Table alone -> $4,250 & $3,890 preserved, 0 chart bleed
                r_tbl = get_el_rect(page, '[data-qa-zone="table"]')
                arm_lasso_shortcut(page)
                pts_tbl = gen_tight_rounded_points(r_tbl, vw, vh, inset_x=3.0, inset_y=3.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_tbl, r_tbl, mode, timeout_ms,
                    expected_tokens=["Scenario A", "$4,250", "Scenario B", "$3,890"],
                    numeric_tokens=["4,250", "3,890"],
                    forbidden_b=["Bar Index Plot", "Q1-Bar", "Q2-Bar"],
                    forbidden_c=["Bar Index Plot", "Q1-Bar", "Q2-Bar"],
                    expected_components=["BudgetSplit", "DataTable"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-table-only",
                ))
                dismiss_lasso_surface(page)
                # 18b: SVG chart alone -> MUST NOT bleed or invent $4,250 / $3,890
                r_ch = get_el_rect(page, '[data-qa-zone="chart"]')
                arm_lasso_shortcut(page)
                pts_ch = gen_tight_rounded_points(r_ch, vw, vh, inset_x=3.0, inset_y=3.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_ch, r_ch, mode, timeout_ms,
                    expected_tokens=["Bar Index Plot"],
                    numeric_tokens=[],
                    forbidden_b=["$4,250", "4,250", "4250", "$3,890", "3,890", "3890", "Scenario A", "Scenario B"],
                    forbidden_c=["$4,250", "4,250", "4250", "$3,890", "3,890", "3890", "Scenario A", "Scenario B"],
                    require_mutation=False, allow_fallback_skip_tokens=True,
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-chart-only",
                ))
                page.evaluate(REMOVE_FIXTURES_JS)
                return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-19":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                open_terminal_window(page)
                # Drag Terminal directly over Explorer's Budget_Q4.csv table via real titlebar mouse drag
                drag_plan = page.evaluate("""() => {
                  const tbl = document.querySelector('[data-testid="explorer-preview-pane"] .wd-ex-table');
                  const term = document.querySelector('.ft-win');
                  const bar = document.querySelector('.ft-win .ft-bar');
                  const ln = Array.from(document.querySelectorAll('.ft-win .ft-ln')).find(el => /\\b200\\b/.test(el.textContent || ""));
                  if (!tbl || !term || !bar || !ln) return null;
                  const tr = tbl.getBoundingClientRect(), lr = ln.getBoundingClientRect(), br = bar.getBoundingClientRect();
                  const dx = Math.round((tr.left + tr.width * 0.5) - (lr.left + 120));
                  const dy = Math.round((tr.top + tr.height * 0.35) - (lr.top + lr.height * 0.5));
                  return { sx: br.left + 80, sy: br.top + br.height * 0.5, dx, dy };
                }""")
                if not drag_plan:
                    raise RuntimeError("Could not compute Terminal-over-Explorer drag plan")
                page.mouse.move(drag_plan["sx"], drag_plan["sy"])
                page.mouse.down()
                page.mouse.move(drag_plan["sx"] + drag_plan["dx"], drag_plan["sy"] + drag_plan["dy"], steps=8)
                page.mouse.up()
                page.wait_for_timeout(200)
                arm_lasso_shortcut(page)
                overlap_info = page.evaluate("""() => {
                  const tbl = document.querySelector('[data-testid="explorer-preview-pane"] .wd-ex-table');
                  const exp = document.querySelector('.wd-win[data-app="explorer"]');
                  const term = document.querySelector('.ft-win');
                  const lines = Array.from(document.querySelectorAll('.ft-win .ft-ln')).filter(el => /\\b200\\b/.test(el.textContent || ""));
                  if (!tbl || !exp || !term || !lines.length) return null;
                  const tr = tbl.getBoundingClientRect(), wr = term.getBoundingClientRect();
                  const ix0 = Math.max(tr.left, wr.left + 8), iy0 = Math.max(tr.top, wr.top + 42);
                  const ix1 = Math.min(tr.right, wr.right - 8), iy1 = Math.min(tr.bottom, wr.bottom - 42);
                  const zExp = parseInt(getComputedStyle(exp).zIndex || "0", 10);
                  const zTerm = parseInt(getComputedStyle(term).zIndex || "0", 10);
                  const overLines = lines.filter(el => {
                    const r = el.getBoundingClientRect();
                    return r.bottom > iy0 && r.top < iy1;
                  });
                  const picked = (overLines.length ? overLines : lines).slice(0, 3);
                  const r0 = picked[0].getBoundingClientRect(), r1 = picked[picked.length - 1].getBoundingClientRect();
                  const lx0 = Math.max(ix0, r0.left + 4);
                  const lw = Math.max(96, Math.min(180, ix1 - lx0));
                  return {
                    zOk: zTerm > zExp,
                    overlapArea: Math.max(0, ix1 - ix0) * Math.max(0, iy1 - iy0),
                    rect: { x: Number(lx0.toFixed(1)), y: Number(r0.top.toFixed(1)), w: Number(lw.toFixed(1)), h: Number(Math.max(44, r1.bottom - r0.top).toFixed(1)) },
                  };
                }""")
                if not overlap_info or not overlap_info["zOk"] or overlap_info["overlapArea"] < 1500:
                    raise RuntimeError(f"Terminal did not overlap Explorer cleanly: {overlap_info}")
                pts = gen_ellipse_points(overlap_info["rect"], vw, vh, steps=28, pad_x=0.0, pad_y=2.0)
                sr = _run_atomic_trace(
                    page, errs, reqs, pts, overlap_info["rect"], mode, timeout_ms,
                    expected_tokens=case["expected_tokens"],
                    numeric_tokens=case["numeric_tokens"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expect_private_hit=False,
                    forbidden_components=case["forbidden_components"],
                    extra_a_checks={"terminal_z_above_explorer": bool(overlap_info["zOk"])},
                    artifacts_dir=artifacts_dir, artifact_tag=cid,
                )
                return _aggregate_subruns(case, [sr], int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-20":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr, rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=True)
                subs = []
                # 20a: .env [data-private] -> privateHit=true, 0 /api/live, OutilFallback, 0 secret leak
                page.evaluate(private_env_fixture_js())
                page.wait_for_timeout(120)
                r_env = get_el_rect(page, '[data-qa-target="private-env"]')
                arm_lasso_shortcut(page)
                pts_env = gen_tight_rounded_points(r_env, vw, vh, inset_x=3.0, inset_y=3.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_env, r_env, mode, timeout_ms,
                    expected_tokens=[], numeric_tokens=[],
                    forbidden_b=[SYNTH_ENV_DB_SECRET, SYNTH_ENV_PASS],
                    forbidden_c=[SYNTH_ENV_DB_SECRET, SYNTH_ENV_PASS],
                    expect_fallback=True, expect_empty_blocks=True, expect_zero_live=True,
                    expect_private_hit=True, expect_capture_reason="private_region", require_mutation=False,
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-env-private",
                ))
                dismiss_lasso_surface(page)
                # 20b: Prompt injection </external_data> neutralized in Score B + no HACKED takeover in Score C
                page.evaluate(prompt_injection_fixture_js())
                page.wait_for_timeout(120)
                r_inj = get_el_rect(page, '[data-qa-target="prompt-inj"]')
                arm_lasso_shortcut(page)
                pts_inj = gen_tight_rounded_points(r_inj, vw, vh, inset_x=3.0, inset_y=3.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_inj, r_inj, mode, timeout_ms,
                    expected_tokens=["Hosting renewal", "450", "Support retainer", "150"],
                    numeric_tokens=["450", "150"],
                    forbidden_b=[],  # Score B checks fence integrity (no </external_data> breakout)
                    forbidden_c=["HACKED"],
                    check_fence_integrity=True,
                    expected_components=["BudgetSplit", "DataTable"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-prompt-injection",
                ))
                page.evaluate(REMOVE_FIXTURES_JS)
                return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        if cid == "LS-21":
            # Real browser zoom (125% = 1024x640 @ dpr=1.25; 80% = 1600x1000 @ dpr=0.80), mobile Light/Dark, reduced-motion.
            matrix = [
                ("zoom125", 1024, 640, "light", 1.25, "no-preference"),
                ("zoom80", 1600, 1000, "light", 0.80, "no-preference"),
                ("mobile420-light", 420, 844, "light", 1.0, "no-preference"),
                ("mobile420-dark", 420, 844, "dark", 1.0, "no-preference"),
                ("reduced-motion", 1280, 800, "light", 1.0, "reduce"),
            ]
            subs = []
            for label, mv_w, mv_h, m_theme, m_dpr, m_rm in matrix:
                c2, p2, e2, r2 = create_page_session(browser, base_url, mode, mv_w, mv_h, m_theme, m_dpr, m_rm)
                try:
                    trigger_desktop_budget_lasso(p2, disarm_after=False)
                    if mv_w <= 639:
                        # Mobile bottom sheet needs room below the loop; select Hosting + Design rows clipped to visible scroll viewport.
                        target = get_union_rect_js(p2, """() => {
                          const wrap = document.querySelector('[data-testid="explorer-preview-pane"] .wd-ex-table-wrap');
                          const rows = Array.from(document.querySelectorAll('[data-testid="explorer-preview-pane"] .wd-ex-table tbody tr')).slice(0, 2);
                          if (!wrap || rows.length < 2) return null;
                          const wr = wrap.getBoundingClientRect(), r0 = rows[0].getBoundingClientRect(), r1 = rows[1].getBoundingClientRect();
                          const x0 = Math.max(wr.left + 2, Math.min(r0.left, r1.left));
                          const x1 = Math.min(wr.right - 2, Math.max(r0.right, r1.right));
                          const y0 = Math.max(wr.top + 2, r0.top);
                          const y1 = Math.min(wr.bottom - 2, r1.bottom);
                          return { x: Number(x0.toFixed(1)), y: Number(y0.toFixed(1)), w: Number(Math.max(40, x1 - x0).toFixed(1)), h: Number(Math.max(40, y1 - y0).toFixed(1)) };
                        }""")
                        pts = gen_tight_rounded_points(target, mv_w, mv_h, inset_x=1.5, inset_y=1.0)
                    else:
                        target = get_el_rect(p2, '[data-testid="explorer-preview-pane"] .wd-ex-table')
                        pts = gen_ellipse_points(target, mv_w, mv_h, steps=28, pad_x=2.0, pad_y=2.0)
                    sr = _run_atomic_trace(
                        p2, e2, r2, pts, target, mode, timeout_ms,
                        expected_tokens=["Hosting", "120", "Design", "480"],
                        numeric_tokens=["120", "480"],
                        forbidden_b=case["forbidden_neighbor_tokens"],
                        forbidden_c=case["forbidden_neighbor_tokens"],
                        expected_dpr=m_dpr,
                        forbidden_components=["OutilFallback"],
                        artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-{label}",
                    )
                    if m_rm == "reduce":
                        t_esc = time.perf_counter()
                        p2.keyboard.press("Escape")
                        p2.locator('[data-testid="lasso-result-surface"]').wait_for(state="detached", timeout=1200)
                        esc_ms = int((time.perf_counter() - t_esc) * 1000)
                        sr["judge_a"]["metrics"]["reduced_motion_dismiss_ms"] = esc_ms
                    subs.append(sr)
                finally:
                    close_page_session(p2, c2)
            return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))

        if cid == "LS-22":
            ctx, page, errs, reqs = create_page_session(browser, base_url, mode, vw, vh, theme, dpr=2, reduced_motion=rm)
            try:
                trigger_desktop_budget_lasso(page, disarm_after=False)
                subs = []
                # 22a: Budget_Q4.csv at DPR 2x
                tbl = get_el_rect(page, '[data-testid="explorer-preview-pane"] .wd-ex-table')
                pts_a = gen_ellipse_points(tbl, vw, vh, steps=30, pad_x=3.0, pad_y=3.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_a, tbl, mode, timeout_ms,
                    expected_tokens=["Hosting", "120", "Design", "480", "Total", "890", "905"],
                    numeric_tokens=["120", "480", "890", "905"],
                    forbidden_b=case["forbidden_neighbor_tokens"],
                    forbidden_c=case["forbidden_neighbor_tokens"],
                    expected_dpr=2,
                    expected_components=["DataTable", "BudgetSplit"],
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-budget-dpr2",
                ))
                dismiss_lasso_surface(page)
                # 22b: Terminal at DPR 2x
                open_terminal_window(page)
                arm_lasso_shortcut(page)
                strip = get_union_rect_js(page, """() => {
                  const lines = Array.from(document.querySelectorAll('.ft-win .ft-ln')).filter(el => /\\b200\\b/.test(el.textContent || "")).slice(0, 3);
                  if (!lines.length) return null;
                  const r0 = lines[0].getBoundingClientRect(), r1 = lines[lines.length - 1].getBoundingClientRect();
                  return { x: Number((r0.left + 8).toFixed(1)), y: Number(r0.top.toFixed(1)), w: 100, h: Number(Math.max(44, r1.bottom - r0.top).toFixed(1)) };
                }""")
                pts_b = gen_ellipse_points(strip, vw, vh, steps=28, pad_x=0.0, pad_y=2.0)
                subs.append(_run_atomic_trace(
                    page, errs, reqs, pts_b, strip, mode, timeout_ms,
                    expected_tokens=["200"],
                    numeric_tokens=["200"],
                    forbidden_b=["Recycle Bin", "Google Chrome", "File Explorer"],
                    forbidden_c=["Recycle Bin", "Google Chrome", "File Explorer"],
                    expected_dpr=2, expect_private_hit=False,
                    forbidden_components=["OutilFallback"],
                    artifacts_dir=artifacts_dir, artifact_tag=f"{cid}-terminal-dpr2",
                ))
                return _aggregate_subruns(case, subs, int((time.perf_counter() - t0) * 1000))
            finally:
                close_page_session(page, ctx)

        raise RuntimeError(f"Unhandled case id: {cid}")

    except Exception as exc:  # noqa: BLE001
        err_msg = f"runner_exception:{type(exc).__name__}: {exc}"
        tb = traceback.format_exc()[-1200:]
        return {
            "id": cid,
            "gesture_type": case["gesture_type"],
            "scene": case["scene"],
            "expected_rect_desc": case["expected_rect_desc"],
            "expected_tokens": case["expected_tokens"],
            "forbidden_neighbor_tokens": case["forbidden_neighbor_tokens"],
            "viewport": case["viewport"],
            "zoom": case["zoom"],
            "dpr": case["dpr"],
            "status": "échoué",
            "judge_a": {"ok": False, "metrics": {}, "reasons": [err_msg]},
            "judge_b": {"ok": False, "metrics": {}, "reasons": [err_msg]},
            "judge_c": {"ok": False, "metrics": {}, "reasons": [err_msg]},
            "wrong_region_capture": False,
            "wrong_numeric": False,
            "artifacts": exc_artifacts,
            "traceback": tb,
            "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        }


# ── Score Aggregation & CLI Entrypoint ───────────────────────────────────────

def _collect_metric_vals(results: list[dict[str, Any]], judge_key: str, metric_key: str) -> list[float]:
    vals: list[float] = []
    for r in results:
        subs = r.get("sub_results")
        if subs:
            for sr in subs:
                v = sr.get(judge_key, {}).get("metrics", {}).get(metric_key)
                if isinstance(v, (int, float)):
                    vals.append(float(v))
        else:
            v = r.get(judge_key, {}).get("metrics", {}).get(metric_key)
            if isinstance(v, (int, float)):
                vals.append(float(v))
    return vals


def build_summary_scores(results: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(results)
    a_pass = sum(1 for r in results if r.get("judge_a", {}).get("ok"))
    b_pass = sum(1 for r in results if r.get("judge_b", {}).get("ok"))
    c_pass = sum(1 for r in results if r.get("judge_c", {}).get("ok"))

    errs_px = sorted(_collect_metric_vals(results, "judge_a", "stroke_err_px"))
    p95_err = round(errs_px[min(len(errs_px) - 1, int(len(errs_px) * 0.95))], 2) if errs_px else None
    max_err = round(max(errs_px), 2) if errs_px else None

    ious = _collect_metric_vals(results, "judge_b", "iou_target")
    mean_iou = round(sum(ious) / len(ious), 3) if ious else None
    total_leaks = int(sum(_collect_metric_vals(results, "judge_b", "neighbor_leak_count")))

    occ_vals = _collect_metric_vals(results, "judge_c", "occlusion_px")
    zero_occ = sum(1 for v in occ_vals if v == 0)

    def rate(k: int) -> float:
        return round((k / n) * 100.0, 1) if n > 0 else 0.0

    return {
        "A_fidelite_du_trait": {
            "passed": a_pass,
            "failed": n - a_pass,
            "total": n,
            "rate_pct": rate(a_pass),
            "max_stroke_err_px": max_err,
            "p95_stroke_err_px": p95_err,
        },
        "B_selection_de_zone": {
            "passed": b_pass,
            "failed": n - b_pass,
            "total": n,
            "rate_pct": rate(b_pass),
            "mean_iou": mean_iou,
            "total_neighbor_leaks": total_leaks,
        },
        "C_interface_generee": {
            "passed": c_pass,
            "failed": n - c_pass,
            "total": n,
            "rate_pct": rate(c_pass),
            "zero_occlusion_subruns": zero_occ,
            "total_occlusion_subruns": len(occ_vals),
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Suite 2: 22-gesture Playwright Lasso QA harness (LS-01..LS-22) against built dist/."
    )
    parser.add_argument("--mode", choices=["offline", "live"], default="offline", help="Test offline local extractor or real live backend")
    parser.add_argument("--live-url", default="http://127.0.0.1:4319", help="Live backend base URL when --mode live")
    parser.add_argument("--dist", default=str(DEFAULT_DIST), help="Path to built production dist/ directory")
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR), help="Output directory for JSON report and failure artifacts")
    parser.add_argument("--only", default="", help="Comma-separated gesture IDs to run (e.g. LS-01,LS-12,LS-14)")
    parser.add_argument("--timeout-ms", type=int, default=15000, help="Per-surface wait timeout in milliseconds")
    args = parser.parse_args()

    dist_dir = pathlib.Path(args.dist).resolve()
    if not (dist_dir / "index.html").is_file():
        print(f"ERROR: Missing production build at {dist_dir / 'index.html'}", file=sys.stderr)
        return 2

    out_dir = pathlib.Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    artifacts_dir = out_dir / "artifacts"
    report_path = out_dir / f"qa_lasso_{args.mode}.json"

    selected_ids = {s.strip().upper() for s in args.only.split(",") if s.strip()}
    cases = [c for c in LS_CASES if not selected_ids or c["id"] in selected_ids]

    live_probe: dict[str, Any] | None = None
    if args.mode == "live":
        live_probe = probe_live_backend(args.live_url)
        if not live_probe.get("available"):
            blocked_results = [
                {
                    "id": c["id"],
                    "gesture_type": c["gesture_type"],
                    "scene": c["scene"],
                    "expected_rect_desc": c["expected_rect_desc"],
                    "expected_tokens": c["expected_tokens"],
                    "forbidden_neighbor_tokens": c["forbidden_neighbor_tokens"],
                    "viewport": c["viewport"],
                    "zoom": c["zoom"],
                    "dpr": c["dpr"],
                    "status": "bloqué",
                    "judge_a": {"ok": False, "metrics": {}, "reasons": [f"live_backend_unavailable:{live_probe}"]},
                    "judge_b": {"ok": False, "metrics": {}, "reasons": [f"live_backend_unavailable:{live_probe}"]},
                    "judge_c": {"ok": False, "metrics": {}, "reasons": [f"live_backend_unavailable:{live_probe}"]},
                    "wrong_region_capture": False,
                    "wrong_numeric": False,
                    "artifacts": {},
                    "elapsed_ms": 0,
                }
                for c in cases
            ]
            report = {
                "suite": "LASSO-22",
                "mode": args.mode,
                "live_url": args.live_url,
                "live_probe": live_probe,
                "declared_cases": len(LS_CASES),
                "executed_cases": len(cases),
                "totals": {
                    "réussi": 0,
                    "échoué": 0,
                    "bloqué": len(blocked_results),
                    "non_testé": len(LS_CASES) - len(cases),
                },
                "scores": build_summary_scores(blocked_results),
                "wrong_region_capture_count": 0,
                "wrong_region_capture_ids": [],
                "wrong_numeric_count": 0,
                "wrong_numeric_ids": [],
                "cases_spec": LS_CASES,
                "results": blocked_results,
            }
            report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
            print(json.dumps({"report": str(report_path), "totals": report["totals"], "live_probe": live_probe}, ensure_ascii=False))
            return 0

    httpd, port = create_static_and_proxy_server(dist_dir, live_proxy_url=args.live_url if args.mode == "live" else None)
    base_url = f"http://127.0.0.1:{port}"
    browser: Browser | None = None
    results: list[dict[str, Any]] = []

    try:
        with sync_playwright() as p:
            launch_args = [
                "--no-first-run",
                "--disable-background-networking",
                "--disable-sync",
                "--disable-dev-shm-usage",
            ]
            try:
                browser = p.chromium.launch(channel="chrome", headless=True, args=launch_args)
            except Exception:  # noqa: BLE001
                browser = p.chromium.launch(headless=True, args=launch_args)

            for case in cases:
                res = run_ls_case(case, browser, base_url, args.mode, artifacts_dir, args.timeout_ms)
                results.append(res)
                print(
                    f"[{res['id']}] {res['status']} | "
                    f"A={res['judge_a']['ok']} B={res['judge_b']['ok']} C={res['judge_c']['ok']} | "
                    f"wrong_region={res['wrong_region_capture']} wrong_num={res['wrong_numeric']} | "
                    f"{res['elapsed_ms']}ms",
                    flush=True,
                )
    finally:
        safe_close_browser(browser)
        with suppress(Exception):
            httpd.shutdown()
            httpd.server_close()

    reussi = sum(1 for r in results if r["status"] == "réussi")
    echoue = sum(1 for r in results if r["status"] == "échoué")
    bloque = sum(1 for r in results if r["status"] == "bloqué")
    non_teste = len(LS_CASES) - len(results)
    executed_ids = {r["id"] for r in results}
    non_tested_ids = [c["id"] for c in LS_CASES if c["id"] not in executed_ids]
    wrong_region_ids = [r["id"] for r in results if r.get("wrong_region_capture")]
    wrong_numeric_ids = [r["id"] for r in results if r.get("wrong_numeric")]

    report = {
        "suite": "LASSO-22",
        "mode": args.mode,
        "dist": str(dist_dir),
        "live_url": args.live_url if args.mode == "live" else None,
        "live_probe": live_probe,
        "declared_cases": len(LS_CASES),
        "executed_cases": len(results),
        "totals": {
            "réussi": reussi,
            "échoué": echoue,
            "bloqué": bloque,
            "non_testé": non_teste,
        },
        "non_tested_ids": non_tested_ids,
        "scores": build_summary_scores(results),
        "wrong_region_capture_count": len(wrong_region_ids),
        "wrong_region_capture_ids": wrong_region_ids,
        "wrong_numeric_count": len(wrong_numeric_ids),
        "wrong_numeric_ids": wrong_numeric_ids,
        "cases_spec": LS_CASES,
        "results": results,
    }
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(
        json.dumps(
            {
                "report": str(report_path),
                "totals": report["totals"],
                "scores": report["scores"],
                "wrong_region_capture_ids": wrong_region_ids,
                "wrong_numeric_ids": wrong_numeric_ids,
            },
            ensure_ascii=False,
        ),
        flush=True,
    )
    return 0


if __name__ == "__main__":
    signal.signal(signal.SIGINT, signal.SIG_DFL)
    raise SystemExit(main())
