#!/usr/bin/env python3
"""Atelier edge-case audit: real CLS, touch targets, overflow, theme and screenshots.

Runs a local `vite preview` against `dist/`, drives real Chrome through the
Morning Desk, the sample day/ledger/project, the starter matrix/media/room/map,
the provider modal, the theme wave and the sample clear, then prints one JSON
summary. Every measurement comes from the rendered document, never from a mock.

Usage:
    python3 scripts/audit-atelier-edge-cases.py

Environment:
    FORMA_AUDIT_SHOTS   screenshot directory (default /tmp/forma-atelier-audit)
    FORMA_AUDIT_DIST    built directory (default <repo>/dist)
    FORMA_AUDIT_HEADED  set to 1 to watch the run
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = pathlib.Path(os.environ.get("FORMA_AUDIT_DIST") or ROOT / "dist").resolve()
OUT = pathlib.Path(os.environ.get("FORMA_AUDIT_SHOTS") or "/tmp/forma-atelier-audit")
HEADED = os.environ.get("FORMA_AUDIT_HEADED") == "1"
CLS_GATE = 0.02
LIGHT_CANVAS = "#faf7f2"

CLS_SCRIPT = """
(() => {
  if (window.__formaCls !== undefined) return;
  window.__formaCls = 0;
  window.__formaClsRaw = 0;
  window.__formaClsSources = [];
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (typeof entry.value !== "number") continue;
        window.__formaClsRaw += entry.value;
        if (!entry.hadRecentInput) {
          window.__formaCls += entry.value;
          window.__formaClsSources.push({
            value: Math.round(entry.value * 100000) / 100000,
            at: Math.round(entry.startTime),
          });
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch (error) {
    window.__formaCls = 0;
  }
})();
"""

HELPERS_SCRIPT = """
window.__formaDescribe = (el) => {
  let out = el.tagName.toLowerCase();
  const testId = el.getAttribute && el.getAttribute("data-testid");
  if (testId) out += `[data-testid="${testId}"]`;
  const cls = typeof el.className === "string" ? el.className : "";
  const first = cls.split(/\\s+/).filter(Boolean).slice(0, 3);
  if (first.length) out += "." + first.join(".");
  return out;
};
window.__formaVisible = (el) => {
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  const style = getComputedStyle(el);
  if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") return false;
  if (el.closest("[inert]") || el.closest("[hidden]")) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
};
window.__formaRendered = (el) => {
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  const style = getComputedStyle(el);
  if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") return false;
  if (el.closest("[inert]") || el.closest("[hidden]")) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  return true;
};
window.__formaRgb = (() => {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d");
  return (value) => {
    ctx.fillStyle = "#000000";
    ctx.fillStyle = value;
    return String(ctx.fillStyle).toLowerCase();
  };
})();
"""

PURPLE_SCRIPT = """
() => {
  const rgb = window.__formaRgb;
  const parse = (value) => {
    let match = /^rgba?\\((\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)/.exec(value);
    if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
    match = /^color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)/.exec(value);
    if (match) return [Number(match[1]) * 255, Number(match[2]) * 255, Number(match[3]) * 255];
    return null;
  };
  const hue = (value) => {
    const parsed = parse(value);
    if (!parsed) return null;
    const r = parsed[0], g = parsed[1], b = parsed[2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min < 28) return null;
    let h;
    if (max === r) h = 60 * (((g - b) / (max - min)) % 6);
    else if (max === g) h = 60 * ((b - r) / (max - min) + 2);
    else h = 60 * ((r - g) / (max - min) + 4);
    if (h < 0) h += 360;
    const light = (max + min) / 510;
    return h >= 248 && h <= 292 && light > 0.16 && light < 0.84 ? h : null;
  };
  const hits = [];
  for (const el of document.querySelectorAll("body *")) {
    const style = getComputedStyle(el);
    for (const prop of ["color", "backgroundColor", "borderTopColor", "borderLeftColor", "fill", "stroke", "outlineColor"]) {
      const value = style[prop];
      if (!value || value === "none" || value === "transparent") continue;
      const normalized = /^(?:rgb|color)/.test(value) ? value : rgb(value);
      if (hue(normalized) !== null) {
        hits.push({ prop, value: normalized, selector: window.__formaDescribe(el) });
        break;
      }
    }
    if (hits.length >= 20) break;
  }
  return hits;
}
"""

OVERFLOW_SCRIPT = """
() => {
  const doc = document.documentElement;
  const body = document.body;
  const offenders = [];
  if (body) {
    for (const el of body.querySelectorAll("*")) {
      if (!window.__formaVisible(el)) continue;
      const style = getComputedStyle(el);
      if (style.position === "fixed") continue;
      if (el.closest("[data-forma-portal], .forma-arrive-dock, .fs-popup, [role=dialog]")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.right <= window.innerWidth + 1 && rect.left >= -1) continue;
      let clipped = false;
      for (let parent = el.parentElement; parent && parent !== body; parent = parent.parentElement) {
        const overflowX = getComputedStyle(parent).overflowX;
        if (overflowX === "hidden" || overflowX === "clip" || overflowX === "auto" || overflowX === "scroll") {
          clipped = true;
          break;
        }
      }
      if (clipped) continue;
      offenders.push({ selector: window.__formaDescribe(el), left: Math.round(rect.left), right: Math.round(rect.right) });
      if (offenders.length >= 12) break;
    }
  }
  return {
    scrollWidth: doc.scrollWidth,
    clientWidth: doc.clientWidth,
    innerWidth: window.innerWidth,
    bodyScrollWidth: body ? body.scrollWidth : 0,
    overflow: Math.max(0, doc.scrollWidth - window.innerWidth),
    offenders,
  };
}
"""

DOCK_SCRIPT = """
() => {
  const dock = document.querySelector(".forma-arrive-dock");
  if (!dock) return { present: false, overlaps: [] };
  const zone = dock.getBoundingClientRect();
  if (zone.height < 2 || zone.width < 2) return { present: true, visible: false, overlaps: [] };
  const overlaps = [];
  for (const el of document.querySelectorAll("button, input, textarea, select, summary, a[href]")) {
    if (dock.contains(el)) continue;
    if (!window.__formaVisible(el)) continue;
    const rect = el.getBoundingClientRect();
    const ox = Math.min(rect.right, zone.right) - Math.max(rect.left, zone.left);
    const oy = Math.min(rect.bottom, zone.bottom) - Math.max(rect.top, zone.top);
    if (ox > 1 && oy > 1) {
      overlaps.push({ selector: window.__formaDescribe(el), overlap: Math.round(ox * oy) });
      if (overlaps.length >= 10) break;
    }
  }
  return {
    present: true,
    visible: true,
    top: Math.round(zone.top),
    height: Math.round(zone.height),
    overlaps,
  };
}
"""

TOUCH_SCRIPT = """
() => {
  const selector = [
    "button", "[role=button]", "[role=checkbox]", "[role=radio]", "[role=switch]",
    "[role=combobox]", "[role=slider]", "input:not([type=hidden])", "select", "textarea",
    "summary", "a[href]", "label:has(input[type=file])",
  ].join(",");
  const violations = [];
  const seen = new Set();
  for (const el of document.querySelectorAll(selector)) {
    if (!window.__formaRendered(el)) continue;
    if (el.disabled || el.getAttribute("aria-disabled") === "true") continue;
    const style = getComputedStyle(el);
    if (style.clipPath === "inset(50%)" || style.width === "1px" || style.height === "1px") continue;
    const rect = el.getBoundingClientRect();
    let width = rect.width;
    let height = rect.height;
    const after = getComputedStyle(el, "::after");
    if (after && after.content !== "none") {
      const aw = parseFloat(after.width);
      const ah = parseFloat(after.height);
      if (Number.isFinite(aw) && aw >= 44) width = Math.max(width, aw);
      if (Number.isFinite(ah) && ah >= 44) height = Math.max(height, ah);
    }
    if (el.tagName === "INPUT" && (el.type === "file" || el.type === "checkbox" || el.type === "radio")) {
      const host = el.closest("label, button");
      if (host) {
        const hostRect = host.getBoundingClientRect();
        width = Math.max(width, hostRect.width);
        height = Math.max(height, hostRect.height);
      }
    }
    if (width >= 44 && height >= 44) continue;
    const key = window.__formaDescribe(el) + "|" + Math.round(width) + "x" + Math.round(height);
    if (seen.has(key)) continue;
    seen.add(key);
    const owned = el.closest(
      ".fp, .forma-geo, .fm-spatial, .fm-media, .matrix-head, .matrix-criteria, .matrix-ranking-slot, " +
      ".matrix-explainer, .fq, .today-head, .fs-header, .fs-home"
    ) !== null;
    violations.push({
      selector: window.__formaDescribe(el),
      width: Math.round(width * 10) / 10,
      height: Math.round(height * 10) / 10,
      text: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 48),
      owned: Boolean(owned),
    });
    if (violations.length >= 60) break;
  }
  return {
    pointerCoarse: window.matchMedia("(pointer: coarse)").matches,
    violations,
  };
}
"""

BOOT_SCRIPT = """
() => {
  const root = document.documentElement;
  const rgb = window.__formaRgb;
  const cards = Array.from(document.querySelectorAll(".fs-work-item")).filter(window.__formaVisible);
  const loops = Array.from(document.querySelectorAll("[data-testid=today-loop]:not([data-gone=true])")).filter(window.__formaVisible);
  const banner = document.querySelector("[data-testid=sample-banner]");
  const clear = document.querySelector("[data-testid=clear-sample-morning]");
  const canvasToken = getComputedStyle(root).getPropertyValue("--bg-canvas").trim();
  const body = document.body ? getComputedStyle(document.body).backgroundColor : "";
  const html = getComputedStyle(root).backgroundColor;
  return {
    theme: root.getAttribute("data-theme"),
    canvasToken: rgb(canvasToken),
    canvasBody: rgb(body),
    canvasHtml: rgb(html),
    cards: cards.length,
    cardIds: cards.map((el) => el.getAttribute("data-opens")),
    loops: loops.length,
    loopText: loops.map((el) => (el.textContent || "").replace(/\s+/g, " ").trim()),
    carryRows: loops.filter((el) => el.querySelector('[data-action="carry"]')).length,
    banner: Boolean(banner && window.__formaVisible(banner)),
    clearButton: Boolean(clear && window.__formaVisible(clear)),
    livingDesk: Boolean(document.querySelector("[data-testid=today-sentence]")),
    returning: document.querySelector("[data-testid=forma-home-canvas]")?.getAttribute("data-returning") || "",
  };
}
"""

PROVIDERS_SCRIPT = """
() => {
  const panel = document.querySelector("[data-modal-panel=live]");
  if (!panel) return { open: false };
  const pills = Array.from(panel.querySelectorAll("button[aria-pressed]"));
  const labelled = panel.querySelector('[role="group"]');
  return {
    open: true,
    pills: pills.length,
    pillLabels: pills.map((el) => (el.textContent || "").trim()),
    selects: panel.querySelectorAll("select").length,
    inputs: panel.querySelectorAll("input, textarea").length,
    groupLabel: labelled ? labelled.getAttribute("aria-label") : "",
    overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
  };
}
"""


def log(message: str) -> None:
    print(f"[atelier-audit] {message}", file=sys.stderr, flush=True)


def pick_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def start_preview(port: int) -> subprocess.Popen[bytes]:
    env = {**os.environ, "NODE_OPTIONS": "--max-old-space-size=1024", "BROWSER": "none"}
    vite = ROOT / "node_modules" / ".bin" / "vite"
    command = [
        str(vite) if vite.exists() else "npx",
        "preview", "--host", "127.0.0.1", "--port", str(port), "--strictPort",
    ]
    if not vite.exists():
        command.insert(1, "vite")
    return subprocess.Popen(
        command,
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )


def stop_preview(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    try:
        os.killpg(os.getpgid(process.pid), signal.SIGTERM)
        process.wait(timeout=6)
    except (ProcessLookupError, subprocess.TimeoutExpired):
        try:
            os.killpg(os.getpgid(process.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass


def wait_for_server(url: str, timeout: float = 45.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as response:
                if response.status < 500:
                    return True
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            time.sleep(0.25)
    return False


def make_context(browser: Browser, width: int, height: int, *, dark: bool = False, touch: bool = False) -> BrowserContext:
    context = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2 if touch else 1,
        has_touch=touch,
        is_mobile=touch,
        color_scheme="dark" if dark else "light",
    )
    context.add_init_script(script=CLS_SCRIPT)
    context.add_init_script(script=HELPERS_SCRIPT)
    if dark:
        context.add_init_script(script="try{localStorage.setItem('forma-theme','dark')}catch(error){}")
    return context


def wire_page(page: Page, errors: list[dict[str, str]], label: str) -> None:
    page.set_default_timeout(10_000)

    def on_page_error(error: Exception) -> None:
        errors.append({"page": label, "kind": "pageerror", "message": str(error)})

    def on_console(message: object) -> None:
        try:
            kind = message.type  # type: ignore[attr-defined]
            text = message.text  # type: ignore[attr-defined]
        except AttributeError:
            return
        if kind not in ("error", "warning"):
            return
        if "Failed to load resource" in text or "net::ERR" in text:
            return
        if kind == "warning" and "deprecated" in text.lower():
            return
        errors.append({"page": label, "kind": kind, "message": text[:240]})

    page.on("pageerror", on_page_error)
    page.on("console", on_console)


def block_external(context: BrowserContext, origin: str) -> None:
    def route(route_obj: object) -> None:
        try:
            request = route_obj.request  # type: ignore[attr-defined]
            url = request.url
            if url.startswith(origin) or url.startswith("data:") or url.startswith("blob:"):
                route_obj.continue_()  # type: ignore[attr-defined]
            else:
                route_obj.abort()  # type: ignore[attr-defined]
        except Exception:
            try:
                route_obj.continue_()  # type: ignore[attr-defined]
            except Exception:
                pass

    context.route("**/*", route)


def goto_app(page: Page, url: str) -> bool:
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=30_000)
    except Exception as error:  # noqa: BLE001 - audit keeps running and reports.
        log(f"navigation failed: {error}")
        return False
    wait_selector(page, "[data-testid=forma-home-canvas]", 15_000)
    try:
        page.evaluate("() => (document.fonts ? document.fonts.ready.then(() => true) : true)")
    except Exception:
        pass
    page.wait_for_timeout(220)
    return True


def wait_selector(page: Page, selector: str, timeout: int = 8_000) -> bool:
    try:
        page.wait_for_selector(selector, state="visible", timeout=timeout)
        return True
    except Exception:
        return False


def wait_count(page: Page, selector: str, minimum: int, timeout: int = 8_000) -> bool:
    try:
        page.wait_for_function(
            "([selector, minimum]) => document.querySelectorAll(selector).length >= minimum",
            arg=[selector, minimum],
            timeout=timeout,
        )
        return True
    except Exception:
        return False


def click(page: Page, selector: str, timeout: int = 6_000) -> bool:
    try:
        locator = page.locator(selector).first
        locator.wait_for(state="visible", timeout=timeout)
        locator.click(timeout=timeout)
        return True
    except Exception:
        return False


def fill(page: Page, selector: str, value: str, timeout: int = 5_000) -> bool:
    try:
        locator = page.locator(selector).first
        locator.wait_for(state="visible", timeout=timeout)
        locator.fill(value, timeout=timeout)
        return True
    except Exception:
        return False


def press(page: Page, keys: str) -> None:
    try:
        page.keyboard.press(keys)
    except Exception:
        pass


def cls_reset(page: Page) -> None:
    try:
        page.evaluate("() => { window.__formaCls = 0; window.__formaClsRaw = 0; window.__formaClsSources = []; }")
    except Exception:
        pass


def cls_read(page: Page) -> tuple[float, float]:
    try:
        value, raw = page.evaluate(
            "() => [Math.round((window.__formaCls || 0) * 10000) / 10000,"
            " Math.round((window.__formaClsRaw || 0) * 10000) / 10000]"
        )
        return float(value), float(raw)
    except Exception:
        return 0.0, 0.0


def settle(page: Page, milliseconds: int = 750) -> None:
    page.wait_for_timeout(milliseconds)
    try:
        page.evaluate("() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))")
    except Exception:
        pass


def record_cls(page: Page, flow: str, results: list[dict[str, object]], milliseconds: int = 750) -> float:
    settle(page, milliseconds)
    value, raw = cls_read(page)
    results.append({"flow": flow, "cls": value, "raw": raw, "pass": value <= CLS_GATE})
    return value


def measure_overflow(page: Page) -> dict[str, object]:
    try:
        return page.evaluate(OVERFLOW_SCRIPT)
    except Exception:
        return {"scrollWidth": 0, "innerWidth": 0, "overflow": -1, "offenders": [], "error": True}


def measure_dock(page: Page) -> dict[str, object]:
    try:
        return page.evaluate(DOCK_SCRIPT)
    except Exception:
        return {"present": False, "overlaps": [], "error": True}


def measure_touch(page: Page) -> dict[str, object]:
    try:
        return page.evaluate(TOUCH_SCRIPT)
    except Exception:
        return {"pointerCoarse": False, "violations": [], "error": True}


def screenshot(page: Page, name: str, shots: list[str]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / name
    try:
        page.evaluate(
            "() => { window.scrollTo(0, 0); document.querySelectorAll('.forma-arrive-stage').forEach((el) => { el.scrollTop = 0; }); }"
        )
        page.wait_for_timeout(80)
        page.screenshot(path=str(target), animations="disabled")
        shots.append(name)
    except Exception as error:  # noqa: BLE001
        log(f"screenshot {name} failed: {error}")


def go_home(page: Page) -> bool:
    if page.locator("[data-testid=forma-home-canvas]").count() and page.locator("[data-testid=forma-home-input]").count():
        return True
    click(page, "[data-testid=space-home]")
    return wait_selector(page, "[data-testid=forma-home-canvas]")


def open_starter(page: Page, tool: str, ready: str) -> bool:
    if not go_home(page):
        return False
    if not click(page, "[data-testid=open-blank-tools]"):
        return False
    if not click(page, f"[data-testid=start-{tool}]"):
        return False
    return wait_selector(page, ready, 12_000)


def open_card(page: Page, workspace_id: str, ready: str) -> bool:
    selector = f'[data-opens="{workspace_id}"] .fs-card'
    if not click(page, selector):
        return False
    return wait_selector(page, ready, 12_000)


def open_quotes(page: Page) -> bool:
    if not go_home(page):
        return False
    if not click(page, "[data-testid=open-blank-tools]"):
        return False
    if not click(page, "[data-testid=start-quotes]"):
        return False
    if not wait_selector(page, "[data-testid=manual-quotes]", 8_000):
        return False
    offers = (("Atelier Nord", "4200", "12"), ("Studio Sud", "3800", "9"))
    for index, (name, amount, days) in enumerate(offers):
        fill(page, f"[data-testid=quote-name-{index}]", name)
        fill(page, f"[data-testid=quote-amount-{index}]", amount)
        fill(page, f"[data-testid=quote-days-{index}]", days)
    if not click(page, "[data-testid=manual-quotes] button[type=submit]"):
        return False
    opened = wait_selector(page, ".fq", 12_000)
    if not opened:
        click(page, "[data-testid=manual-quotes] .fs-entry-head .fs-icon")
        page.wait_for_timeout(200)
    return opened


def run_desktop_flow(browser: Browser, url: str, errors: list[dict[str, str]]) -> dict[str, object]:
    record: dict[str, object] = {}
    context = make_context(browser, 1440, 900)
    block_external(context, url)
    page = context.new_page()
    wire_page(page, errors, "desktop-1440")
    try:
        goto_app(page, url)
        wait_count(page, ".fs-work-item", 3, 10_000)
        settle(page, 650)

        boot = page.evaluate(BOOT_SCRIPT)
        record["boot"] = boot
        cold_value, cold_raw = cls_read(page)
        record["coldCls"] = {
            "cls": round(cold_value, 4),
            "raw": round(cold_raw, 4),
            "pass": cold_value <= CLS_GATE,
            "sources": page.evaluate("() => window.__formaClsSources.slice(0, 8)"),
        }
        record["purple"] = page.evaluate(PURPLE_SCRIPT)
        screenshot(page, "01-home-light-1440.png", record.setdefault("shots", []))  # type: ignore[arg-type]

        cls: list[dict[str, object]] = record.setdefault("cls", [])  # type: ignore[assignment]
        overflow: list[dict[str, object]] = record.setdefault("overflow", [])  # type: ignore[assignment]
        dock: list[dict[str, object]] = record.setdefault("dock", [])  # type: ignore[assignment]

        overflow.append({"surface": "home-light-1440", **measure_overflow(page)})
        dock.append({"surface": "home-light-1440", **measure_dock(page)})

        # QuickMagicStrip pill 1: one tap writes a real 38 expense into Monthly spending.
        cls_reset(page)
        pill_label = ""
        if page.locator("[data-testid=quick-magic-expense]").count():
            pill_label = page.locator("[data-testid=quick-magic-expense]").first.inner_text()
        magic_clicked = click(page, "[data-testid=quick-magic-expense]")
        record["quickMagic"] = {
            "clicked": magic_clicked,
            "label": pill_label,
            "surfaceOpen": wait_selector(page, "[data-testid=ledger-quick]", 8_000),
        }
        page.wait_for_timeout(520)
        record["quickMagic"]["status"] = page.evaluate(
            "() => Array.from(document.querySelectorAll('[role=status], .forma-toast'))"
            ".map((el) => (el.textContent || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).join(' | ')"
        )
        record["quickMagic"]["expenseVisible"] = page.evaluate(
            "() => /(?:38|€38|38,00|38\\.00)/.test(document.body.innerText)"
        )
        record_cls(page, "quick-magic-expense", cls)
        overflow.append({"surface": "ledger-1440", **measure_overflow(page)})
        screenshot(page, "05-ledger-light-1440.png", record["shots"])  # type: ignore[arg-type]

        # Spending details disclosure.
        cls_reset(page)
        record["ledgerDetails"] = {"clicked": click(page, "[data-testid=ledger-details-toggle]")}
        page.wait_for_timeout(360)
        record["ledgerDetails"]["expanded"] = page.evaluate(
            "() => document.querySelector('[data-testid=ledger-details-toggle]')?.getAttribute('aria-expanded') || ''"
        )
        record_cls(page, "ledger-details-disclosure", cls)

        # Carryover: one click moves the two remaining tasks into today.
        go_home(page)
        cls_reset(page)
        carry_clicked = click(page, '[data-testid=today-loop] [data-action="carry"]')
        record["carry"] = {"clicked": carry_clicked}
        record_cls(page, "carry-move-to-today", cls)
        record["carry"]["note"] = page.evaluate(
            "() => document.querySelector('[data-testid=today-loops]')?.textContent?.replace(/\\s+/g,' ').trim() || ''"
        )

        # Day surface.
        cls_reset(page)
        opened = open_card(page, "forma-sample-today", "[data-testid=forma-day-planner]")
        record["day"] = {"open": opened}
        record_cls(page, "open-day", cls)
        overflow.append({"surface": "day-1440", **measure_overflow(page)})
        screenshot(page, "04-day-light-1440.png", record["shots"])  # type: ignore[arg-type]

        # Product launch sample, all six perspectives with the 1-6 keys.
        go_home(page)
        cls_reset(page)
        opened = open_card(page, "forma-sample-project", ".fp")
        record["plan"] = {"open": opened}
        record_cls(page, "open-plan", cls)
        views: list[str] = []
        for key in ("1", "2", "3", "4", "5", "6"):
            press(page, key)
            page.wait_for_timeout(260)
            views.append(
                page.evaluate("() => document.querySelector('.fp[data-view]')?.getAttribute('data-view') || ''")
            )
        record["plan"]["views"] = views
        record_cls(page, "plan-cycle-six-views", cls)
        press(page, "2")
        settle(page, 450)
        overflow.append({"surface": "plan-1440", **measure_overflow(page)})
        dock.append({"surface": "plan-1440", **measure_dock(page)})
        screenshot(page, "06-plan-light-1440.png", record["shots"])  # type: ignore[arg-type]

        # Starter matrix + disclosure.
        cls_reset(page)
        opened = open_starter(page, "matrix", "[data-testid=matrix-details-toggle]")
        record["matrix"] = {"open": opened}
        record_cls(page, "open-matrix", cls)
        cls_reset(page)
        toggled = click(page, "[data-testid=matrix-details-toggle]")
        record_cls(page, "matrix-details-toggle", cls)
        record["matrix"]["detailsToggled"] = toggled
        overflow.append({"surface": "matrix-1440", **measure_overflow(page)})
        screenshot(page, "07-matrix-light-1440.png", record["shots"])  # type: ignore[arg-type]

        # Starter media board.
        cls_reset(page)
        opened = open_starter(page, "media", "[data-testid=media-board]")
        record["media"] = {"open": opened}
        record_cls(page, "open-media", cls)
        overflow.append({"surface": "media-1440", **measure_overflow(page)})
        screenshot(page, "08-media-light-1440.png", record["shots"])  # type: ignore[arg-type]

        # Quotes decision surface (manual offers -> real QuoteDecision).
        cls_reset(page)
        opened = open_quotes(page)
        record["quotes"] = {"open": opened}
        record_cls(page, "open-quotes", cls)
        overflow.append({"surface": "quotes-1440", **measure_overflow(page)})

        # Room and map surfaces only need overflow evidence on desktop.
        for tool, ready in (("room", "[data-testid=spatial-board]"), ("map", "[data-testid=place-board]")):
            opened = open_starter(page, tool, ready)
            overflow.append({"surface": f"{tool}-1440", **measure_overflow(page)})
            record[f"open-{tool}"] = opened

        # Provider modal: nine pills, zero native select.
        go_home(page)
        cls_reset(page)
        click(page, "[data-testid=space-more]")
        click(page, "[data-testid=space-settings]")
        opened = click(page, "[data-testid=forma-connection-settings]")
        wait_selector(page, "[data-modal-panel=live]", 6_000)
        provider_state = page.evaluate(PROVIDERS_SCRIPT)
        pill_count = int(provider_state.get("pills") or 0)
        for index in range(min(pill_count, 9)):
            try:
                page.locator("[data-modal-panel=live] button[aria-pressed]").nth(index).click(timeout=3_000)
                page.wait_for_timeout(120)
            except Exception:
                continue
        if pill_count:
            try:
                page.locator("[data-modal-panel=live] button[aria-pressed]").nth(0).click(timeout=3_000)
            except Exception:
                pass
        record["providers"] = {**provider_state, "opened": opened, "cycled": min(pill_count, 9)}
        record_cls(page, "providers-modal", cls)
        overflow.append({"surface": "providers-modal", **measure_overflow(page)})
        screenshot(page, "09-settings-providers-light.png", record["shots"])  # type: ignore[arg-type]
        press(page, "Escape")
        page.wait_for_timeout(260)

        # Theme wave to Warm Dark, capture home, return to light.
        go_home(page)
        cls_reset(page)
        press(page, "Alt+t")
        try:
            page.wait_for_selector('html[data-theme="dark"]', state="attached", timeout=6_000)
        except Exception:
            pass
        record["theme"] = {
            "afterToggle": page.evaluate("() => document.documentElement.getAttribute('data-theme')"),
            "canvas": page.evaluate("() => window.__formaRgb(getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim())"),
            "purple": page.evaluate(PURPLE_SCRIPT),
        }
        record_cls(page, "theme-toggle", cls)
        surface_before = page.evaluate("() => document.documentElement.getAttribute('data-theme')")
        overflow.append({"surface": "home-dark-1440", **measure_overflow(page)})
        dock.append({"surface": "home-dark-1440", **measure_dock(page)})
        screenshot(page, "02-home-dark-1440.png", record["shots"])  # type: ignore[arg-type]
        if surface_before == "dark":
            press(page, "Alt+t")
            page.wait_for_timeout(320)

        # Clear the sample morning in a clean first-visit context; reload must stay blank with compass.
        clear_ctx = make_context(browser, 1440, 900)
        block_external(clear_ctx, url)
        clear_page = clear_ctx.new_page()
        wire_page(clear_page, errors, "desktop-1440-clear")
        try:
            goto_app(clear_page, url)
            wait_count(clear_page, ".fs-work-item", 3, 10_000)
            settle(clear_page, 400)
            cls_reset(clear_page)
            cleared = click(clear_page, "[data-testid=clear-sample-morning]")
            clear_page.wait_for_timeout(420)
            record["clear"] = {
                "clicked": cleared,
                "cards": clear_page.locator(".fs-work-item").count(),
                "banner": clear_page.locator("[data-testid=sample-banner]").count(),
                "compass": clear_page.locator("[data-testid=workshop-object]").count(),
            }
            record_cls(clear_page, "clear-sample-morning", cls)
            clear_page.reload(wait_until="domcontentloaded")
            wait_selector(clear_page, "[data-testid=forma-home-canvas]", 12_000)
            settle(clear_page, 600)
            blank = clear_page.evaluate(
                """() => ({
                  cards: document.querySelectorAll(".fs-work-item").length,
                  banner: document.querySelectorAll("[data-testid=sample-banner]").length,
                  input: Boolean(document.querySelector("[data-testid=forma-home-input]")),
                  compass: Boolean(document.querySelector("[data-testid=workshop-object]")),
                  returning: document.querySelector("[data-testid=forma-home-canvas]")?.getAttribute("data-returning"),
                })"""
            )
            record["clear"]["afterReload"] = blank
            screenshot(clear_page, "10-home-blank-compass-light.png", record["shots"])  # type: ignore[arg-type]
            overflow.append({"surface": "blank-home-1440", **measure_overflow(clear_page)})
            dock.append({"surface": "blank-home-1440", **measure_dock(clear_page)})
        finally:
            clear_ctx.close()
    finally:
        context.close()
    return record


def run_laptop_flow(browser: Browser, url: str, errors: list[dict[str, str]]) -> dict[str, object]:
    record: dict[str, object] = {"overflow": [], "dock": []}
    context = make_context(browser, 1280, 720)
    block_external(context, url)
    page = context.new_page()
    wire_page(page, errors, "laptop-1280")
    try:
        goto_app(page, url)
        wait_count(page, ".fs-work-item", 3, 10_000)
        settle(page, 500)
        screenshot(page, "03-home-laptop-1280x720.png", record.setdefault("shots", []))  # type: ignore[arg-type]
        record["overflow"].append({"surface": "home-light-1280x720", **measure_overflow(page)})  # type: ignore[index]
        record["dock"].append({"surface": "home-light-1280x720", **measure_dock(page)})  # type: ignore[index]
        opened = open_starter(page, "project", ".fp")
        record["project"] = opened
        record["overflow"].append({"surface": "plan-light-1280x720", **measure_overflow(page)})  # type: ignore[index]
        record["dock"].append({"surface": "plan-light-1280x720", **measure_dock(page)})  # type: ignore[index]
    finally:
        context.close()
    return record


def run_wide_dark_flow(browser: Browser, url: str, errors: list[dict[str, str]]) -> dict[str, object]:
    record: dict[str, object] = {"overflow": [], "dock": []}
    context = make_context(browser, 1366, 768, dark=True)
    block_external(context, url)
    page = context.new_page()
    wire_page(page, errors, "laptop-1366-dark")
    try:
        goto_app(page, url)
        wait_count(page, ".fs-work-item", 3, 10_000)
        settle(page, 500)
        record["theme"] = page.evaluate("() => document.documentElement.getAttribute('data-theme')")
        record["canvas"] = page.evaluate(
            "() => window.__formaRgb(getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim())"
        )
        record["canvasHtml"] = page.evaluate(
            "() => window.__formaRgb(getComputedStyle(document.documentElement).backgroundColor)"
        )
        record["overflow"].append({"surface": "home-dark-1366x768", **measure_overflow(page)})  # type: ignore[index]
        record["dock"].append({"surface": "home-dark-1366x768", **measure_dock(page)})  # type: ignore[index]
        record["purple"] = page.evaluate(PURPLE_SCRIPT)
    finally:
        context.close()
    return record


def run_mobile_flow(browser: Browser, url: str, width: int, height: int, name: str, errors: list[dict[str, str]]) -> dict[str, object]:
    record: dict[str, object] = {"width": width, "height": height, "overflow": [], "touch": [], "shots": []}
    context = make_context(browser, width, height, touch=True)
    block_external(context, url)
    page = context.new_page()
    wire_page(page, errors, name)
    try:
        goto_app(page, url)
        wait_count(page, ".fs-work-item", 3, 10_000)
        settle(page, 500)
        screenshot(page, f"{'11' if width == 420 else '12'}-mobile-home-{width}.png", record["shots"])  # type: ignore[arg-type]
        record["overflow"].append({"surface": f"home-{width}", **measure_overflow(page)})  # type: ignore[index]
        record["touch"].append({"surface": f"home-{width}", **measure_touch(page)})  # type: ignore[index]

        surfaces = (
            ("day", "[data-testid=forma-day-planner]"),
            ("ledger", "[data-testid=ledger-quick]"),
            ("project", ".fp"),
            ("matrix", "[data-testid=matrix-details-toggle]"),
            ("media", "[data-testid=media-board]"),
            ("room", "[data-testid=spatial-board]"),
            ("map", "[data-testid=place-board]"),
            ("quotes", ".fq"),
        )
        for tool, ready in surfaces:
            opened = open_quotes(page) if tool == "quotes" else open_starter(page, tool, ready)
            page.wait_for_timeout(700)
            record["overflow"].append({"surface": f"{tool}-{width}", "opened": opened, **measure_overflow(page)})  # type: ignore[index]
            record["touch"].append({"surface": f"{tool}-{width}", "opened": opened, **measure_touch(page)})  # type: ignore[index]
    finally:
        context.close()
    return record


def main() -> int:
    started = time.time()
    report: dict[str, object] = {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dist": str(DIST),
        "shots": str(OUT),
        "clsGate": CLS_GATE,
        "ok": False,
    }
    if not (DIST / "index.html").is_file():
        report["error"] = "dist/index.html is missing; run the production build first"
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 2

    errors: list[dict[str, str]] = []
    external_url = os.environ.get("FORMA_AUDIT_URL", "").strip()
    port = pick_port()
    url = (external_url.rstrip("/") + "/") if external_url else f"http://127.0.0.1:{port}/"
    log(f"preview {url} (dist={DIST})")
    server = None
    browser = None
    try:
        if not external_url:
            server = start_preview(port)
        if not wait_for_server(url):
            report["error"] = "vite preview did not answer in time"
            print(json.dumps(report, indent=2, ensure_ascii=False))
            return 2
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(
                channel="chrome",
                headless=not HEADED,
                args=["--no-first-run", "--disable-background-networking", "--disable-sync", "--disable-features=Translate"],
            )
            try:
                log("desktop 1440x900 light")
                desktop = run_desktop_flow(browser, url, errors)
                log("laptop 1280x720 light")
                laptop = run_laptop_flow(browser, url, errors)
                log("laptop 1366x768 warm dark")
                wide_dark = run_wide_dark_flow(browser, url, errors)
                log("mobile 420x844")
                mobile_420 = run_mobile_flow(browser, url, 420, 844, "mobile-420", errors)
                log("mobile 320x568")
                mobile_320 = run_mobile_flow(browser, url, 320, 568, "mobile-320", errors)
            finally:
                browser.close()
                browser = None
    except Exception as error:  # noqa: BLE001 - one readable JSON even on launch failure.
        report["error"] = f"{type(error).__name__}: {error}"
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 2
    finally:
        if browser is not None:
            try:
                browser.close()
            except Exception:
                pass
        if server is not None:
            stop_preview(server)

    boot = desktop.get("boot", {})
    cold = desktop.get("coldCls", {})
    cls_rows = desktop.get("cls", [])
    overflow_rows = [
        *desktop.get("overflow", []),
        *laptop.get("overflow", []),
        *wide_dark.get("overflow", []),
        *mobile_420.get("overflow", []),
        *mobile_320.get("overflow", []),
    ]
    dock_rows = [*desktop.get("dock", []), *laptop.get("dock", []), *wide_dark.get("dock", [])]
    touch_rows = [*mobile_420.get("touch", []), *mobile_320.get("touch", [])]
    violations = [
        {**item, "surface": row.get("surface")}
        for row in touch_rows
        for item in (row.get("violations") or [])
    ]
    owned = [item for item in violations if item.get("owned")]
    chrome = [item for item in violations if not item.get("owned")]
    view_order = desktop.get("plan", {}).get("views", [])
    expected_views = ["diagram", "planning", "blocks", "kanban", "calendar", "mindmap"]
    providers = desktop.get("providers", {})
    clear = desktop.get("clear", {})
    after_reload = clear.get("afterReload", {})
    theme_after = desktop.get("theme", {})

    checks = {
        "bootLight": boot.get("theme") == "light",
        "vellumCanvas": boot.get("canvasToken") == LIGHT_CANVAS or boot.get("canvasHtml") == LIGHT_CANVAS,
        "zeroPurple": len(desktop.get("purple") or []) == 0 and len(wide_dark.get("purple") or []) == 0,
        "threeCards": boot.get("cards") == 3,
        "carryoverTasks": bool(boot.get("carryRows"))
        and bool(re.search(r"(?<!\d)2(?!\d)", (boot.get("loopText") or [""])[0])),
        "sampleBanner": bool(boot.get("banner")) and bool(boot.get("clearButton")),
        "livingDesk": bool(boot.get("livingDesk")),
        "coldCls": bool(cold.get("pass")),
        "flowCls": all(row.get("pass") for row in cls_rows),
        "overflow": all(row.get("overflow") == 0 and not row.get("offenders") for row in overflow_rows),
        "dock": all(not row.get("overlaps") for row in dock_rows if row.get("present")),
        "touchTargets": len(owned) == 0,
        "mobileSurfaces": all(
            bool(row.get("opened"))
            for row in touch_rows
            if str(row.get("surface", "")).split("-")[0] in {"day", "ledger", "project", "matrix", "media", "room", "map"}
        ),
        "pageErrors": len([item for item in errors if item.get("kind") == "pageerror"]) == 0,
        "consoleErrors": len([item for item in errors if item.get("kind") == "error"]) == 0,
        "carryMoved": bool(desktop.get("carry", {}).get("clicked")),
        "quickMagic": bool(desktop.get("quickMagic", {}).get("clicked"))
        and bool(desktop.get("quickMagic", {}).get("surfaceOpen"))
        and "38" in str(desktop.get("quickMagic", {}).get("label") or ""),
        "ledgerDetails": bool(desktop.get("ledgerDetails", {}).get("clicked"))
        and desktop.get("ledgerDetails", {}).get("expanded") == "true",
        "instrumentOpen": all(
            bool(desktop.get(key, {}).get("open") if isinstance(desktop.get(key), dict) else desktop.get(key))
            for key in ("day", "plan", "matrix", "media", "open-room", "open-map", "quotes")
        ),
        "providers": providers.get("open") is True
        and int(providers.get("pills") or 0) >= 9
        and int(providers.get("selects") or 0) == 0,
        "sixPlanViews": view_order == expected_views,
        "themeToggle": theme_after.get("afterToggle") == "dark",
        "warmDark": wide_dark.get("theme") == "dark"
        and wide_dark.get("canvas") not in (LIGHT_CANVAS, "")
        and wide_dark.get("canvasHtml") not in (LIGHT_CANVAS, ""),
        "clearAndReload": clear.get("clicked") is True
        and clear.get("cards") == 0
        and int(after_reload.get("cards") or 0) == 0
        and int(after_reload.get("banner") or 0) == 0
        and bool(after_reload.get("input"))
        and bool(after_reload.get("compass")),
        "shots": len(desktop.get("shots", [])) + len(laptop.get("shots", []))
        + len(mobile_420.get("shots", [])) + len(mobile_320.get("shots", [])) >= 12,
    }

    report.update(
        {
            "ok": all(checks.values()),
            "strictOk": all(checks.values()) and len(chrome) == 0,
            "checks": checks,
            "boot": boot,
            "coldCls": cold,
            "cls": cls_rows,
            "overflow": overflow_rows,
            "dock": dock_rows,
            "touch": {
                "violations": violations,
                "owned": owned,
                "chrome": chrome,
                "chromeViolations": len(chrome),
                "pointerCoarse": {row.get("surface"): row.get("pointerCoarse") for row in touch_rows},
            },
            "providers": providers,
            "planViews": view_order,
            "theme": theme_after,
            "quickMagic": desktop.get("quickMagic"),
            "ledgerDetails": desktop.get("ledgerDetails"),
            "carry": desktop.get("carry"),
            "clear": clear,
            "errors": errors,
            "screenshots": sorted([
                *desktop.get("shots", []),
                *laptop.get("shots", []),
                *mobile_420.get("shots", []),
                *mobile_320.get("shots", []),
            ]),
            "durationMs": int((time.time() - started) * 1000),
        }
    )
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
