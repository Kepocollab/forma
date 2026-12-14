#!/usr/bin/env python3
"""Zero-mock Pass 3 cockpit & Blank tools verifier over compiled `dist/`."""
from __future__ import annotations

import functools
import http.server
import json
import os
import shutil
import socketserver
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
DEFAULT_SHOTS = "/Users/jourdes/.gemini/antigravity/brain/b0b0c36f-9b84-47d7-8897-c65057846e13/shots"
SHOTS_DIR = Path(os.environ.get("FORMA_PASS3_SHOTS", DEFAULT_SHOTS))


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt: str, *args: object) -> None:
        return

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path != "/" and not (DIST / path.lstrip("/")).exists():
            self.path = "/index.html"
        super().do_GET()


def start_dist_server() -> tuple[socketserver.TCPServer, int, threading.Event]:
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(_QuietHandler, directory=str(DIST)))
    httpd.daemon_threads = True
    httpd.timeout = 0.2
    stop = threading.Event()
    def loop() -> None:
        while not stop.is_set():
            httpd.handle_request()
    threading.Thread(target=loop, daemon=True).start()
    return httpd, int(httpd.server_address[1]), stop


def settle(page: Page) -> None:
    page.evaluate("""async () => {
      const anims = typeof document.getAnimations === 'function' ? document.getAnimations() : [];
      const finite = anims.filter(a => a.playState !== 'paused' && Number.isFinite(a.effect?.getComputedTiming()?.endTime));
      await Promise.race([Promise.all(finite.map(a => a.finished.catch(() => undefined))), new Promise(r => setTimeout(r, 700))]);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }""")


def open_blank_tool(page: Page, test_id: str, assert_count: bool = False) -> None:
    if not page.get_by_test_id("forma-home-input").is_visible():
        page.get_by_test_id("space-home").click()
        page.get_by_test_id("forma-home-input").wait_for(state="visible", timeout=6000)
    page.get_by_test_id("open-blank-tools").click()
    if assert_count:
        items = page.locator('[data-testid="blank-tools"] [role="menuitem"]')
        items.first.wait_for(state="visible", timeout=4000)
        assert items.count() == 11, f"Expected 11 blank tools, got {items.count()}"
    page.get_by_test_id(test_id).click()
    page.locator("main article.forma-surface").wait_for(state="visible", timeout=8000)
    settle(page)


def verify_projection(page: Page) -> dict:
    open_blank_tool(page, "start-projection", assert_count=True)
    folds = {}
    for w, h in ((1440, 900), (1280, 800)):
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_function("(w) => window.innerWidth === w", arg=w, timeout=4000, polling="raf")
        settle(page)
        geo = page.evaluate("""() => {
          const vh = window.innerHeight, svg = document.querySelector('main article.forma-surface svg[role="slider"]'),
                slider = document.querySelector('main article input[type="range"]');
          if (!svg || !slider) return { ok: false, reason: 'missing chart svg or slider' };
          const cr = svg.getBoundingClientRect(), sr = slider.getBoundingClientRect();
          return { ok: cr.bottom <= vh && sr.top <= vh && sr.bottom <= vh && sr.left >= cr.right - 2,
                   vh, chartRight: Math.round(cr.right), chartBottom: Math.round(cr.bottom),
                   sliderLeft: Math.round(sr.left), sliderTop: Math.round(sr.top), sliderBottom: Math.round(sr.bottom) };
        }""")
        assert geo["ok"], f"Projection cockpit not side-by-side above fold at {w}x{h}: {geo}"
        folds[f"{w}x{h}"] = geo
    page.set_viewport_size({"width": 1440, "height": 900})
    page.wait_for_function("() => window.innerWidth === 1440", timeout=4000, polling="raf")
    settle(page)
    page.locator("[data-number-readout]").first.click()
    entry = page.locator('[data-measure-control] input[inputmode="decimal"], [data-measure-control] input[type="number"]').first
    entry.wait_for(state="visible", timeout=3000)
    entry.fill("750")
    entry.press("Enter")
    settle(page)
    assert "750" in page.locator("[data-number-readout]").first.inner_text(), "Inline slider edit did not update readout"
    page.screenshot(path=str(SHOTS_DIR / "e2e-04-projection-1440.png"), full_page=False)
    return folds


def verify_budget(page: Page) -> dict:
    open_blank_tool(page, "start-budget")
    slider = page.get_by_role("slider", name="Essentials")
    slider.fill("35")
    slider.dispatch_event("input")
    slider.dispatch_event("change")
    auto_btn = page.get_by_role("button", name="Auto-balance 100%")
    auto_btn.wait_for(state="visible", timeout=4000)
    auto_btn.click()
    page.wait_for_function("() => (document.querySelector('main article')?.innerText || '').includes('100% allocated')", timeout=4000)
    settle(page)
    page.screenshot(path=str(SHOTS_DIR / "e2e-06-budget-1440.png"), full_page=False)
    return {"auto_balanced_100": True}


def verify_matrix(page: Page) -> dict:
    open_blank_tool(page, "start-matrix")
    assert "#1" in page.locator('[data-candidate-id="a"]').inner_text(), "Expected #1 lead badge on Option A"
    for name, val in (("Speed", "100"), ("Impact", "0"), ("Clarity", "0")):
        sl = page.get_by_role("slider", name=name)
        sl.fill(val)
        sl.dispatch_event("input")
        sl.dispatch_event("change")
    page.wait_for_function("() => (document.querySelector('[data-candidate-id=\"b\"]')?.innerText || '').includes('#1')", timeout=4000)
    badge_after = page.locator('[data-candidate-id="b"]').inner_text().splitlines()[0]
    settle(page)
    page.screenshot(path=str(SHOTS_DIR / "e2e-05-matrix-1440.png"), full_page=False)
    return {"initial_lead": "a", "updated_lead": "b", "badge_after": badge_after}


def verify_worldmap(page: Page) -> dict:
    open_blank_tool(page, "start-map")
    page.get_by_test_id("place-map").wait_for(state="visible", timeout=6000)
    geo_before = page.locator(".forma-geo").inner_text()
    assert "4 / 4" in geo_before and "km" in geo_before, f"Expected 4 starter pins + Haversine km: {geo_before!r}"
    page.locator(".geo-edit input").fill("Berlin")
    page.locator('.geo-edit button[type="submit"]').click()
    page.wait_for_function("() => (document.querySelector('[data-testid=\"place-board\"]')?.textContent || '').includes('5 / 5')", timeout=6000)
    geo_after = page.locator(".forma-geo").inner_text()
    assert "km" in geo_after and geo_after != geo_before, f"Route distance did not update: {geo_after!r}"
    settle(page)
    page.screenshot(path=str(SHOTS_DIR / "e2e-13-worldmap-1440.png"), full_page=False)
    return {"pins": 5, "updated_km": True}


def verify_spatial(page: Page) -> dict:
    open_blank_tool(page, "start-room")
    summary = page.get_by_test_id("spatial-summary").inner_text()
    assert "m²" in summary, f"Missing room area pill: {summary!r}"
    page.locator(".fm-spatial-add input").fill("Lamp")
    page.get_by_test_id("spatial-add").click()
    page.wait_for_function("() => (document.querySelector('[data-testid=\"spatial-board\"]')?.innerText || '').includes('Lamp')", timeout=4000)
    settle(page)
    geom = page.evaluate("""() => {
      const board = document.querySelector('[data-testid="spatial-board"]'), dock = document.querySelector('.forma-capsule-pill, [data-testid="forma-liquid-capsule"]');
      const rulers = [...board.querySelectorAll('.fm-floor-width, .fm-floor-height, .fm-entry')], plots = [...board.querySelectorAll('.fm-plot')],
            chips = [...board.querySelectorAll('.fm-slot')];
      const overlap = rulers.filter(rEl => {
        const rr = rEl.getBoundingClientRect();
        return plots.some(pEl => {
          const pr = pEl.getBoundingClientRect();
          return Math.min(pr.right, rr.right) - Math.max(pr.left, rr.left) > 0.5 && Math.min(pr.bottom, rr.bottom) - Math.max(pr.top, rr.top) > 0.5;
        });
      }).map(el => (el.textContent || '').trim());
      const dr = dock ? dock.getBoundingClientRect() : null, vh = window.innerHeight;
      const chipBad = chips.filter(c => {
        const cr = c.getBoundingClientRect();
        const hitDock = dr && Math.min(cr.right, dr.right) - Math.max(cr.left, dr.left) > 0.5 && Math.min(cr.bottom, dr.bottom) - Math.max(cr.top, dr.top) > 0.5;
        return cr.bottom > vh + 1 || hitDock;
      }).map(c => (c.textContent || '').trim());
      return { overlap, chipBad, chipCount: chips.length, maxChipBottom: Math.round(Math.max(0, ...chips.map(c => c.getBoundingClientRect().bottom))), dockTop: dr ? Math.round(dr.top) : null };
    }""")
    assert geom["overlap"] == [] and geom["chipBad"] == [] and geom["chipCount"] >= 4, f"Spatial geometry failed: {geom}"
    page.screenshot(path=str(SHOTS_DIR / "e2e-08-spatial-1440.png"), full_page=False)
    return {"summary": summary, "added": "Lamp", "ruler_overlap_px": 0, "max_chip_bottom": geom["maxChipBottom"], "dock_top": geom["dockTop"]}


def verify_review(page: Page) -> dict:
    open_blank_tool(page, "start-review")
    centered = page.evaluate("""() => {
      const blk = document.querySelector('.forma-tool-block[data-tool-tranche="review"]'), bar = document.querySelector('.rd-progress-track');
      if (!blk || !bar) return { ok: false };
      const r = blk.getBoundingClientRect();
      return { ok: Math.abs(r.left - (window.innerWidth - r.right)) <= 4.0, delta: Math.abs(r.left - (window.innerWidth - r.right)) };
    }""")
    assert centered["ok"], f"ReviewDeck not centered or missing mastery bar: {centered}"
    flip = page.get_by_test_id("deck-flip")
    h1 = flip.bounding_box()["height"]
    page.get_by_test_id("deck-add").click()
    editor = page.locator("form.rd-editor")
    editor.wait_for(state="visible", timeout=3000)
    editor.get_by_role("button", name="Cancel").click()
    editor.wait_for(state="detached", timeout=3000)
    page.get_by_role("button", name="Previous card").click()
    settle(page)
    h2 = flip.bounding_box()["height"]
    flip.click()
    settle(page)
    h3 = flip.bounding_box()["height"]
    page.get_by_role("button", name="Next card").click()
    settle(page)
    h4 = flip.bounding_box()["height"]
    jump = round(max(abs(h2 - h1), abs(h3 - h1), abs(h4 - h1)), 2)
    assert jump <= 1.0, f"ReviewDeck stage height jumped: {h1} -> {h2} -> {h3} -> {h4}"
    page.screenshot(path=str(SHOTS_DIR / "e2e-07-reviewdeck-1440.png"), full_page=False)
    return {"height_jump_px": jump}


def verify_day(page: Page) -> dict:
    open_blank_tool(page, "start-day")
    for label in ("15m", "30m", "1h"):
        page.get_by_test_id(f"day-preset-{label}").wait_for(state="visible", timeout=4000)
    page.get_by_test_id("day-preset-15m").click()
    composer = page.locator(".dy-composer input").first
    composer.fill("Review Pass 3 screenshots")
    composer.press("Enter")
    page.wait_for_function("() => document.querySelector('[data-testid=\"forma-day-planner\"]')?.getAttribute('data-empty') === 'false'", timeout=4000)
    settle(page)
    cockpit = page.evaluate("""() => {
      const r = document.querySelector('[data-testid="forma-day-planner"]').getBoundingClientRect();
      return { ok: r.top >= 0 && r.bottom <= window.innerHeight + 2, height: Math.round(r.height), vh: window.innerHeight };
    }""")
    assert cockpit["ok"], f"Day cockpit overflows fold: {cockpit}"
    page.screenshot(path=str(SHOTS_DIR / "e2e-14-day-cockpit-1440.png"), full_page=False)
    return cockpit


def verify_ledger(page: Page) -> dict:
    open_blank_tool(page, "start-ledger")
    amt = page.get_by_test_id("ledger-manual-amount")
    amt.focus()
    focus = page.evaluate("""() => {
      const inp = document.querySelector('[data-testid="ledger-manual-amount"]'), wrap = inp?.closest('.fl-amount'),
            sel = document.querySelector('[data-testid="forma-ledger"] select[aria-label="Currency"]');
      if (!inp || !wrap || !sel) return { ok: false };
      const ist = getComputedStyle(inp), wst = getComputedStyle(wrap), ir = wrap.getBoundingClientRect(), sr = sel.getBoundingClientRect();
      return { ok: ist.boxShadow === 'none' && ist.outlineStyle === 'none' && wst.boxShadow !== 'none',
               innerBoxShadow: ist.boxShadow, outlineStyle: ist.outlineStyle,
               centerDeltaPx: Math.abs((sr.top + sr.height / 2) - (ir.top + ir.height / 2)) };
    }""")
    assert focus["ok"] and focus["centerDeltaPx"] <= 0.5, f"Ledger focus/select failed: {focus}"
    page.locator('[data-testid="forma-ledger"] select[aria-label="Currency"]').select_option("EUR")
    amt.fill("42.50")
    amt.press("Enter")
    page.wait_for_function("() => (document.querySelector('[data-testid=\"forma-ledger\"]')?.innerText || '').includes('42.50')", timeout=4000)
    settle(page)
    page.screenshot(path=str(SHOTS_DIR / "e2e-11-ledger-focus-1440.png"), full_page=False)
    return focus


def verify_themes_and_home(page: Page) -> dict:
    for expected in ("light", "dark"):
        page.get_by_test_id("space-more").click()
        if not page.get_by_test_id("toggle-theme").is_visible():
            page.get_by_test_id("space-settings").click()
        page.get_by_test_id("toggle-theme").click()
        page.wait_for_function("(exp) => document.documentElement.dataset.theme === exp", arg=expected, timeout=4000)
        page.keyboard.press("Escape")
        settle(page)
    page.get_by_test_id("space-home").click()
    page.get_by_test_id("forma-home-input").wait_for(state="visible", timeout=6000)
    settle(page)
    home = page.evaluate("""() => {
      const cards = [...document.querySelectorAll('[data-testid^="forma-home-recent-"]')];
      const livePreviews = document.querySelectorAll('[data-testid="home-live-preview"] .forma-surface').length;
      const titles = cards.map(c => parseFloat(getComputedStyle(c.querySelector('.fs-card-name') || c).fontSize));
      const readouts = [...document.querySelectorAll('.fs-card-fact strong')].map(el => parseFloat(getComputedStyle(el).fontSize));
      const fonts = [...new Set([...document.fonts].filter(f => f.status === 'loaded').map(f => f.family))];
      return { livePreviews, titleFontSpread: titles.length ? Math.max(...titles) - Math.min(...titles) : 0,
               readoutFontSpread: readouts.length ? Math.max(...readouts) - Math.min(...readouts) : 0,
               geistOnly: fonts.length > 0 && fonts.every(f => /geist/i.test(f)), fonts };
    }""")
    assert home["livePreviews"] >= 3 and home["titleFontSpread"] <= 1.0 and home["readoutFontSpread"] <= 1.0 and home["geistOnly"], f"Home check failed: {home}"
    page.screenshot(path=str(SHOTS_DIR / "e2e-09-myspaces-1440.png"), full_page=False)
    page.locator('[data-testid^="forma-home-recent-"]').first.click()
    page.locator("main article.forma-surface").wait_for(state="visible", timeout=6000)
    return home


def run() -> dict:
    assert (DIST / "assets").is_dir(), "dist/ missing — run npm run build first"
    SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_profile = tempfile.mkdtemp(prefix=f"forma-pass3-{os.getpid()}-", dir="/tmp")
    httpd, port, stop = start_dist_server()
    console_errors, page_errors, failed_requests = [], [], []
    try:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                tmp_profile, executable_path=CHROME_PATH, headless=True, viewport={"width": 1440, "height": 900},
                locale="en-US", args=["--no-first-run", "--disable-extensions"],
            )
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on("requestfailed", lambda req: failed_requests.append(f"{req.method} {req.url} ({req.failure})")
                    if req.url.startswith(f"http://127.0.0.1:{port}") and req.failure != "net::ERR_ABORTED" else None)
            page.goto(f"http://127.0.0.1:{port}/", wait_until="domcontentloaded")
            page.get_by_role("heading", name="What are you working out?").wait_for(timeout=10000)
            result = {
                "ok": True, "projection": verify_projection(page), "budget": verify_budget(page),
                "matrix": verify_matrix(page), "worldmap": verify_worldmap(page), "spatial": verify_spatial(page),
                "review": verify_review(page), "day": verify_day(page), "ledger": verify_ledger(page),
                "themes_and_home": verify_themes_and_home(page), "shots_dir": str(SHOTS_DIR),
                "console_errors": console_errors, "page_errors": page_errors, "failed_requests": failed_requests,
            }
            assert not console_errors and not page_errors and not failed_requests, result
            ctx.close()
        return result
    finally:
        stop.set()
        httpd.server_close()
        shutil.rmtree(tmp_profile, ignore_errors=True)


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))