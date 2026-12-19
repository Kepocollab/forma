"""Playwright geometric veto gate: viewports, themes, occlusion, overflow, CLS."""
from __future__ import annotations

import json
import os
import traceback
from pathlib import Path
from typing import Any

from visual_gate.server import start_preview, stop_process

ROOT = Path(__file__).resolve().parents[2]
MEASURE_JS = (Path(__file__).resolve().parent / "measure.js").read_text(encoding="utf-8")
VIEWPORTS = ((1440, 900), (1280, 800), (420, 844))
# Headless Chromium reports ~1e-4 from subpixel font rounding. A visible jump is far larger.
CLS_LIMIT = 0.01
THEMES = ("light", "dark")
MOTIONS = ("no-preference", "reduce")
CLS_INIT = """
(() => {
  const shifts = [];
  window.__formaLayoutShifts = shifts;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) shifts.push(entry.value || 0);
      }
    }).observe({ type: "layout-shift", buffered: true });
    window.__formaClsReady = true;
  } catch (error) {
    window.__formaClsError = String(error);
  }
  try { localStorage.setItem("forma-intro-played", "1"); } catch { /* storage unavailable */ }
})();
"""
SETTLE_JS = """() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))"""
SCROLL_JS = """() => {
  const stage = document.querySelector(".forma-arrive-stage");
  const target = stage && stage.scrollHeight > stage.clientHeight + 2 ? stage : document.scrollingElement;
  if (!target || target.scrollHeight <= target.clientHeight + 2) return { scrollable: false, top: 0 };
  target.scrollTop = target.scrollHeight;
  return { scrollable: true, top: target.scrollTop };
}"""
FOCUS_JS = """() => {
  const el = document.querySelector("[data-testid='forma-companion-orb'], [data-testid='space-home'], button");
  if (el instanceof HTMLElement) el.focus({ preventScroll: true });
}"""


def _theme_script(theme: str) -> str:
    return (
        "(() => { try { localStorage.setItem('forma-theme', '%s'); } catch (e) {} })();" % theme
    )


def _ignore_console(text: str) -> bool:
    lowered = text.lower()
    return "ws-chrome" in lowered or "websocket" in lowered or "/api/" in lowered


def _motion_ok(motion: str, sample: dict[str, Any]) -> tuple[bool, str]:
    reduced = bool(sample.get("reduced"))
    duration = str(sample.get("logoTransition") or "")
    if motion == "reduce":
        if not reduced:
            return False, "prefers-reduced-motion did not match"
        parts = [part.strip() for part in duration.split(",") if part.strip()]
        if not parts or any(part not in {"0s", "0ms"} for part in parts):
            return False, f"logo transition still running ({duration or 'missing .fs-logo'})"
        return True, duration
    if reduced:
        return False, "reduced motion was on during the no-preference pass"
    return True, duration


def _collect(sample: dict[str, Any], where: str, violations: list[dict[str, str]]) -> None:
    for key, px in (sample.get("overflow") or {}).items():
        if float(px) > 1:
            violations.append({"veto": "overflow", "where": where, "detail": f"{key} scrollWidth-clientWidth={px}px"})
    if int(sample.get("selects") or 0) > 0:
        violations.append({"veto": "native_select", "where": where, "detail": f"{sample['selects']} native <select>"})
    for item in sample.get("occlusions") or []:
        violations.append({"veto": "occlusion", "where": where, "detail": str(item)})


def _listen(page: Any, violations: list[dict[str, str]], ignored: dict[str, int]) -> None:
    def on_console(msg: Any) -> None:
        if msg.type != "error":
            return
        text = (msg.text or "")[:240]
        location = str((getattr(msg, "location", None) or {}).get("url") or "")
        # Chromium echoes HTTP failures as console errors. /api and ws-chrome are optional
        # here; other 5xx still fail via the response listener.
        resource_5xx = text.startswith("Failed to load resource:") and any(code in text for code in ("500", "502", "503", "504"))
        if _ignore_console(text) or _ignore_console(location) or resource_5xx:
            ignored["console"] = ignored.get("console", 0) + 1
            return
        violations.append({"veto": "console", "where": location or page.url, "detail": text})

    def on_pageerror(err: Any) -> None:
        violations.append({"veto": "pageerror", "where": page.url, "detail": str(err)[:240]})

    def on_response(response: Any) -> None:
        if response.status < 500:
            return
        url = response.url
        if "/api/" in url or "ws-chrome" in url:
            ignored["api_5xx"] = ignored.get("api_5xx", 0) + 1
            return
        violations.append({"veto": "http_5xx", "where": url, "detail": f"HTTP {response.status}"})

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)
    page.on("response", on_response)


def _shot(page: Any, shots: Path, name: str) -> str:
    path = shots / name
    page.screenshot(path=str(path))
    return path.name


def run_gate(url: str, shots: Path) -> dict[str, Any]:
    from playwright.sync_api import sync_playwright

    shots.mkdir(parents=True, exist_ok=True)
    for old in shots.glob("*.png"):
        old.unlink()
    violations: list[dict[str, str]] = []
    ignored: dict[str, int] = {}
    states: list[dict[str, Any]] = []
    screenshots: list[str] = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--disable-dev-shm-usage"])
        try:
            for theme in THEMES:
                for motion in MOTIONS:
                    context = browser.new_context(
                        viewport={"width": VIEWPORTS[0][0], "height": VIEWPORTS[0][1]},
                        reduced_motion=motion,
                        color_scheme=theme,
                        locale="en-US",
                    )
                    context.add_init_script(CLS_INIT)
                    context.add_init_script(_theme_script(theme))
                    page = context.new_page()
                    _listen(page, violations, ignored)
                    try:
                        _visit(page, url, theme, motion, shots, violations, states, screenshots)
                    finally:
                        context.close()
        finally:
            browser.close()
    return {
        "ok": len(violations) == 0,
        "url": url,
        "shots": str(shots),
        "violations": violations,
        "ignored": ignored,
        "states": states,
        "screenshots": screenshots,
    }


def _visit(page: Any, url: str, theme: str, motion: str, shots: Path, violations: list[dict[str, str]], states: list[dict[str, Any]], screenshots: list[str]) -> None:
    slug = "reduced" if motion == "reduce" else "motion"
    for width, height in VIEWPORTS:
        where = f"{width}x{height} {theme} {slug}"
        page.set_viewport_size({"width": width, "height": height})
        page.goto(f"{url}/", wait_until="load", timeout=30000)
        page.wait_for_selector("[data-testid='forma-home-canvas'], [data-testid='space-home']", timeout=20000)
        page.evaluate("() => document.fonts.ready")
        page.evaluate(SETTLE_JS)
        rest = page.evaluate(MEASURE_JS)
        motion_ok, motion_detail = _motion_ok(motion, rest)
        if not motion_ok:
            violations.append({"veto": "reduced_motion", "where": where, "detail": motion_detail})
        if rest.get("theme") != theme:
            violations.append({"veto": "theme", "where": where, "detail": f"dataset.theme={rest.get('theme')}"})
        _collect(rest, f"{where} rest", violations)
        screenshots.append(_shot(page, shots, f"{width}x{height}-{theme}-{slug}-rest.png"))
        scrolled = page.evaluate(SCROLL_JS)
        page.evaluate(SETTLE_JS)
        sample = page.evaluate(MEASURE_JS)
        _collect(sample, f"{where} scrolled", violations)
        page.evaluate(FOCUS_JS)
        page.evaluate(SETTLE_JS)
        cls = page.evaluate("() => { const v = window.__formaLayoutShifts || []; return { cls: v.reduce((a, b) => a + b, 0), count: v.length, ready: window.__formaClsReady === true, error: window.__formaClsError || '' }; }")
        if not cls.get("ready"):
            violations.append({"veto": "cls", "where": where, "detail": cls.get("error") or "PerformanceObserver layout-shift unavailable"})
        elif float(cls["cls"]) > CLS_LIMIT:
            violations.append({"veto": "cls", "where": where, "detail": f"CLS {cls['cls']:.4f} ({cls['count']} shifts) exceeds {CLS_LIMIT}"})
        screenshots.append(_shot(page, shots, f"{width}x{height}-{theme}-{slug}-scrolled.png"))
        states.append({
            "viewport": f"{width}x{height}",
            "theme": theme,
            "motion": motion,
            "scrollable": bool(scrolled.get("scrollable")),
            "cls": cls["cls"],
            "clsShifts": cls["count"],
            "selects": sample.get("selects"),
            "overflow": sample.get("overflow"),
            "occlusions": sample.get("occlusions"),
            "reducedMatches": sample.get("reduced"),
            "logoTransition": sample.get("logoTransition"),
        })


def main() -> int:
    shots = Path(os.environ.get("FORMA_VISUAL_SHOTS") or (ROOT / ".btc-artifacts" / "visual"))
    given = os.environ.get("FORMA_LIVE_URL", "").strip().rstrip("/")
    proc = None
    log_path = ""
    report: dict[str, Any] = {"ok": False, "url": given, "shots": str(shots), "violations": []}
    try:
        if given:
            url = given
        else:
            url, proc, log_path = start_preview()
        report = run_gate(url, shots)
        report["previewStarted"] = proc is not None
    except Exception as exc:  # noqa: BLE001 — the gate must always emit a report
        report["ok"] = False
        report.setdefault("violations", []).append({"veto": "harness", "where": "startup", "detail": f"{type(exc).__name__}: {exc}"})
        report["traceback"] = traceback.format_exc()[-2000:]
    finally:
        stop_process(proc)
        if log_path:
            Path(log_path).unlink(missing_ok=True)
    shots.mkdir(parents=True, exist_ok=True)
    (shots / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    violations = report.get("violations") or []
    print("VISUAL_VERIFY_PASS" if report.get("ok") else "VISUAL_VERIFY_FAIL")
    print(f"url: {report.get('url')}")
    print(f"shots: {shots}")
    print(f"states: {len(report.get('states') or [])}  violations: {len(violations)}  ignored: {report.get('ignored') or {}}")
    for item in violations:
        print(f"  - {item.get('veto')} @ {item.get('where')}: {item.get('detail')}")
    print("VISUAL_REPORT:")
    print(json.dumps(report, indent=2))
    return 0 if report.get("ok") else 1
