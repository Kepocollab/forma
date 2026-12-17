#!/usr/bin/env python3
"""Headless gate for the native desktop shell ("Tester en réel" / Tauri webview UI).

Loads the transparent overlay entry (`/overlay.html`) in a real Chrome with a stubbed Tauri
bridge returning a pending launch payload, exercises the full desktop layer (twin-flame reveal,
dock, Chrome/Explorer/Terminal windows, Creations, Trait prompt streaming a live OpenUI tool,
theme switch, "Masquer" + relaunch), smoke-checks the normal app home, and writes screenshots
+ a JSON report.

Usage:
  python3 scripts/verify-native.py [url]
Env:
  FORMA_NATIVE_URL    default http://127.0.0.1:5179
  FORMA_NATIVE_SHOTS  default <tmp>/forma-native-shots
No personal data, no secrets; browser is always closed in finally.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import traceback
from pathlib import Path
from typing import Any, Dict, List

from playwright.sync_api import sync_playwright

URL = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get("FORMA_NATIVE_URL", "http://127.0.0.1:5179")).rstrip("/")
SHOTS = Path(os.environ.get("FORMA_NATIVE_SHOTS", os.path.join(tempfile.gettempdir(), "forma-native-shots")))
VIEWPORT = {"width": 1408, "height": 851}

NOTEBOOK_PROGRAM = "\n".join([
    '$notebook = ""',
    'nb = NotebookBoard("Préparation de réunion", "lined", '
    '["ORDRE DU JOUR", "[ ] Clarifier l’objectif principal", "[ ] Valider les prochaines étapes", "• Points à soulever"], '
    '$notebook, "fr")',
    "root = Surface([nb])",
])

READY_JS = """
(() => {
  window.__native = { invokes: [], regions: [] };
  window.__TAURI_INTERNALS__ = {
    invoke: async (cmd, args) => {
      window.__native.invokes.push(cmd);
      if (cmd === "set_hit_regions") { window.__native.regions = (args && args.regions) || []; return null; }
      if (cmd === "overlay_ready") return { theme: "dark", lang: "fr" };
      return null;
    },
  };
})();
"""


def sse_body(code: str) -> str:
    frames = []
    step = max(1, len(code) // 3)
    for i in range(0, len(code), step):
        frames.append("event: delta\ndata: " + json.dumps({"delta": code[i:i + step]}, ensure_ascii=False) + "\n\n")
    frames.append('event: done\ndata: {"ok":true}\n\n')
    return "".join(frames)


def route_engine(route: Any) -> None:
    request = route.request
    headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "content-type",
        "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    }
    if request.method == "OPTIONS":
        route.fulfill(status=204, headers=headers, body="")
        return
    if request.url.endswith("/api/live/status"):
        body = {
            "ok": True, "available": True, "provider": "openui-gateway", "model": "mock-stream",
            "models": ["mock-stream"], "source": "session",
            "supportsApprovedVariant": True, "supportsApprovedField": True, "supportsApprovedEdit": True,
            "supportsCreationRevision": True,
        }
        route.fulfill(status=200, headers={**headers, "Content-Type": "application/json"}, body=json.dumps(body))
        return
    if request.url.endswith("/api/live"):
        body = request.post_data or ""
        if "SILENT action router" in body:
            reply = sse_body("[OPEN:notebook]")
        else:
            reply = sse_body(NOTEBOOK_PROGRAM)
        route.fulfill(status=200, headers={**headers, "Content-Type": "text/event-stream"}, body=reply)
        return
    route.fulfill(status=200, headers={**headers, "Content-Type": "application/json"}, body='{"ok":true}')


def rect_in_regions(regions: List[List[float]], box: Dict[str, float]) -> bool:
    """Every sampled point (centre + inset corners) of the element must be in a hit region."""
    x0, y0, w, h = box["x"], box["y"], box["width"], box["height"]
    points = [
        (x0 + w / 2, y0 + h / 2),
        (x0 + w * 0.15, y0 + h * 0.15),
        (x0 + w * 0.85, y0 + h * 0.15),
        (x0 + w * 0.15, y0 + h * 0.85),
        (x0 + w * 0.85, y0 + h * 0.85),
    ]
    for px, py in points:
        if not any(r[0] - 2 <= px <= r[2] + 2 and r[1] - 2 <= py <= r[3] + 2 for r in regions):
            return False
    return True


def collect_errors(page: Any, errors: List[str]) -> None:
    def on_console(msg: Any) -> None:
        if msg.type != "error":
            return
        text = msg.text or ""
        if "ws-chrome" in text or "WebSocket connection" in text:
            return  # optional live-Chrome bridge is offline by design
        errors.append(f"console: {text[:240]}")

    def on_page_error(err: Any) -> None:
        errors.append(f"pageerror: {str(err)[:240]}")

    page.on("console", on_console)
    page.on("pageerror", on_page_error)


def main() -> int:
    SHOTS.mkdir(parents=True, exist_ok=True)
    report: Dict[str, Any] = {"url": URL, "shots": str(SHOTS), "checks": {}}
    errors: List[str] = []
    failed: List[str] = []

    def check(name: str, condition: bool, detail: Any = None) -> None:
        report["checks"][name] = {"ok": bool(condition), "detail": detail}
        if not condition:
            failed.append(name)

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="chrome", headless=True)
            try:
                run_checks(browser, check, errors, report)
            finally:
                browser.close()
    except Exception as exc:  # noqa: BLE001
        check("script_completed", False, f"{type(exc).__name__}: {exc}")
        report["traceback"] = traceback.format_exc()[-2000:]

    report["ok"] = len(failed) == 0
    report["failed"] = failed
    report["errors"] = errors
    print("NATIVE_REPORT: " + json.dumps(report, ensure_ascii=False))
    print("NATIVE_VERIFY_PASS" if report["ok"] else "NATIVE_VERIFY_FAIL")
    return 0 if report["ok"] else 1


def run_checks(browser: Any, check: Any, errors: List[str], report: Dict[str, Any]) -> None:
    context = browser.new_context(viewport=VIEWPORT, reduced_motion="no-preference")
    context.route("http://127.0.0.1:4319/**", route_engine)
    page = context.new_page()
    collect_errors(page, errors)
    page.add_init_script(READY_JS)
    page.goto(f"{URL}/overlay.html", wait_until="domcontentloaded", timeout=30000)

    # 0. Best-effort capture of the twin-flame burn mid-reveal (never fails the gate).
    try:
        page.wait_for_selector('[data-testid="native-curtain"]', timeout=2500)
        page.wait_for_function("(() => { const c = document.querySelector('canvas[data-testid=\"desktop-burn\"]'); return c && c.style.display === 'block' && c.width > 1; })()", timeout=2500)
        page.wait_for_timeout(260)
        page.screenshot(path=str(SHOTS / "native_00_burn.png"))
        report["burn_canvas"] = True
    except Exception:  # noqa: BLE001
        report["burn_canvas"] = False

    # 1. Twin-flame reveal → real desktop layer.
    page.wait_for_selector('[data-testid="native-desktop-stage"]', timeout=12000)
    page.wait_for_selector('[data-testid="desktop-companion-orb"]', timeout=4000)
    page.wait_for_timeout(700)
    page.screenshot(path=str(SHOTS / "native_01_open_dark.png"))
    shell = page.evaluate("""() => ({
      shell: document.documentElement.dataset.shell,
      theme: document.documentElement.dataset.theme,
      bg: getComputedStyle(document.documentElement).backgroundColor,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      stageBg: getComputedStyle(document.querySelector('.wd-stage')).backgroundColor,
    })""")
    check("transparent_root", shell["shell"] == "native" and shell["bg"] in ("rgba(0, 0, 0, 0)", "transparent")
          and shell["bodyBg"] in ("rgba(0, 0, 0, 0)", "transparent"), shell)
    check("stage_transparent", shell["stageBg"] in ("rgba(0, 0, 0, 0)", "transparent"), shell["stageBg"])
    check("launch_payload_theme_dark", shell["theme"] == "dark", shell["theme"])
    check("desktop_layer_mounted", page.locator('[data-testid="native-desktop-stage"]').count() == 1)

    # 2. Dock launcher pill + Trait orb + published hit regions.
    handle = page.locator('[data-testid="native-dock-handle"]')
    hbox = handle.bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    orb_box = page.locator('[data-testid="desktop-companion-orb"]').first.bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    regions = page.evaluate("window.__native.regions")
    check("hit_regions_dock", rect_in_regions(regions, hbox), {"box": hbox, "regions": len(regions)})
    check("hit_regions_orb", rect_in_regions(regions, orb_box), {"box": orb_box, "regions": regions})

    # 2b. Trait right-click size pill is clickable over the real desktop and zoom stays in-frame.
    orb = page.locator('[data-testid="desktop-companion-orb"]').first
    orb.click(button="right", position={"x": 30, "y": 30})
    page.wait_for_selector(".av-size", timeout=3000)
    page.wait_for_timeout(300)
    size_box = page.locator(".av-size").bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    regions = page.evaluate("window.__native.regions")
    check("hit_regions_avatar_size", rect_in_regions(regions, size_box), {"box": size_box, "regions": regions})
    page.locator('[data-testid="avatar-grow"]').click()
    page.wait_for_timeout(900)
    page.locator('[data-testid="avatar-grow"]').click()
    page.wait_for_timeout(1300)
    zoom_max = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--trait-zoom').trim()")
    center = page.evaluate("""() => { const r = document.querySelector('[data-testid="desktop-companion-orb"] .trait-body').getBoundingClientRect(); return { x: r.x, y: r.y }; }""")
    extent = 60 * 1.395 * 1.45
    in_frame = (center["x"] - extent >= -1 and center["y"] - extent >= -1
                and center["x"] + extent <= VIEWPORT["width"] + 1 and center["y"] + extent <= VIEWPORT["height"] + 1)
    check("avatar_size_grows_and_fits", zoom_max == "1.45" and in_frame, {"zoom": zoom_max, "center": center})
    page.screenshot(path=str(SHOTS / "native_02b_avatar_max.png"))
    page.locator('[data-testid="avatar-shrink"]').click()
    page.wait_for_timeout(700)
    page.locator('[data-testid="avatar-shrink"]').click()
    page.wait_for_timeout(1100)
    zoom_back = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--trait-zoom').trim()")
    check("avatar_size_shrinks_back", zoom_back == "1", zoom_back)
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)

    # Drag Trait to the far right: the drawn avatar must stay fully inside the viewport.
    obox = orb.bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    page.mouse.move(obox["x"] + obox["width"] / 2, obox["y"] + obox["height"] / 2)
    page.mouse.down()
    page.wait_for_timeout(320)
    page.mouse.move(VIEWPORT["width"] - 4, 430, steps=8)
    page.mouse.up()
    page.wait_for_timeout(900)
    dragged_center = page.evaluate("""() => { const r = document.querySelector('[data-testid="desktop-companion-orb"] .trait-body').getBoundingClientRect(); return { x: r.x, y: r.y }; }""")
    extent = 60 * 1.395
    inside = (dragged_center["x"] - extent >= -1 and dragged_center["y"] - extent >= -1
              and dragged_center["x"] + extent <= VIEWPORT["width"] + 1 and dragged_center["y"] + extent <= VIEWPORT["height"] + 1)
    check("avatar_drag_stays_in_frame", inside, dragged_center)
    handle.click()
    page.wait_for_selector(".ns-pop")
    page.wait_for_timeout(250)
    items = page.locator(".ns-item").all_inner_texts()
    check("dock_items", all(any(label in t for t in items) for label in ["Créations", "Explorateur", "Chrome", "Terminal", "Masquer"]), items)
    page.screenshot(path=str(SHOTS / "native_02_dock_dark.png"))

    # 3. Chrome window opens on the real desktop and is interactive.
    page.locator(".ns-item", has_text="Chrome").click()
    page.wait_for_selector('.wd-win[data-app="chrome"]', timeout=5000)
    page.wait_for_timeout(450)
    win_box = page.locator('.wd-win[data-app="chrome"]').bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    regions = page.evaluate("window.__native.regions")
    check("hit_regions_chrome", rect_in_regions(regions, win_box), win_box)
    page.screenshot(path=str(SHOTS / "native_03_chrome_dark.png"))
    page.locator('.wd-win[data-app="chrome"] button[aria-label="Fermer"]').click()
    page.wait_for_timeout(500)

    # 4. Explorer + Terminal (universal read provider attached).
    handle.click()
    page.wait_for_selector(".ns-pop")
    page.locator(".ns-item", has_text="Explorateur").click()
    page.wait_for_selector('.wd-win[data-app="explorer"]', timeout=5000)
    page.wait_for_timeout(350)
    check("explorer_window", page.locator('.wd-win[data-app="explorer"]').count() == 1)
    page.locator('.wd-win[data-app="explorer"] button[aria-label="Fermer"]').click()
    page.wait_for_timeout(450)

    handle.click()
    page.wait_for_selector(".ns-pop")
    page.locator(".ns-item", has_text="Terminal").click()
    page.wait_for_selector('[data-testid="desktop-terminal"]', timeout=5000)
    term_input = page.locator('[data-testid="terminal-input"]')
    term_input.fill("help")
    term_input.press("Enter")
    page.wait_for_timeout(250)
    term_lines = page.locator(".ft-ln").all_inner_texts()
    check("terminal_readable", any("help" in line and "cat <file>" in line for line in term_lines), len(term_lines))
    check("terminal_linkable", page.locator('.ft-win[data-link-window="terminal"]').count() == 1)
    page.screenshot(path=str(SHOTS / "native_04_terminal_dark.png"))

    # 5. Creations folder from the dock (must be clickable over the real desktop).
    handle.click()
    page.wait_for_selector(".ns-pop")
    page.locator(".ns-item", has_text="Créations").click()
    page.wait_for_selector(".sf-modal-panel", timeout=4000)
    page.wait_for_timeout(350)
    modal_box = page.locator(".sf-modal-panel").bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    regions = page.evaluate("window.__native.regions")
    check("creations_modal", True)
    check("hit_regions_creations", rect_in_regions(regions, modal_box), {"box": modal_box, "regions": regions})
    page.screenshot(path=str(SHOTS / "native_04b_creations_dark.png"))
    page.keyboard.press("Escape")
    page.wait_for_function("(() => { const el = document.querySelector('.sf-modal-panel'); return !el || el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden'; })()", timeout=3000)

    # 6. Trait prompt → streamed OpenUI tool drawn on the real desktop.
    hit_box = page.evaluate("""() => { const r = document.querySelector('[data-testid="desktop-companion-orb"] .trait-hit').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }""")
    page.mouse.click(hit_box["x"] + hit_box["w"] / 2, hit_box["y"] + hit_box["h"] / 2)
    page.wait_for_selector(".wd-desktop-chat-slot textarea", timeout=4000)
    textarea = page.locator(".wd-desktop-chat-slot textarea")
    check("trait_chat_open", textarea.is_visible())
    page.wait_for_timeout(250)
    chat_box = textarea.bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    regions = page.evaluate("window.__native.regions")
    check("hit_regions_chat", rect_in_regions(regions, chat_box), {"box": chat_box, "regions": regions})
    textarea.fill("Prépare mes notes de réunion")
    textarea.press("Enter")
    page.wait_for_selector(".nb-board-box", timeout=8000)
    page.wait_for_timeout(3600)
    nb_box = page.locator(".nb-board-box").bounding_box() or {"x": 114, "y": 64, "width": 0, "height": 0}
    regions = page.evaluate("window.__native.regions")
    check("notebook_rendered", page.locator(".nb-board-box").count() == 1)
    check("hit_regions_notebook", rect_in_regions(regions, nb_box), nb_box)
    page.screenshot(path=str(SHOTS / "native_05_notebook_dark.png"))

    # 7. Theme toggle through the dock.
    handle.click()
    page.wait_for_selector(".ns-pop")
    page.locator(".ns-item", has_text="Clair").click()
    page.wait_for_timeout(350)
    check("theme_toggle_light", page.evaluate("document.documentElement.dataset.theme") == "light")
    page.screenshot(path=str(SHOTS / "native_06_notebook_light.png"))

    # 8. "Masquer" hides the OS window, unmounts the desktop layer and drops hit regions.
    handle.click()
    page.wait_for_selector(".ns-pop")
    page.locator('[data-testid="native-dock-hide"]').click()
    page.wait_for_timeout(400)
    hidden = page.evaluate("""() => ({
      invokes: window.__native.invokes.slice(-8),
      regions: window.__native.regions,
      curtain: !!document.querySelector('[data-testid="native-curtain"]'),
      stage: !!document.querySelector('[data-testid="native-desktop-stage"]'),
    })""")
    check("hide_overlay_invoked", "hide_overlay" in hidden["invokes"], hidden["invokes"])
    check("hidden_unmounts_stage", hidden["curtain"] and not hidden["stage"], {"curtain": hidden["curtain"], "stage": hidden["stage"]})
    check("hidden_clears_regions", hidden["regions"] == [], hidden["regions"])

    # 9. Relaunch from the web bridge replays the twin-flame reveal in light mode.
    page.evaluate("window.dispatchEvent(new CustomEvent('forma-launch', { detail: { theme: 'light', lang: 'fr', source: 'bridge' } }))")
    page.wait_for_selector('[data-testid="native-desktop-stage"]', timeout=8000)
    page.wait_for_timeout(600)
    check("relaunch_reveals", page.locator('[data-testid="native-desktop-stage"]').count() == 1
          and page.evaluate("document.documentElement.dataset.theme") == "light")
    page.screenshot(path=str(SHOTS / "native_07_relaunch_light.png"))

    # 9b. A launch payload arriving while open still runs its prompt on the fresh desktop.
    page.evaluate("window.dispatchEvent(new CustomEvent('forma-launch', { detail: { prompt: 'Prépare mes notes de réunion', lang: 'fr' } }))")
    page.wait_for_selector(".nb-board-box", timeout=8000)
    check("launch_prompt_while_open", page.locator(".nb-board-box").count() >= 1)
    page.wait_for_timeout(2800)
    page.screenshot(path=str(SHOTS / "native_08_prompt_while_open.png"))

    # 9c. Red-team UI edge cases: launch spam, dock keyboard/blur, hide during reveal.
    page.evaluate("""() => {
      const ev = (d) => window.dispatchEvent(new CustomEvent('forma-launch', { detail: d }));
      ev({ theme: 'dark', lang: 'fr', prompt: 'x'.repeat(5000) });
      ev({ theme: 'nope', lang: 'de', prompt: 42 });
      ev(null); ev(undefined); ev('str'); ev([1, 2, 3]);
      ev({ theme: 'light', lang: 'fr' });
    }""")
    page.wait_for_timeout(900)
    fire_display = page.evaluate("(() => { const c = document.querySelector('canvas[data-testid=desktop-burn]'); return c ? c.style.display : null; })()")
    check("launch_spam_stays_open", page.locator('[data-testid="native-curtain"]').count() == 0
          and page.locator('[data-testid="native-desktop-stage"]').count() == 1
          and page.evaluate("document.documentElement.dataset.theme") == "light"
          and fire_display in (None, "none"), {"fire": fire_display})
    handle = page.locator('[data-testid="native-dock-handle"]')
    handle.click()
    page.wait_for_selector(".ns-pop")
    page.keyboard.press("ArrowDown")
    arrow_focus = page.evaluate("document.activeElement?.innerText || ''")
    page.keyboard.press("End")
    end_focus = page.evaluate("document.activeElement?.innerText || ''")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    check("dock_keyboard_escape", "Créations" in arrow_focus and "Masquer" in end_focus
          and page.locator(".ns-pop").count() == 0
          and page.evaluate("document.activeElement?.dataset?.testid") == "native-dock-handle",
          {"arrow": arrow_focus, "end": end_focus})
    handle.click()
    page.wait_for_selector(".ns-pop")
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.wait_for_timeout(200)
    check("dock_blur_closes", page.locator(".ns-pop").count() == 0)
    page.evaluate("window.dispatchEvent(new Event('forma-hide'))")
    page.wait_for_timeout(120)
    page.evaluate("window.dispatchEvent(new CustomEvent('forma-launch', { detail: { theme: 'dark', lang: 'fr' } }))")
    page.wait_for_timeout(180)
    page.evaluate("window.dispatchEvent(new Event('forma-hide'))")
    page.wait_for_timeout(1300)
    check("hide_during_reveal_stays_covered", page.locator('[data-testid="native-curtain"]').count() == 1
          and page.locator('[data-testid="native-desktop-stage"]').count() == 0)
    page.evaluate("window.dispatchEvent(new CustomEvent('forma-launch', { detail: { theme: 'light', lang: 'fr' } }))")
    page.wait_for_selector('[data-testid="native-desktop-stage"]', timeout=8000)
    page.wait_for_timeout(400)

    check("zero_console_page_errors", len(errors) == 0, errors[:6])

    # 10. Reduced-motion pass: reveal resolves instantly with no stuck curtain.
    reduced_errors: List[str] = []
    reduced = browser.new_context(viewport=VIEWPORT, reduced_motion="reduce")
    reduced.route("http://127.0.0.1:4319/**", route_engine)
    rpage = reduced.new_page()
    collect_errors(rpage, reduced_errors)
    rpage.add_init_script(READY_JS)
    rpage.goto(f"{URL}/overlay.html", wait_until="domcontentloaded", timeout=30000)
    rpage.wait_for_selector('[data-testid="native-desktop-stage"]', timeout=6000)
    check("reduced_motion_reveal", rpage.locator('[data-testid="native-curtain"]').count() == 0
          and rpage.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches") is True)
    check("reduced_motion_zero_errors", len(reduced_errors) == 0, reduced_errors[:4])
    reduced.close()

    # 11. Small desktop (1024x640): dock popup and streamed tool stay inside the viewport.
    small_errors: List[str] = []
    small = browser.new_context(viewport={"width": 1024, "height": 640}, reduced_motion="no-preference")
    small.route("http://127.0.0.1:4319/**", route_engine)
    spage = small.new_page()
    collect_errors(spage, small_errors)
    spage.add_init_script(READY_JS)
    spage.goto(f"{URL}/overlay.html", wait_until="domcontentloaded", timeout=30000)
    spage.wait_for_selector('[data-testid="native-desktop-stage"]', timeout=12000)
    spage.wait_for_timeout(500)
    spage.locator('[data-testid="native-dock-handle"]').click()
    spage.wait_for_selector(".ns-pop")
    spage.wait_for_timeout(250)
    popup_box = spage.locator(".ns-pop").bounding_box() or {"x": -1, "y": -1, "width": 0, "height": 0}
    check("small_viewport_popup_fits", popup_box["x"] >= 0 and popup_box["y"] >= 0
          and popup_box["x"] + popup_box["width"] <= 1024 and popup_box["y"] + popup_box["height"] <= 640, popup_box)
    spage.keyboard.press("Escape")
    spage.evaluate("window.dispatchEvent(new CustomEvent('forma-launch', { detail: { prompt: 'Prépare mes notes de réunion', lang: 'fr' } }))")
    spage.wait_for_selector(".nb-board-box", timeout=8000)
    spage.wait_for_timeout(3200)
    nb_box = spage.locator(".nb-board-box").bounding_box() or {"x": -1, "y": -1, "width": 0, "height": 0}
    check("small_viewport_tool_fits", nb_box["x"] >= 0 and nb_box["y"] >= 0
          and nb_box["x"] + nb_box["width"] <= 1024 and nb_box["y"] + nb_box["height"] <= 640, nb_box)
    check("small_viewport_zero_errors", len(small_errors) == 0, small_errors[:3])
    spage.screenshot(path=str(SHOTS / "native_09_small_tool.png"))
    small.close()

    # 12. Main app smoke: the normal window renders the home and both desktop triggers.
    main_errors: List[str] = []
    main = browser.new_context(viewport=VIEWPORT, reduced_motion="no-preference")
    main.route("**/api/live/status", lambda route: route.fulfill(
        status=200, content_type="application/json",
        body=json.dumps({"ok": True, "available": False, "provider": "none", "model": "", "models": []})))
    main.route("**/api/workspaces**", lambda route: route.fulfill(
        status=200, content_type="application/json", body='{"workspaces":[]}'))
    mpage = main.new_page()
    mpage.on("pageerror", lambda err: main_errors.append(f"pageerror: {str(err)[:240]}"))
    mpage.goto(f"{URL}/?lang=fr", wait_until="domcontentloaded", timeout=30000)
    mpage.wait_for_selector('[data-testid="forma-home-canvas"]', state="visible", timeout=12000)
    mpage.wait_for_selector('[data-testid="real-desktop-trigger"]', state="visible", timeout=6000)
    triggers = mpage.evaluate("""() => {
      const mode = document.querySelector('[data-testid="desktop-mode-trigger"]');
      const real = document.querySelector('[data-testid="real-desktop-trigger"]');
      return {
        mode: mode ? (mode.innerText || '').trim() : null,
        real: real ? (real.innerText || '').trim() : null,
      };
    }""")
    check("main_app_home_triggers", triggers["mode"] is not None and "Essayer ici" in triggers["mode"]
          and triggers["real"] is not None and "Tester en réel" in triggers["real"], triggers)
    check("main_app_zero_page_errors", len(main_errors) == 0, main_errors[:4])
    mpage.screenshot(path=str(SHOTS / "native_10_main_app.png"))
    main.close()


if __name__ == "__main__":
    raise SystemExit(main())
