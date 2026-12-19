#!/usr/bin/env python3
"""Live end-to-end browser verification & benchmark gate for Forma (Burn The Chat).

`--visual` (or FORMA_VERIFY_VISUAL=1) runs the geometric human-design veto gate
instead of this benchmark: three viewports, light/dark, reduced motion, rest and
scrolled, 0 px floating occlusion, overflow, CLS, native select, and console/HTTP.
"""
from __future__ import annotations

import gzip
import http.server
import json
import os
import pathlib
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

from datetime import datetime, timezone

from playwright.sync_api import Browser, Locator, Page, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
ARTIFACTS = pathlib.Path(os.environ.get("FORMA_LIVE_SHOTS") or tempfile.mkdtemp(prefix="forma-live-"))
def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


RUST_PORT = pick_free_port()
PREVIEW_PORT = pick_free_port()
CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
RAF_FRAMES = 20
RAF_DROPPED_60HZ_MS = 25.0
RAF_WORK_BUDGET_120HZ_MS = 8.33
PROD_COLD_RUNS = 3

# LOT 21 correction: canned OpenUI program served by the local mock gateway
# in the real-key Live e2e phase (step 11). Only the upstream model is
# mocked — Rust proxy, SSE transport, parser and Renderer are all real.
LIVE_MOCK_KEY = "live-harness-test-key"
LIVE_MOCK_PROGRAM = (
    "root = Surface([head, panel])\n"
    'head = SurfaceHeader("Live Gateway Check", "Live")\n'
    'panel = ControlPanel("Live metrics", [m1])\n'
    'm1 = MetricTile("Live metric", "$9,900", "Streamed via server key", "positive")\n'
)


class MockGatewayHandler(http.server.BaseHTTPRequestHandler):
    """OpenAI-compatible SSE mock: records path/auth/body, streams the program."""

    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002 - stdlib signature
        pass

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length > 0 else b""
        self.server.captured_requests.append(  # type: ignore[attr-defined]
            {
                "path": self.path,
                "authorization": self.headers.get("Authorization") or "",
                "body": body.decode("utf-8", errors="replace"),
            }
        )
        program: str = self.server.mock_program  # type: ignore[attr-defined]
        payload = "".join(
            f"data: {json.dumps({'choices': [{'delta': {'content': chunk}}]})}\n\n"
            for chunk in program.splitlines(keepends=True)
        ) + "data: [DONE]\n\n"
        encoded = payload.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(encoded)
        self.wfile.flush()

# Two real animation frames prove the browser has committed and painted the
# reactive update. Never replaced by a fixed sleep inside a timed span.
TWO_RAF_JS = """async () => {
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}"""

# React 19 controlled <input type="range"> ignores a plain `el.value = v`
# assignment, so the native prototype setter is required to make onChange fire.
RAF_SWEEP_JS = """async ({ label, start, step, frames: frameCount }) => {
  const input = document.querySelector(`input[aria-label="${label}"]`);
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`Missing range input: ${label}`);
  }
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  if (!descriptor || typeof descriptor.set !== "function") {
    throw new Error("Missing HTMLInputElement native value setter");
  }
  const errors = [];
  const onError = (event) => errors.push(String(event.message || event.error || "unknown error"));
  window.addEventListener("error", onError);
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())));
  const flushWork = () =>
    new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve(undefined);
      ch.port2.postMessage(null);
    });
  const samples = [];
  const workSamples = [];
  try {
    await nextFrame();
    // LOT 13 hard gate, hardened by the LOT 21 flake post-mortem: 6 warm-up
    // frames (never sampled) so JIT/GC from the preceding interaction cannot
    // pollute the steady-state 120 Hz sweep. A single 45ms GC pause inside
    // the sampled window otherwise reads as a false 120 Hz regression while
    // the p50 work stays healthy (~3ms).
    for (let warm = 0; warm < 6; warm += 1) await nextFrame();
    for (let index = 0; index < frameCount; index += 1) {
      const value = start + index * step;
      const started = performance.now();
      descriptor.set.call(input, String(value));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await flushWork();
      void input.getBoundingClientRect();
      const workDone = performance.now();
      workSamples.push(workDone - started);
      const ended = await nextFrame();
      samples.push(ended - started);
    }
    await nextFrame();
  } finally {
    window.removeEventListener("error", onError);
  }
  return { frames: samples, work: workSamples, errors };
}"""


# Settle helper: wait for every finite CSS animation/transition to finish, then
# one frame. Infinite indicator pulses are ignored so this can never hang. Used
# before screenshots and before timed measurements (so Playwright's stable-box
# actionability wait never folds an entrance animation into the metric).
SETTLE_ANIMATIONS_JS = """async () => {
  const animations = typeof document.getAnimations === "function" ? document.getAnimations() : [];
  const finite = animations.filter((animation) => {
    if (animation.playState === "paused") return false;
    const timing = animation.effect?.getComputedTiming();
    return !!timing && Number.isFinite(timing.endTime);
  });
  await Promise.race([
    Promise.all(finite.map((animation) => animation.finished.catch(() => undefined))),
    new Promise((resolve) => setTimeout(resolve, 1000)),
  ]);
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}"""


def wait_http(url: str, timeout: float = 20.0, proc: subprocess.Popen | None = None) -> float:
    t0 = time.perf_counter()
    deadline = t0 + timeout
    last_err = None
    while time.perf_counter() < deadline:
        if proc is not None and proc.poll() is not None:
            raise RuntimeError(f"Server exited early with code {proc.returncode} while waiting for {url}")
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return (time.perf_counter() - t0) * 1000.0
        except Exception as exc:
            last_err = exc
        time.sleep(0.15)
    raise RuntimeError(f"Timeout waiting for {url}: {last_err}")


def fetch_json(url: str) -> dict:
    with urllib.request.urlopen(url, timeout=2.0) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _read_workspaces_local_or_rust(page: Page) -> list[dict]:
    try:
        local = page.evaluate("() => JSON.parse(localStorage.getItem('forma-workspaces-v1') || '[]')")
        if isinstance(local, list) and local:
            return local
    except Exception:
        pass
    try:
        payload = fetch_json(f"http://127.0.0.1:{RUST_PORT}/api/workspaces")
        return list(payload.get("workspaces", []))
    except Exception:
        return []


def wait_for_workspace_state(page: Page, workspace_id: str, key: str, value: object, timeout: float = 4.0) -> None:
    """Wait until local mirror or Rust persisted a workspace state field."""
    deadline = time.perf_counter() + timeout
    while time.perf_counter() < deadline:
        for item in _read_workspaces_local_or_rust(page):
            state = item.get("state") or {}
            if item.get("id") == workspace_id and state.get(key) == value:
                return
        time.sleep(0.05)
    raise AssertionError(f"Never persisted {workspace_id}.{key}={value!r}")


def find_workspace_id_by_title(page: Page, title: str, timeout: float = 4.0) -> str:
    """Discover newest workspace id by title across localStorage mirror and Rust."""
    deadline = time.perf_counter() + timeout
    while time.perf_counter() < deadline:
        for item in _read_workspaces_local_or_rust(page):
            if item.get("title") == title:
                return str(item["id"])
        time.sleep(0.05)
    raise AssertionError(f"Never persisted a workspace titled {title!r}")


def wait_for_workspace_first(page: Page, workspace_id: str, timeout: float = 4.0) -> None:
    """Reload restores the newest workspace; wait for that write to land."""
    deadline = time.perf_counter() + timeout
    while time.perf_counter() < deadline:
        items = _read_workspaces_local_or_rust(page)
        if items and items[0].get("id") == workspace_id:
            return
        time.sleep(0.05)
    raise AssertionError(f"Never made {workspace_id} the newest workspace")


def read_rss_mb(pid: int) -> float:
    out = subprocess.check_output(["ps", "-o", "rss=", "-p", str(pid)], text=True).strip()
    return round(int(out) / 1024.0, 2) if out else 0.0


def kill_group(proc: subprocess.Popen | None) -> None:
    if proc is None:
        return
    if proc.poll() is None:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    try:
        proc.wait(timeout=3)
    except Exception:
        pass


def assert_zero_dock_occlusion(page: Page, label: str, check_above_fold: bool = True) -> None:
    """Veto #1: dock & topbar MUST NEVER overlap any visible control in <article>."""
    overlaps = page.evaluate("""(checkAboveFold) => {
      const dock = document.querySelector('.forma-dock-shell')?.parentElement;
      const header = document.querySelector('header');
      const scroller = document.querySelector('main')?.parentElement;
      if (!dock || !header || !scroller) return ['missing layout landmarks'];
      const dockRect = dock.getBoundingClientRect();
      const headRect = header.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const issues = [];
      if (scrollerRect.bottom > dockRect.top + 1) {
        issues.push(`scroller bottom ${scrollerRect.bottom.toFixed(1)} > dock top ${dockRect.top.toFixed(1)}`);
      }
      if (scrollerRect.top < headRect.bottom - 1) {
        issues.push(`scroller top ${scrollerRect.top.toFixed(1)} < header bottom ${headRect.bottom.toFixed(1)}`);
      }
      if (!checkAboveFold) return issues;
      const controls = [...document.querySelectorAll('article input, article button, article [role="radio"], article [role="checkbox"], article [role="slider"]')];
      for (const el of controls) {
        if (el.closest('[inert]') || el.closest('.forma-liquid-expand[data-open="false"]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        // Clip-aware: a control straddling the scrollport bottom is CLIPPED by
        // the scroller, not painted over the (in-flow) dock. Only the visible
        // intersection with the scrollport can ever be occluded.
        const visTop = Math.max(r.top, scrollerRect.top);
        const visBottom = Math.min(r.bottom, scrollerRect.bottom);
        if (visBottom - visTop <= 0) continue;
        if (visBottom > dockRect.top + 1 && visTop < dockRect.bottom) {
          issues.push(`control ${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 32)} overlaps dock`);
        }
      }
      return issues;
    }""", check_above_fold)
    assert overlaps == [], f"Veto #1 occlusion failed ({label}): {overlaps}"


def assert_no_duplicate_copy_buttons(page: Page, label: str) -> None:
    """Veto #3: Never repeat Copy buttons on one surface."""
    count = page.evaluate("""() => {
      return [...document.querySelectorAll('article button')]
        .filter((b) => /^copy\\b/i.test((b.textContent || '').trim())).length;
    }""")
    assert count <= 1, f"Veto #3 duplicate Copy button ({label}): found {count}"


def assert_single_primary_cta(page: Page, label: str) -> None:
    """Veto #3 hard gate (LOT 13): at most one visible primary CTA per surface.

    Inside <article>, every visible <button> whose computed backgroundColor
    resolves the --accent token counts (radio/checkbox/combobox controls and
    inert collapsed liquid-expand composers are not primary CTAs). The count
    must stay <= 1 so SurfaceHeader's secondary Copy button (surface-alt)
    never competes with ActionStrip's single primary button.
    """
    result = page.evaluate("""() => {
      const probe = document.createElement('span');
      probe.style.backgroundColor = 'var(--accent)';
      probe.style.display = 'none';
      document.documentElement.appendChild(probe);
      const accent = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const article = document.querySelector('article');
      if (!article) return { accent, count: -1, labels: ['missing <article>'] };
      const labels = [];
      for (const el of article.querySelectorAll('button')) {
        const role = el.getAttribute('role');
        if (role === 'radio' || role === 'checkbox' || role === 'combobox') continue;
        if (el.closest('[inert]')) continue;
        if (el.closest('.forma-liquid-expand[data-open="false"]')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        if (typeof el.checkVisibility === 'function'
          && !el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })) continue;
        if (style.backgroundColor !== accent) continue;
        labels.push((el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 48));
      }
      return { accent, count: labels.length, labels };
    }""")
    assert isinstance(result, dict), f"Single-primary-CTA probe malformed ({label}): {result!r}"
    assert result.get("accent") in {"rgb(6, 7, 11)", "rgb(248, 250, 252)", "rgb(255, 255, 255)"}, (
        f"--accent must resolve to Luminous Kinetic Studio tokens in light or dark ({label}): {result.get('accent')!r}"
    )
    assert int(result.get("count", -1)) <= 1, (
        f"Veto #3 single primary CTA failed ({label}): {result.get('count')} accent buttons {result.get('labels')!r} at {result.get('accent')!r}"
    )


def assert_column_balance(page: Page, label: str) -> None:
    """Veto #2 (desktop 1440px): every 2-column grid in <article> stays height-balanced.

    Heights are grouped by column (distinct left offsets, summed per column)
    so single-row panels and multi-row 2-column grids are both covered;
    min/max must be >= 0.65, i.e. no column may leave a >35% dead void.
    """
    issues = page.evaluate("""() => {
      const issues = [];
      let checked = 0;
      for (const grid of document.querySelectorAll('article .grid')) {
        const cols = getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).filter(Boolean);
        if (cols.length !== 2 || cols[0] === 'none') continue;
        const kids = [...grid.children].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        if (kids.length < 2) continue;
        const byLeft = new Map();
        for (const kid of kids) {
          const r = kid.getBoundingClientRect();
          const key = Math.round(r.left);
          byLeft.set(key, (byLeft.get(key) || 0) + r.height);
        }
        if (byLeft.size !== 2) continue;
        const heights = [...byLeft.values()];
        const minH = Math.min(...heights);
        const maxH = Math.max(...heights);
        if (!maxH) continue;
        checked += 1;
        if (minH / maxH < 0.65) {
          const name = String(grid.className || 'grid').slice(0, 48);
          issues.push(`${name}: column heights ${heights.map((h) => h.toFixed(0)).join(' vs ')} ratio ${(minH / maxH).toFixed(2)} < 0.65`);
        }
      }
      if (checked === 0) issues.push('no 2-column grid found in <article>');
      return issues;
    }""")
    assert issues == [], f"Veto #2 column balance failed ({label}): {issues}"


def assert_no_orphan_metric_tiles(page: Page, label: str, require_three_grid: bool = True) -> None:
    """Veto #2 (mobile 420px): no 3-tile metric grid may strand a half-width orphan.

    A grid with exactly 3 visible children that wraps 2+1, where the lone
    last-row tile is narrower than 75% of the grid (an empty half beside it),
    fails. A 1-column stack (each tile full-width) or a 3-across row passes.
    LOT 26: deliberately 2-KPI surfaces (sprint) pass require_three_grid=False —
    the wrap logic still runs if any 3-tile grid is present.
    """
    issues = page.evaluate("""(requireThree) => {
      const issues = [];
      let checked = 0;
      for (const grid of document.querySelectorAll('article .grid')) {
        const kids = [...grid.children].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        if (kids.length !== 3) continue;
        checked += 1;
        const gridW = grid.getBoundingClientRect().width;
        if (!gridW) continue;
        const rows = [];
        const sorted = [...kids].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        for (const kid of sorted) {
          const r = kid.getBoundingClientRect();
          const row = rows.find((candidate) => Math.abs(candidate.top - r.top) < 4);
          if (row) row.items.push(r);
          else rows.push({ top: r.top, items: [r] });
        }
        if (rows.length < 2 || rows[0].items.length < 2) continue;
        const last = rows[rows.length - 1].items;
        if (last.length !== 1) continue;
        if (last[0].width < gridW * 0.75) {
          issues.push(`3-tile grid wraps ${rows.map((row) => row.items.length).join('+')} with lone last tile ${last[0].width.toFixed(0)}px of ${gridW.toFixed(0)}px grid`);
        }
      }
      if (checked === 0 && requireThree) issues.push('no 3-tile metric grid found in <article>');
      return issues;
    }""", require_three_grid)
    assert issues == [], f"Veto #2 orphan metric tile failed ({label}): {issues}"


def assert_min_font_size(page: Page, label: str) -> None:
    """Typography floor: visible text in <main>, <header> and the dock (plus
    visible SVG <text>) must never drop below 12px (11.5px tolerance)."""
    issues = page.evaluate("""() => {
      const issues = [];
      const seen = new Set();
      const check = (el) => {
        if (seen.has(el)) return;
        seen.add(el);
        const text = (el.textContent || '').trim();
        if (!text) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return;
        if (parseFloat(style.opacity) === 0) return;
        let size = parseFloat(style.fontSize);
        if (el.namespaceURI === 'http://www.w3.org/2000/svg') {
          const tag = el.tagName.toLowerCase();
          if (tag !== 'text' && tag !== 'tspan') return;
          if (Number.isFinite(size) && typeof el.getScreenCTM === 'function') {
            const ctm = el.getScreenCTM();
            if (ctm) {
              const ctmScale = Math.min(Math.hypot(ctm.a, ctm.b), Math.hypot(ctm.c, ctm.d));
              if (Number.isFinite(ctmScale) && ctmScale > 0) size *= ctmScale;
            }
          }
        }
        if (!Number.isFinite(size) || size >= 11.5) return;
        issues.push(`${el.tagName.toLowerCase()} "${text.slice(0, 40)}" at ${size.toFixed(1)}px`);
      };
      for (const el of document.querySelectorAll('main *, header *, .forma-dock-shell *')) check(el);
      for (const el of document.querySelectorAll('main svg text, header svg text, .forma-dock-shell svg text')) check(el);
      return issues.slice(0, 12);
    }""")
    assert issues == [], f"Typography floor failed ({label}): {issues}"


def assert_dark_monochrome(page: Page, label: str) -> None:
    """Luminous Kinetic dark stage: body #000000, --signal #38BDF8, domain backdrop present."""
    state = page.evaluate("""() => {
      const article = document.querySelector('article');
      const backdrop = document.querySelector('[data-testid="tool-theme-backdrop"], [data-testid="rgb-pixel-backdrop"]');
      return {
        body: getComputedStyle(document.body).backgroundColor,
        article: article ? getComputedStyle(article).backgroundColor : '',
        signal: getComputedStyle(document.documentElement).getPropertyValue('--signal').trim().toLowerCase(),
        hasBackdrop: !!backdrop,
      };
    }""")
    assert isinstance(state, dict), f"Dark luminous state missing ({label})"
    assert state.get("body") == "rgb(0, 0, 0)", (
        f"Dark body must be pure obsidian rgb(0, 0, 0) ({label}): {state.get('body')!r}"
    )
    assert state.get("signal") in {"#38bdf8", "rgb(56, 189, 248)"}, (
        f"Dark --signal must resolve to #38bdf8 ({label}): {state.get('signal')!r}"
    )
    assert state.get("hasBackdrop") is True, f"Dark stage must render ambient backdrop ({label})"


def assert_no_monospace_kpis(page: Page, label: str) -> None:
    """Zero-monospace KPIs: digit/currency text in <main>, the dock and dialogs
    must never use a mono font stack. <code> (the LiveConnectModal CLI command)
    and #forma-inspector are the only sanctioned mono surfaces."""
    issues = page.evaluate("""() => {
      const banned = ['jetbrains', 'ui-monospace', 'sf mono', 'menlo', 'consolas', 'courier', 'monospace'];
      const kpiText = /\\d|[$€%]/;
      const roots = [...document.querySelectorAll('main, .forma-dock-shell, [role="dialog"]')];
      const seen = new Set();
      const issues = [];
      const directText = (el) => {
        if (el.namespaceURI && el.namespaceURI.includes('svg')) return el.textContent || '';
        let text = '';
        for (const node of el.childNodes) {
          if (node.nodeType === 3) text += node.textContent || '';
        }
        return text;
      };
      const check = (el) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (el.closest && (el.closest('#forma-inspector') || el.closest('code'))) return;
        const text = directText(el).trim();
        if (!text || !kpiText.test(text)) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return;
        const family = (style.fontFamily || '').toLowerCase();
        if (banned.some((name) => family.includes(name))) {
          issues.push(`${el.tagName.toLowerCase()} "${text.slice(0, 40)}" font-family=${family.slice(0, 80)}`);
        }
      };
      for (const root of roots) {
        check(root);
        for (const el of root.querySelectorAll('*')) check(el);
      }
      return issues.slice(0, 12);
    }""")
    assert issues == [], f"Monospace KPI leak ({label}): {issues}"


def assert_inspector_code_uses_monospace(page: Page, label: str) -> None:
    """Mono is preserved strictly for code: the OpenUI Lang stream inside
    #forma-inspector (including the `root = Surface` line) must resolve to a
    mono font stack."""
    fonts = page.evaluate("""() => {
      const inspector = document.querySelector('#forma-inspector');
      if (!inspector || inspector.getAttribute('data-open') !== 'true') return [];
      return [...inspector.querySelectorAll('*')]
        .filter((el) => (el.textContent || '').includes('root = Surface'))
        .map((el) => (getComputedStyle(el).fontFamily || '').toLowerCase());
    }""")
    assert any("jetbrains" in family or "monospace" in family for family in fonts), (
        f"Inspector code stream must use monospace ({label}): {fonts}"
    )


def travel_lens_states(page: Page, container_selector: str) -> list:
    """Visible (>10px) travel lenses under a container selector, with transforms."""
    result = page.evaluate("""(selector) => {
      const els = [...document.querySelectorAll(`${selector} [data-testid="forma-travel-lens"]`)];
      return els.map((el) => {
        const rect = el.getBoundingClientRect();
        return { width: rect.width, height: rect.height, transform: getComputedStyle(el).transform };
      }).filter((state) => state.width > 10 && state.height > 10);
    }""", container_selector)
    return result if isinstance(result, list) else []


def assert_travel_lens_visible(page: Page, label: str, container_selector: str) -> str:
    """Geste 1: a >10px travel lens exists under the container; returns its transform."""
    deadline = time.perf_counter() + 4.0
    while time.perf_counter() < deadline:
        states = travel_lens_states(page, container_selector)
        if states:
            return str(states[0].get("transform") or "")
        time.sleep(0.05)
    raise AssertionError(f"Travel lens missing or <=10px ({label}, selector={container_selector!r})")


def wait_travel_lens_transform_changed(
    page: Page, label: str, container_selector: str, before_transform: str
) -> str:
    """Geste 1: clicking a second option glides the lens to a new computed transform."""
    deadline = time.perf_counter() + 4.0
    while time.perf_counter() < deadline:
        states = travel_lens_states(page, container_selector)
        current = str(states[0].get("transform") or "") if states else ""
        if current and current != before_transform:
            return current
        time.sleep(0.05)
    raise AssertionError(f"Travel lens transform did not update ({label}): still {before_transform!r}")


def assert_hold_to_lens(page: Page, label: str, slider_label: str) -> None:
    """Geste 2: thumb rests at ~18px, morphs into its capsule while held
    (data-dragging="true"), and clears to "false" on pointerup."""
    rest_width = page.evaluate("""(sliderLabel) => {
      const input = document.querySelector(`input[type="range"][aria-label="${sliderLabel}"]`);
      const wrap = input?.closest('[data-testid="forma-range"]');
      const thumb = wrap?.querySelector('[data-testid="forma-range-thumb"]');
      if (!input || !wrap || !thumb) return null;
      const rect = thumb.getBoundingClientRect();
      const width = rect.width;
      input.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      }));
      return width;
    }""", slider_label)
    assert rest_width is not None, f"Hold-to-Lens range/thumb missing ({label}, slider={slider_label!r})"
    assert abs(float(rest_width) - 18.0) <= 2.0, f"Range thumb must rest at ~18px ({label}): {rest_width}px"
    # LOT 13 hard gate: the thumb itself never animates `left` (inline style
    # stays empty, transition list excludes `left`); its carrier (.forma-range-
    # carrier) rides GPU transform — inline translate3d computing to matrix().
    thumb_state = page.evaluate("""(sliderLabel) => {
      const input = document.querySelector(`input[type="range"][aria-label="${sliderLabel}"]`);
      const thumb = input?.closest('[data-testid="forma-range"]')?.querySelector('[data-testid="forma-range-thumb"]');
      const carrier = thumb?.parentElement || null;
      return {
        inlineLeft: thumb ? thumb.style.left : null,
        transitionProperty: thumb ? getComputedStyle(thumb).transitionProperty : '',
        carrierInlineTransform: carrier ? carrier.style.transform : '',
        carrierComputedTransform: carrier ? getComputedStyle(carrier).transform : '',
      };
    }""", slider_label)
    assert isinstance(thumb_state, dict), f"Range thumb probe malformed ({label}): {thumb_state!r}"
    assert thumb_state.get("inlineLeft") == "", (
        f"Range thumb must keep inline style.left empty (no left animation) ({label}): {thumb_state!r}"
    )
    transition_props = [prop.strip() for prop in str(thumb_state.get("transitionProperty") or "").split(",")]
    assert "left" not in transition_props, (
        f"Range thumb transition must NOT animate `left` ({label}): {thumb_state!r}"
    )
    assert str(thumb_state.get("carrierInlineTransform") or "").startswith("translate3d("), (
        f"Range carrier must move via inline translate3d ({label}): {thumb_state!r}"
    )
    assert str(thumb_state.get("carrierComputedTransform") or "").startswith("matrix("), (
        f"Range carrier computed transform must be a GPU matrix() ({label}): {thumb_state!r}"
    )
    try:
        page.wait_for_function(
            """(sliderLabel) => {
              const wrap = document.querySelector(`input[type="range"][aria-label="${sliderLabel}"]`)?.closest('[data-testid="forma-range"]');
              return wrap?.getAttribute('data-dragging') === 'true';
            }""",
            arg=slider_label,
            timeout=4000,
            polling="raf",
        )
    except Exception as exc:
        snap = page.evaluate("""(sliderLabel) => {
          const input = document.querySelector(`input[type="range"][aria-label="${sliderLabel}"]`);
          const wrap = input?.closest('[data-testid="forma-range"]');
          return {
            found: !!input,
            disabled: input?.disabled,
            value: input?.value,
            dragging: wrap?.getAttribute('data-dragging'),
            settling: wrap?.getAttribute('data-settling'),
            activeTag: document.activeElement?.tagName,
            activeLabel: document.activeElement?.getAttribute('aria-label'),
          };
        }""", slider_label)
        raise AssertionError(f"Hold-to-Lens data-dragging timeout ({label}): {snap!r}") from exc
    try:
        page.wait_for_function(
            """(sliderLabel) => {
              const thumb = document.querySelector(`input[type="range"][aria-label="${sliderLabel}"]`)?.closest('[data-testid="forma-range"]')?.querySelector('[data-testid="forma-range-thumb"]');
              return !!thumb && thumb.getBoundingClientRect().width > 28;
            }""",
            arg=slider_label,
            timeout=4000,
            polling="raf",
        )
    except Exception as exc:
        snap = page.evaluate("""(sliderLabel) => {
          const wrap = document.querySelector(`input[type="range"][aria-label="${sliderLabel}"]`)?.closest('[data-testid="forma-range"]');
          const thumb = wrap?.querySelector('[data-testid="forma-range-thumb"]');
          return {
            dragging: wrap?.getAttribute('data-dragging'),
            rectW: thumb?.getBoundingClientRect().width,
            cssW: thumb ? getComputedStyle(thumb).width : null,
            transform: thumb ? getComputedStyle(thumb).transform : null,
          };
        }""", slider_label)
        raise AssertionError(f"Hold-to-Lens thumb width timeout ({label}): {snap!r}") from exc
    page.evaluate("""(sliderLabel) => {
      const input = document.querySelector(`input[type="range"][aria-label="${sliderLabel}"]`);
      input?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: 1 }));
    }""", slider_label)
    page.wait_for_function(
        """(sliderLabel) => {
          const wrap = document.querySelector(`input[type="range"][aria-label="${sliderLabel}"]`)?.closest('[data-testid="forma-range"]');
          return wrap?.getAttribute('data-dragging') === 'false';
        }""",
        arg=slider_label,
        timeout=4000,
        polling="raf",
    )


def wait_for_liquid_expand(page: Page, expected_open: bool) -> None:
    """Geste 3: wait for .forma-liquid-expand zones to reach the expected data-open state."""
    page.wait_for_function(
        """(expectedOpen) => {
          const els = [...document.querySelectorAll('.forma-liquid-expand')];
          if (!els.length) return false;
          return expectedOpen
            ? els.some((el) => el.getAttribute('data-open') === 'true')
            : els.every((el) => el.getAttribute('data-open') === 'false');
        }""",
        arg=expected_open,
        timeout=4000,
        polling="raf",
    )


def install_optical_wave_probe(page: Page) -> None:
    """Geste 4 probe: record every transient optical wave (vars + host) via a
    MutationObserver, so a ~650ms emission can never be missed between the
    click and the next poll."""
    page.evaluate("""() => {
      window.__formaWaveSamples = [];
      window.__formaWaveObserver?.disconnect();
      const record = (node) => {
        if (!(node instanceof Element)) return;
        const waves = node.matches('[data-testid="forma-optical-wave"]')
          ? [node]
          : [...node.querySelectorAll('[data-testid="forma-optical-wave"]')];
        for (const wave of waves) {
          const computed = getComputedStyle(wave);
          window.__formaWaveSamples.push({
            scale: (wave.style.getPropertyValue('--wave-scale') || computed.getPropertyValue('--wave-scale') || '').trim(),
            dur: (wave.style.getPropertyValue('--wave-dur') || computed.getPropertyValue('--wave-dur') || '').trim(),
            inWaveHost: !!wave.closest('.forma-wave-host'),
            inWaveRow: !!wave.closest('.forma-wave-row'),
          });
        }
      };
      window.__formaWaveObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const node of mutation.addedNodes) record(node);
        }
      });
      window.__formaWaveObserver.observe(document.body, { childList: true, subtree: true });
    }""")


def stop_optical_wave_probe(page: Page) -> None:
    page.evaluate("() => { window.__formaWaveObserver?.disconnect(); }")


def optical_wave_samples(page: Page) -> list:
    result = page.evaluate("() => window.__formaWaveSamples ?? []")
    return result if isinstance(result, list) else []


def wait_for_optical_wave_sample(page: Page, label: str) -> dict:
    """Geste 4: a wave was emitted inside its host with --wave-scale and --wave-dur set."""
    page.wait_for_function(
        "() => (window.__formaWaveSamples ?? []).length > 0",
        timeout=4000,
        polling="raf",
    )
    samples = optical_wave_samples(page)
    assert samples, f"Optical wave was never emitted ({label})"
    sample = samples[0]
    assert isinstance(sample, dict), f"Optical wave sample malformed ({label}): {sample!r}"
    assert sample.get("scale"), f"Optical wave --wave-scale missing ({label}): {sample!r}"
    assert sample.get("dur"), f"Optical wave --wave-dur missing ({label}): {sample!r}"
    assert sample.get("inWaveHost") or sample.get("inWaveRow"), (
        f"Optical wave emitted outside its host ({label}): {sample!r}"
    )
    return sample


def wait_for_optical_wave_cleanup(page: Page, label: str) -> None:
    """Geste 4: the wave cleans itself up (count returns to 0, well within timeout)."""
    page.wait_for_function(
        "() => document.querySelectorAll('[data-testid=\"forma-optical-wave\"]').length === 0",
        timeout=4000,
        polling="raf",
    )
    stop_optical_wave_probe(page)


def install_generation_blueprint_probe(page: Page) -> None:
    """Blueprint probe: record every GenerationBlueprint mount via a
    MutationObserver. The blueprint lives only until the first usable SSE
    chunk (Rust paces lines ~18ms apart), so a JS-side observer — like the
    optical-wave probe above — captures it deterministically even while the
    Python route handler briefly delays /api/stream headers."""
    page.evaluate("""() => {
      window.__formaBlueprintSamples = [];
      window.__formaBlueprintObserver?.disconnect();
      const snapshot = () => {
        const el = document.querySelector('[data-testid="forma-generation-blueprint"]');
        if (!el) return;
        const sample = {
          backdropCount: el.querySelectorAll('[data-testid="rgb-pixel-backdrop"]').length,
          engineCount: el.querySelectorAll('[data-testid="receipt-engine"]').length,
          statusCount: el.querySelectorAll('[role="status"]').length,
          stage: el.dataset.stage,
          controls: el.querySelectorAll('input,[role=slider],[role=progressbar]').length,
          text: (el.querySelector('[role="status"]')?.textContent || '').trim(),
        };
        const key = JSON.stringify(sample);
        if (!(window.__formaBlueprintSamples || []).some((entry) => JSON.stringify(entry) === key)) {
          window.__formaBlueprintSamples.push(sample);
        }
      };
      snapshot();
      window.__formaBlueprintObserver = new MutationObserver(() => snapshot());
      window.__formaBlueprintObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    }""")


def stop_generation_blueprint_probe(page: Page) -> None:
    page.evaluate("() => { window.__formaBlueprintObserver?.disconnect(); }")


def generation_blueprint_samples(page: Page) -> list:
    result = page.evaluate("() => window.__formaBlueprintSamples ?? []")
    return result if isinstance(result, list) else []


def wait_for_generation_blueprint_sample(page: Page, label: str) -> dict:
    """Each handoff state must be factual, readable and free of mock controls."""
    page.wait_for_function(
        "() => (window.__formaBlueprintSamples ?? []).length > 0",
        timeout=4000,
        polling="raf",
    )
    samples = generation_blueprint_samples(page)
    assert samples, f"GenerationBlueprint never mounted ({label})"
    for sample in samples:
        assert isinstance(sample, dict), f"GenerationBlueprint sample malformed ({label}): {sample!r}"
        expected = {
            "waiting": "Waiting for first elements…",
            "received": "First elements received. Assembling tool…",
            "repairing": "Checking and repairing the tool…",
        }
        assert sample.get("stage") in expected, f"Unknown handoff phase ({label}): {sample!r}"
        assert sample.get("text") == expected[sample["stage"]], f"Unrelated handoff copy ({label}): {sample!r}"
        assert sample.get("statusCount") == 1 and sample.get("controls") == 0, (
            f"Handoff must have a single status and no fake graph or controls ({label}): {sample!r}"
        )
        assert sample.get("backdropCount") == 1 and sample.get("engineCount") == 1, (
            f"Handoff missing RGB backdrop or ReceiptEngine canvas ({label}): {sample!r}"
        )
    return samples[0]


def assert_action_strip_unclipped(page: Page, label: str) -> None:
    """LOT 26 above-the-fold gate: the surface's last primary (accent) button
    — the ActionStrip CTA — must sit 100% inside the viewport at both
    1440x900 and 1280x800 (zero clipped bottom button)."""
    state = page.evaluate(
        """() => {
          const article = document.querySelector('article');
          if (!article) return { ok: false, reason: 'no article' };
          const primaries = [...article.querySelectorAll('button')].filter((b) =>
            b.className.includes('bg-[var(--accent)]') && b.getBoundingClientRect().width > 0);
          if (!primaries.length) return { ok: false, reason: 'no primary button' };
          const b = primaries[primaries.length - 1];
          const r = b.getBoundingClientRect();
          return { ok: r.bottom <= window.innerHeight + 0.5 && r.top >= 0, bottom: r.bottom, top: r.top, vh: window.innerHeight, text: b.textContent };
        }"""
    )
    assert state["ok"], f"LOT26 action strip clipped at {label}: {state}"


def wait_article_text(page: Page, needle: str, timeout: float = 6000.0) -> None:
    page.wait_for_function(
        "(needle) => (document.querySelector('article')?.innerText || '').includes(needle)",
        arg=needle,
        timeout=timeout,
        polling="raf",
    )


def wait_two_raf(page: Page) -> None:
    page.evaluate(TWO_RAF_JS)


def assert_rent_controls_unclipped(page: Page, label: str) -> None:
    """No sales CTA: the copy action and *every* rate and input control must fit."""
    controls = page.locator("article button:visible")
    assert controls.count() >= 12, f"Expected copy, 8 choices and 3 inputs: {label}"
    assert page.get_by_role("button", name="Copy assumptions", exact=True).is_visible()
    state = controls.evaluate_all(
        """controls => {
          const scroller = document.querySelector("main")?.parentElement?.getBoundingClientRect();
          if (!scroller) return ["no scroller"];
          return controls.filter(el => {
            const r = el.getBoundingClientRect();
            return r.bottom > Math.min(innerHeight, scroller.bottom) + 0.5 ||
              r.top < Math.max(0, scroller.top) - 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5;
          }).map(el => el.getAttribute("aria-label") || el.textContent);
        }"""
    )
    assert state == [], f"Clipped comparison controls ({label}): {state}"


def assert_rent_inputs(page: Page) -> None:
    """Upfront cash is separate. Stress only changes the illustrated buy path."""
    down = page.get_by_role("slider", name="Upfront only · down payment", exact=True)
    for pct, expected in [(20, "$120,000"), (10, "$72,000"), (20, "$120,000")]:
        down.fill(str(pct))
        wait_article_text(page, expected)
        wait_article_text(page, "$182,481")
        wait_article_text(page, "$169,750")
    for rate, expected in [("8.0%", "$163,812"), ("6.5%", "$182,481")]:
        option = page.get_by_role("radio", name=rate, exact=True)
        option.press("Space")
        wait_article_text(page, expected)
        wait_article_text(page, "$169,750")
        assert option.get_attribute("aria-checked") == "true", f"Rate not selected: {rate}"


def assert_subscription_projection(page: Page) -> None:
    """Run the actual patch, undo, edit the source, then model one category."""
    article = page.locator("article")
    amount = article.get_by_role("slider", name="Monthly subscriptions", exact=True)
    cap = article.get_by_role("slider", name="Monthly cap", exact=True)
    trim = article.get_by_role("button", name="Try a 20% reduction", exact=True)
    def metric(label: str, expected: str) -> None:
        tile = article.get_by_text(label, exact=True).locator("xpath=../..")
        tile.get_by_text(expected, exact=True).wait_for(timeout=6000)

    assert amount.input_value() == "420"
    trim.click()
    metric("Projected / mo", "$336")
    metric("Still to cut", "$36")
    assert amount.input_value() == "420"
    page.get_by_test_id("forma-toast-undo").click(timeout=4000)
    metric("Projected / mo", "$420")
    wait_button_enabled(page, "Try a 20% reduction")

    article.get_by_role("button", name="Edit Monthly subscriptions value").click()
    field = article.get_by_role("spinbutton", name="Edit Monthly subscriptions value")
    field.fill("500")
    field.press("Enter")
    cap.fill("380")
    trim.click()
    metric("Projected / mo", "$400")
    metric("Still to cut", "$20")
    wait_article_text(page, "Simulated cut $100")
    assert amount.input_value() == "500" and cap.input_value() == "380"
    article.get_by_text("Model a single category · example shares", exact=True).click()
    article.get_by_role("radio", name="Tools", exact=True).click()
    metric("Projected / mo", "$470")
    article.get_by_role("slider", name="Work tools", exact=True).fill("40")
    article.get_by_role("slider", name="Cloud and hosting", exact=True).fill("25")
    metric("Projected / mo", "$460")
    article.get_by_role("radio", name="All", exact=True).click()
    metric("Projected / mo", "$400")
    cap.fill("410")
    metric("Room left", "$10")
    article.get_by_role("slider", name="Simulated reduction", exact=True).fill("0")
    metric("Projected / mo", "$500")
    metric("Still to cut", "$90")


def assert_rent_horizon_switch(page: Page) -> None:
    """A selected radio must update the rendered OpenUI data in both directions."""
    for years, buy, rent, crossing in [
        (5, "$66,935", "$71,239", "No break-even in horizon"),
        (10, "$182,481", "$169,750", "Yr 6.2"),
    ]:
        option = page.get_by_role("radio", name=f"{years} yr", exact=True)
        option.press("Space")
        wait_article_text(page, f"{years}-year wealth path")
        assert option.get_attribute("aria-checked") == "true", f"Unselected horizon at {years} yr"
        for expected in [buy, rent, crossing]:
            wait_article_text(page, expected)
        assert page.get_by_test_id("forma-breakeven").count() == (1 if years == 10 else 0)


def wait_button_enabled(page: Page, name: str, timeout: float = 6000.0) -> None:
    """Final ActionButtons stay disabled while streaming; enabled means stream done."""
    page.wait_for_function(
        """(name) => [...document.querySelectorAll('button')]
          .some((el) => (el.textContent || '').trim() === name && !el.disabled)""",
        arg=name,
        timeout=timeout,
        polling="raf",
    )


def settle_animations(page: Page) -> None:
    """Wait for finite animations/transitions, then one frame. Never a fixed sleep."""
    page.evaluate(SETTLE_ANIMATIONS_JS)


def more(page: Page, *ids: str) -> None:
    page.get_by_test_id("space-more").click()
    for test_id in ids:
        page.get_by_test_id(test_id).click()


def settings(page: Page, test_id: str) -> None:
    if page.get_by_test_id("forma-home-input").is_visible():
        more(page, test_id)
    else:
        more(page, "space-settings", test_id)


def click_capsule_pill(capsule: Locator) -> None:
    pill = capsule.locator("button.forma-capsule-pill")
    assert pill.get_attribute("aria-label") and pill.inner_text().strip()
    pill.click()


def ensure_capsule_expanded(page: Page) -> None:
    """Wait for the in-place update field, including transitions between two requests."""
    capsule = page.get_by_test_id("forma-liquid-capsule")
    phase = capsule.get_attribute("data-phase")
    if phase == "expanded":
        page.get_by_test_id("space-update").wait_for(state="visible", timeout=4000)
        return
    if phase != "retracted":
        page.wait_for_function(
            "() => document.querySelector('[data-testid=\"forma-liquid-capsule\"]')?.getAttribute('data-phase') === 'retracted'",
            timeout=4000,
            polling="raf",
        )
    click_capsule_pill(capsule)
    page.wait_for_function(
        "() => document.querySelector('[data-testid=\"forma-liquid-capsule\"]')?.getAttribute('data-phase') === 'expanded'",
        timeout=4000,
        polling="raf",
    )
    page.get_by_test_id("space-update").wait_for(state="visible", timeout=4000)


def check_small_phone(page: Page, *, home: bool) -> None:
    """Keep the prompt, blank tools, dial and Plan B action usable on a 320 px screen."""
    previous = page.viewport_size
    assert previous is not None
    page.set_viewport_size({"width": 320, "height": 700})
    try:
        settle_animations(page)
        if home:
            assert not page.get_by_test_id("blank-tools").is_visible()
            page.get_by_test_id("open-blank-tools").press("Enter")
            menu_box = page.get_by_test_id("blank-tools")
            menu_box.wait_for(state="visible", timeout=4000)
            assert menu_box.get_by_role("menuitem").count() == 11
            assert page.locator(".forma-arrive-stage").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
            assert page.get_by_test_id("forma-home-input").evaluate(
                """input => {
                    const context = document.createElement('canvas').getContext('2d');
                    context.font = getComputedStyle(input).font;
                    return context.measureText(input.placeholder).width <= input.clientWidth + 120;
                }"""
            ), "Home prompt placeholder overflows"
            dial_box = page.get_by_test_id("workshop-object").bounding_box()
            assert dial_box and dial_box["x"] >= -1 and dial_box["x"] + dial_box["width"] <= 321, f"Dial clipped at 320px: {dial_box}"
        else:
            logo = page.get_by_test_id("space-home").bounding_box()
            more(page)
            fork = page.get_by_test_id("space-fork").bounding_box()
            assert fork and logo and fork["y"] >= logo["y"] + logo["height"], "Plan B overlaps the logo"
            assert fork["x"] >= 0 and fork["x"] + fork["width"] <= 320, "Plan B clipped"
        name = "00-dark-phone-home" if home else "01-light-phone-plan"
        page.screenshot(path=str(ARTIFACTS / f"{name}.png"), full_page=False)
        if home:
            page.keyboard.press("Escape")
            page.get_by_test_id("blank-tools").wait_for(state="hidden", timeout=4000)
            assert page.get_by_test_id("open-blank-tools").evaluate("el => el === document.activeElement")
        else:
            page.keyboard.press("Escape")
    finally:
        page.set_viewport_size(previous)
        settle_animations(page)


def open_home_canvas(page: Page) -> None:
    """The logo now returns home and the dock only changes the workspace being viewed."""
    if not page.get_by_test_id("forma-home-input").is_visible():
        page.get_by_test_id("space-home").click()
    page.get_by_test_id("forma-home-input").wait_for(state="visible", timeout=4000)
    assert page.get_by_test_id("forma-liquid-capsule").count() == 0


def new_prompt(page: Page) -> Locator:
    open_home_canvas(page)
    return page.get_by_test_id("forma-home-input")


HOME_PROMPT_FALLBACKS = {
    "savings": "Model my monthly savings and project my emergency fund",
    "sprint": "Plan a realistic sprint and protect daily deep work",
    "rent-vs-buy": "Compare renting and buying a home over ten years",
    "laptop": "Compare laptops under budget and pick the best fit",
    "subscriptions": "Audit recurring subscriptions and cap the monthly burn",
    "travel": "Plan a trip budget across flights, stays, food and activities",
}


def ensure_offline_mode(page: Page, offline: bool = True) -> None:
    more(page)
    if not page.get_by_test_id("forma-offline-setting").is_visible():
        page.get_by_test_id("space-settings").click()
    toggle = page.get_by_test_id("forma-offline-setting")
    text = toggle.inner_text()
    should_click = ("Work offline" in text) if offline else ("Resume with AI" in text or "Work offline" not in text)
    if should_click:
        toggle.click()
    else:
        page.keyboard.press("Escape")


def start_scenario_from_home(page: Page, scenario_id: str) -> None:
    """Open a flagship local scenario from HomeCanvas prompt in offline/instant mode."""
    open_home_canvas(page)
    ensure_offline_mode(page)
    page.get_by_test_id("forma-home-input").fill(HOME_PROMPT_FALLBACKS[scenario_id])
    page.get_by_test_id("forma-home-send-orb").click()


def percentile_value(values: list[float], percentile: float) -> float:
    ordered = sorted(values)
    rank = (len(ordered) - 1) * (percentile / 100.0)
    lower = int(rank)
    upper = min(lower + 1, len(ordered) - 1)
    weight = rank - lower
    return ordered[lower] * (1.0 - weight) + ordered[upper] * weight


def _run_raf_sweep_once(page: Page, label: str) -> tuple[list[float], list[float], list[str]]:
    # Brief settle + warm-up frames before the exact 20-frame sampled sweep.
    wait_two_raf(page)
    result = page.evaluate(
        RAF_SWEEP_JS,
        {"label": label, "start": 5, "step": 5, "frames": RAF_FRAMES},
    )
    if not isinstance(result, dict):
        raise AssertionError(f"{label}: rAF sweep returned a non-object payload")
    frames = [float(value) for value in result.get("frames", [])]
    work = [float(value) for value in result.get("work", [])]
    errors = [str(value) for value in result.get("errors", [])]
    return frames, work, errors


def run_raf_sweep(page: Page, label: str) -> tuple[list[float], list[float], list[str], int]:
    """120 Hz sweep with ONE settle-and-retry (LOT 21 flake post-mortem).

    The first LOT 21 run failed Matrix on a single transient spike
    (max work 45.9ms, p50 a healthy 3.65ms) and passed untouched on rerun
    (p95 3.91ms): a GC/contention pause inside the sampled window, not a
    regression. So a perf-only failure earns exactly one retry after a
    full animation settle. A deterministic regression fails BOTH attempts
    and still hard-fails the caller's assert — the gate is not weakened,
    its false-positive tail is. JS errors are never retried.
    """
    frames, work, errors = _run_raf_sweep_once(page, label)
    attempts = 1
    perf_failed = bool(work) and (
        percentile_value(work, 95) > RAF_WORK_BUDGET_120HZ_MS
        or any(frame > RAF_DROPPED_60HZ_MS for frame in frames)
    )
    if not errors and perf_failed:
        settle_animations(page)
        frames, work, errors = _run_raf_sweep_once(page, label)
        attempts = 2
    return frames, work, errors, attempts


def raf_metrics(prefix: str, frames: list[float], work: list[float]) -> dict[str, float | int]:
    if len(frames) != RAF_FRAMES or len(work) != RAF_FRAMES:
        raise AssertionError(f"{prefix}: expected {RAF_FRAMES} samples, got frames={len(frames)} work={len(work)}")
    return {
        f"{prefix}_raf_frames": len(frames),
        f"{prefix}_raf_p50_ms": round(percentile_value(frames, 50), 2),
        f"{prefix}_raf_p95_ms": round(percentile_value(frames, 95), 2),
        f"{prefix}_raf_max_ms": round(max(frames), 2),
        f"{prefix}_dropped_60hz_frames": sum(1 for value in frames if value > RAF_DROPPED_60HZ_MS),
        f"{prefix}_work_p50_ms": round(percentile_value(work, 50), 2),
        f"{prefix}_work_p95_ms": round(percentile_value(work, 95), 2),
        f"{prefix}_work_max_ms": round(max(work), 2),
        f"{prefix}_work_within_8ms_pct": round(
            100.0 * sum(1 for value in work if value <= RAF_WORK_BUDGET_120HZ_MS) / len(work), 2
        ),
    }


def git_short_sha() -> str:
    """Short HEAD sha for report provenance; 'unknown' outside a git checkout."""
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=str(ROOT),
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        return "unknown"
    return out.strip() or "unknown"


def utc_now_iso() -> str:
    """ISO-8601 UTC timestamp, e.g. 2026-12-11T08:59:00.123456Z."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def bundle_metrics() -> dict[str, float | int | None]:
    assets_dir = ROOT / "dist" / "assets"
    chunks = sorted(assets_dir.glob("*.js")) if assets_dir.is_dir() else []
    metrics: dict[str, float | int | None] = {
        "bundle_entry_gz_kb": None,
        "bundle_max_chunk_raw_kb": None,
        "bundle_max_chunk_gz_kb": None,
        "bundle_js_chunks": len(chunks),
    }
    if not chunks:
        return metrics
    sized: list[tuple[pathlib.Path, int, int]] = []
    for chunk in chunks:
        raw = chunk.read_bytes()
        sized.append((chunk, len(raw), len(gzip.compress(raw, compresslevel=9))))
    entry_name: str | None = None
    index_html = ROOT / "dist" / "index.html"
    if index_html.is_file():
        match = re.search(r'<script[^>]+src="[^"]*/assets/([^"]+\.js)"', index_html.read_text(encoding="utf-8"))
        if match:
            entry_name = match.group(1)
    entry_item: tuple[pathlib.Path, int, int] | None = next(
        (item for item in sized if item[0].name == entry_name), None
    )
    if entry_item is None:
        entry_item = next(
            (item for item in sized if item[0].name.startswith("index-")),
            max(sized, key=lambda item: item[1]),
        )
    metrics["bundle_entry_gz_kb"] = round(entry_item[2] / 1024.0, 2)
    metrics["bundle_max_chunk_raw_kb"] = round(max(item[1] for item in sized) / 1024.0, 2)
    metrics["bundle_max_chunk_gz_kb"] = round(max(item[2] for item in sized) / 1024.0, 2)
    return metrics


def run_verification() -> dict:
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    for old in ARTIFACTS.glob("*.png"):
        old.unlink(missing_ok=True)
    tmp_profile = tempfile.mkdtemp(prefix=f"btc-bench-{os.getpid()}-", dir="/tmp")
    rust_proc: subprocess.Popen | None = None
    preview_proc: subprocess.Popen | None = None
    live_rust_proc: subprocess.Popen | None = None
    live_preview_proc: subprocess.Popen | None = None
    live_mock_server: http.server.ThreadingHTTPServer | None = None
    explicit_live_consent_ok = False
    zero_status_dots_ok = False
    zero_ai_mode_chrome_ok = False
    no_double_plus_ok = False
    zero_subtitles_ok = False
    no_double_leader_ok = False
    modal_opaque_ok = False
    live_gateway_ok = False
    live_mock_requests = 0
    prod_browser: Browser | None = None
    prod_first_heading_ms: float | None = None
    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_requests: list[str] = []

    try:
        env_rust = os.environ.copy()
        env_rust["PATH"] = f"{os.path.expanduser('~/.cargo/bin')}:{env_rust.get('PATH', '')}"
        env_rust["CARGO_BUILD_JOBS"] = "1"
        env_rust["FORMA_RUST_PORT"] = str(RUST_PORT)
        env_rust["FORMA_DATA_DIR"] = os.path.join(tmp_profile, "forma-data")
        # LOT 21: hermetic no-key harness. Empty process values mask any local
        # .env key (process lookup wins, empty filters to None in env_config),
        # so the available:false / HTTP 503 gates hold on every machine. The
        # developer's .env file itself is never touched.
        env_rust["THESYS_API_KEY"] = ""
        env_rust["OPENAI_API_KEY"] = ""
        env_rust["OPENUI_API_KEY"] = ""

        subprocess.run(
            ["cargo", "build", "--manifest-path", str(ROOT / "engine-rs/Cargo.toml")],
            env=env_rust,
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        rust_bin = ROOT / "engine-rs/target/debug/forma-engine"
        rust_proc = subprocess.Popen(
            [str(rust_bin)],
            cwd=str(ROOT),
            env=env_rust,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        wait_http(f"http://127.0.0.1:{RUST_PORT}/api/health", timeout=10.0, proc=rust_proc)
        t_health = time.perf_counter()
        with urllib.request.urlopen(f"http://127.0.0.1:{RUST_PORT}/api/health", timeout=2.0) as r:
            health_body = json.loads(r.read().decode("utf-8"))
        health_ms = round((time.perf_counter() - t_health) * 1000.0, 2)
        with urllib.request.urlopen(f"http://127.0.0.1:{RUST_PORT}/api/live/status", timeout=2.0) as r:
            live_status_body = json.loads(r.read().decode("utf-8"))
        assert live_status_body.get("ok") is True and live_status_body.get("available") is False
        assert live_status_body.get("provider") == "none" and "api_key" not in json.dumps(live_status_body)

        # Verify localhost-only CORS policy (accepts loopback, denies foreign origin)
        req_local_cors = urllib.request.Request(
            f"http://127.0.0.1:{RUST_PORT}/api/health",
            headers={"Origin": "http://localhost:5173"},
        )
        with urllib.request.urlopen(req_local_cors, timeout=2.0) as r:
            assert r.headers.get("Access-Control-Allow-Origin") == "http://localhost:5173"
            assert "Origin" in (r.headers.get("Vary") or "")
        req_foreign_cors = urllib.request.Request(
            f"http://127.0.0.1:{RUST_PORT}/api/health",
            headers={"Origin": "https://evil.com"},
        )
        with urllib.request.urlopen(req_foreign_cors, timeout=2.0) as r:
            assert r.headers.get("Access-Control-Allow-Origin") is None
            assert "Origin" in (r.headers.get("Vary") or "")
        req_live = urllib.request.Request(
            f"http://127.0.0.1:{RUST_PORT}/api/live",
            data=json.dumps({"prompt": "Build a calm planner"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        live_503_body: dict = {}
        try:
            urllib.request.urlopen(req_live, timeout=2.0)
            raise AssertionError("Expected HTTP 503 when THESYS_API_KEY is unset")
        except urllib.error.HTTPError as err:
            assert err.code == 503, f"Expected 503 from /api/live without key, got {err.code}"
            live_503_body = json.loads(err.read().decode("utf-8"))
        assert live_503_body.get("error", {}).get("type") == "missing_api_key"
        rust_rss_mb = read_rss_mb(rust_proc.pid)

        if not ((ROOT / "dist" / "assets").is_dir() and int(bundle_metrics()["bundle_js_chunks"] or 0) > 0):
            raise RuntimeError("Run 'npm run build' before scripts/verify-live.py so dist/ is built for production 120 Hz verification.")

        env_vite = os.environ.copy()
        env_vite["NODE_OPTIONS"] = "--max-old-space-size=1024"
        env_vite["FORMA_RUST_URL"] = f"http://127.0.0.1:{RUST_PORT}"
        preview_proc = subprocess.Popen(
            [str(ROOT / "node_modules/.bin/vite"), "preview", "--host", "127.0.0.1", "--port", str(PREVIEW_PORT), "--strictPort", "--bypass-lock"],
            cwd=str(ROOT),
            env=env_vite,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        wait_http(f"http://127.0.0.1:{PREVIEW_PORT}/", timeout=20.0, proc=preview_proc)

        with sync_playwright() as p:
            context = p.chromium.launch_persistent_context(
                tmp_profile,
                executable_path=CHROME_PATH,
                headless=True,
                viewport={"width": 1440, "height": 900}, locale="en-US", color_scheme="light",
                args=["--no-first-run", "--disable-extensions"],
            )
            page = context.pages[0] if context.pages else context.new_page()
            page.set_default_timeout(7200)
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on(
                "requestfailed",
                lambda req: failed_requests.append(f"{req.method} {req.url} ({req.failure})")
                if req.failure != "net::ERR_ABORTED"
                else None,
            )

            t_nav = time.perf_counter()
            page.goto(f"http://127.0.0.1:{PREVIEW_PORT}/", wait_until="domcontentloaded")
            # Luminous Kinetic Studio boot: pure #000000 dark stage and clean home canvas.
            page.get_by_role("heading", name="What are you working out?").wait_for(timeout=10000)
            first_heading_ms = round((time.perf_counter() - t_nav) * 1000.0, 1)
            home_input = page.get_by_test_id("forma-home-input")
            home_input.wait_for(state="visible", timeout=4000)
            assert page.get_by_test_id("rgb-pixel-backdrop").count() == 1, "RgbPixelBackdrop canvas missing on home"
            assert page.locator(".forma-dock-ribbon").count() == 0, "LOT21: no preset ribbon on the home canvas"
            assert page.get_by_test_id("forma-liquid-capsule").count() == 0, "LOT21: bottom capsule must be hidden on home (prompt is centered)"
            assert_min_font_size(page, "1440x900-home")
            assert_no_monospace_kpis(page, "1440x900-home")
            settle_animations(page)

            # Luminous Kinetic Pure Obsidian (#000000) on clean boot.
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(0, 0, 0)",
                timeout=4000,
                polling="raf",
            )
            dark_home_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
            assert dark_home_bg == "rgb(0, 0, 0)", f"Unexpected default dark mode bg: {dark_home_bg}"
            page.screenshot(path=str(ARTIFACTS / "00-dark-wide-home.png"), full_page=False)
            check_small_phone(page, home=True)

            # Switch to Porcelain Light (#F8FAFC) for light mode home capture & following light suite.
            settings(page, "toggle-theme")
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(248, 250, 252)",
                timeout=4000,
                polling="raf",
            )
            light_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
            assert light_bg == "rgb(248, 250, 252)", f"Unexpected light mode bg: {light_bg}"
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "00-light-wide-home.png"), full_page=False)

            # Veto #4 & LOT 27: TopBar stays pure — zero status dots, zero "AI · Live"
            # or "Demo · Connect AI" pills; connection settings live behind one quiet icon.
            header_text = page.locator("header").first.inner_text().strip()
            assert "Rust SSE" not in header_text, f"Veto #4 failed: telemetry leaked into TopBar: {header_text}"
            assert "vs Chat" not in header_text, f"Veto #4 failed: gimmick leaked into TopBar: {header_text}"
            assert "AI · Live" not in header_text and "Demo · Connect AI" not in header_text, (
                f"LOT27: AI mode pill leaked into TopBar: {header_text!r}"
            )
            assert "Instant" not in header_text, f"LOT27: developer toggle clutter leaked into TopBar: {header_text!r}"
            more(page)
            conn_btn = page.get_by_test_id("forma-connection-settings")
            conn_btn.wait_for(state="visible", timeout=4000)
            assert conn_btn.get_attribute("data-live-status") == "offline", (
                f"LOT27: connection settings must report offline without server key, got {conn_btn.get_attribute('data-live-status')!r}"
            )
            page.keyboard.press("Escape")
            dot_count = page.evaluate(
                """() => [...document.querySelectorAll('header span, [role="tablist"] span')].filter((el) => {
                  const cs = getComputedStyle(el);
                  const r = el.getBoundingClientRect();
                  return r.width > 0 && r.width <= 9 && Math.abs(r.width - r.height) < 1.5 && parseFloat(cs.borderRadius) >= 4 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
                }).length"""
            )
            assert dot_count == 0, f"LOT27: status dot pastille leaked into header/tabs (count={dot_count})"
            zero_status_dots_ok = True
            zero_ai_mode_chrome_ok = True
            # LOT 22/27: on Home the TopBar is logo + connection settings icon + theme only.
            assert "</>" not in header_text, f"LOT22: inspector leaked into Home TopBar: {header_text!r}"
            assert "Compare" not in header_text, f"LOT22: Compare leaked into Home TopBar: {header_text!r}"
            assert page.get_by_role("button", name="Open OpenUI Lang inspector").count() == 0, (
                "LOT22: inspector button must not render on Home"
            )
            # LOT 23: zero filler subtitles — TopBar shows only "Forma", Home drops its subline/label.
            assert "Decision Studio" not in header_text, f"LOT23: Decision Studio subtitle leaked into TopBar: {header_text!r}"
            home_text = page.locator('[data-testid="forma-home-canvas"]').inner_text()
            assert "Or try a live workspace" not in home_text, f"LOT23: starter subtitle leaked into Home: {home_text!r}"
            assert "Type any trade-off" not in home_text, f"LOT23: Home subline leaked back: {home_text!r}"
            zero_subtitles_ok = True
            topbar_single_pill_ok = True
            home_canvas_ok = True

            # Launch Rent vs Buy from HomeCanvas -> workspace opens.
            assert page.get_by_test_id("open-blank-tools").is_visible()
            start_scenario_from_home(page, "rent-vs-buy")
            page.get_by_role("heading", name="Illustrative comparison").wait_for(timeout=10000)
            wait_button_enabled(page, "Copy assumptions")
            settle_animations(page)
            check_small_phone(page, home=False)
            assert page.locator(".forma-dock-ribbon").count() == 0, "LOT21: no bottom preset ribbon on active workspaces"
            assert page.locator('[aria-label="Quick scenarios"]').count() == 0, "LOT21: ScenarioRibbon must be gone"
            no_bottom_preset_ribbon_ok = True
            assert page.locator(".fs-header button:visible").count() == 4
            assert not page.get_by_role("tablist").count()
            page.get_by_test_id("space-title").click()
            new_pill_text = page.get_by_role("button", name="+ New").inner_text().strip()
            assert new_pill_text == "New space" and "+ +" not in new_pill_text, new_pill_text
            page.keyboard.press("Escape")
            no_double_plus_ok = True

            # Signature sliding break-even marker on the crossing curves (default Yr 6.2)
            breakeven_badge = page.get_by_test_id("forma-breakeven")
            breakeven_badge.wait_for(timeout=6000)
            rent_breakeven_before = (breakeven_badge.text_content() or "").strip()
            assert "Break-even" in rent_breakeven_before, f"Unexpected break-even text: {rent_breakeven_before!r}"
            assert "Yr 6.2" in rent_breakeven_before, f"Expected default Break-even · Yr 6.2, got: {rent_breakeven_before!r}"
            assert_rent_horizon_switch(page)
            assert_rent_inputs(page)
            # LOT 14 boot gate: the Liquid Glass capsule starts retracted
            # on Rent vs Buy, with zero dock occlusion.
            assert page.get_by_test_id("forma-liquid-capsule").get_attribute("data-phase") == "retracted", (
                "Liquid Glass capsule must boot with data-phase=\"retracted\" on Rent vs Buy (LOT 14)"
            )
            assert_zero_dock_occlusion(page, "1440x900-rent-vs-buy")
            assert_column_balance(page, "1440x900-rent-vs-buy")
            assert_no_duplicate_copy_buttons(page, "rent-vs-buy")
            assert_single_primary_cta(page, "1440x900-rent-vs-buy")
            assert_min_font_size(page, "1440x900-rent-vs-buy")
            assert_no_monospace_kpis(page, "1440x900-rent-vs-buy")
            # Geste 1 — Travel Lens: the second-option glide is exercised on
            # the reversible ChoiceBar / TimelineBoard segmented controls
            # (TopBar is a single quiet pill since LOT 21, no ModeToggle lens).
            rent_choice_selector = '[role="radiogroup"][aria-label="Mortgage rate"]'
            rent_lens_before = assert_travel_lens_visible(
                page, "1440x900-rent-vs-buy-choicebar", rent_choice_selector
            )
            page.get_by_role("radio", name="7.5%", exact=True).click()
            wait_travel_lens_transform_changed(
                page, "1440x900-rent-vs-buy-choicebar", rent_choice_selector, rent_lens_before
            )
            page.get_by_role("radio", name="6.5%", exact=True).click()
            page.wait_for_function(
                """() => {
                  const el = document.querySelector('[data-testid="forma-breakeven"]');
                  return !!el && (el.textContent || '').includes('Yr 6.2');
                }""",
                timeout=4000,
                polling="raf",
            )
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "01-light-wide-rent-vs-buy.png"), full_page=False)

            # Check 1280x800 MacBook 14" above-the-fold zero-occlusion & capture
            page.set_viewport_size({"width": 1280, "height": 800})
            page.wait_for_function("() => window.innerWidth === 1280", timeout=4000, polling="raf")
            settle_animations(page)
            assert_zero_dock_occlusion(page, "1280x800-rent-vs-buy")
            assert_rent_controls_unclipped(page, "1280x800-rent-vs-buy")
            page.screenshot(path=str(ARTIFACTS / "09-light-1280-rent-vs-buy.png"), full_page=False)
            page.set_viewport_size({"width": 1440, "height": 900})
            page.wait_for_function("() => window.innerWidth === 1440", timeout=4000, polling="raf")
            settle_animations(page)

            # Luminous Pure Obsidian (#000000) signature capture on the crossing curves
            settings(page, "toggle-theme")
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(0, 0, 0)",
                timeout=4000,
                polling="raf",
            )
            rent_dark_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
            assert rent_dark_bg == "rgb(0, 0, 0)", f"Unexpected dark mode bg: {rent_dark_bg}"
            assert_dark_monochrome(page, "1440x900-rent-vs-buy-dark")
            settle_animations(page)
            assert_zero_dock_occlusion(page, "1440x900-rent-vs-buy-dark")
            assert_no_monospace_kpis(page, "1440x900-rent-vs-buy-dark")
            assert_single_primary_cta(page, "1440x900-rent-vs-buy-dark")
            assert_rent_controls_unclipped(page, "1440x900-rent-vs-buy-dark")
            page.screenshot(path=str(ARTIFACTS / "12-dark-wide-rent-vs-buy.png"), full_page=False)

            # LOT 14 Liquid Glass Capsule v4 hard gate (dark): click the
            # retracted pill to expand, prove the Send orb sits detached
            # >= 6px right of .forma-glass-bar (8px flex gap in
            # capsule.css — zero permanent neck), prove zero dock
            # occlusion while expanded, capture, then Escape-retract.
            capsule = page.get_by_test_id("forma-liquid-capsule")
            assert capsule.get_attribute("data-phase") == "retracted", (
                "Liquid Glass capsule must still be retracted before the LOT 14 expand choreography"
            )
            click_capsule_pill(capsule)
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"forma-liquid-capsule\"]')?.getAttribute('data-phase') === 'expanded'",
                timeout=4000,
                polling="raf",
            )
            settle_animations(page)
            orb_box = page.get_by_test_id("forma-send-orb").bounding_box()
            glass_bar_box = page.locator(".forma-glass-bar").first.bounding_box()
            assert orb_box is not None and glass_bar_box is not None, (
                f"Send orb / glass bar bounding boxes must resolve while expanded: orb={orb_box!r} bar={glass_bar_box!r}"
            )
            orb_gap_px = orb_box["x"] - (glass_bar_box["x"] + glass_bar_box["width"])
            assert orb_gap_px >= 6, (
                f"Send orb must sit detached >= 6px right of .forma-glass-bar (zero permanent neck): gap={orb_gap_px:.1f}px orb={orb_box!r} bar={glass_bar_box!r}"
            )
            # LOT 21: expanded capsule = ONE calm bar, and that is ALL the
            # dock holds — the permanent preset ribbon is deleted.
            assert page.locator(".forma-dock-ribbon").count() == 0, "LOT21: ScenarioRibbon wrapper must not exist"
            dock_shell_children = page.evaluate(
                "() => document.querySelector('.forma-dock-shell')?.children.length ?? -1"
            )
            assert dock_shell_children == 1, (
                f"LOT21: dock shell must hold only the capsule, got {dock_shell_children}"
            )
            glass_border_w = page.evaluate(
                "() => getComputedStyle(document.querySelector('.forma-glass-bar')).borderTopWidth"
            )
            assert glass_border_w == "1px", f"LOT20: glass bar outline must be a single 1px hairline, got {glass_border_w!r}"
            assert_zero_dock_occlusion(page, "1440x900-capsule-expanded")
            page.screenshot(path=str(ARTIFACTS / "15-dark-wide-capsule-open.png"), full_page=False)
            page.keyboard.press("Escape")
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"forma-liquid-capsule\"]')?.getAttribute('data-phase') === 'retracted'",
                timeout=4000,
                polling="raf",
            )

            assert capsule.locator(".forma-capsule-pill").evaluate("el => el === document.activeElement")
            # Open again during the merge. Old cleanup must not swallow a new draft.
            page.keyboard.press("Control+k")
            page.get_by_test_id("space-update").fill("Draft to preserve")
            page.keyboard.press("Escape")
            page.keyboard.press("Control+k")
            settle_animations(page)
            assert page.get_by_test_id("space-update").input_value() == "Draft to preserve"
            assert page.get_by_test_id("space-update").evaluate("el => el === document.activeElement")
            page.get_by_test_id("space-update").fill("")
            page.keyboard.press("Escape")
            settle_animations(page)

            # Drag Monthly rent higher ($2,400 -> $3,400) -> break-even slides Yr 6.2 -> Yr 4.3
            rent_slider = page.get_by_role("slider", name="Monthly rent", exact=True)
            rent_slider.fill("3400")
            page.wait_for_function(
                """(expected) => {
                  const el = document.querySelector('[data-testid="forma-breakeven"]');
                  return !!el && (el.textContent || '').includes(expected);
                }""",
                arg="Yr 4.3",
                timeout=4000,
                polling="raf",
            )
            rent_breakeven_after = (breakeven_badge.text_content() or "").strip()
            assert rent_breakeven_after != rent_breakeven_before, (
                f"Break-even marker did not move when rent changed: {rent_breakeven_before!r}"
            )
            assert "Yr 4.3" in rent_breakeven_after, f"Expected Break-even · Yr 4.3 after rent drag, got: {rent_breakeven_after!r}"
            settle_animations(page)

            # Back to Architectural White, then the Savings dock pill (Savings flow below stays intact)
            settings(page, "toggle-theme")
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(248, 250, 252)",
                timeout=4000,
                polling="raf",
            )
            start_scenario_from_home(page, "savings")
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=10000)
            page.get_by_role("button", name="Open allocation breakdown").wait_for(timeout=10000)
            wait_button_enabled(page, "Stress-test +2% yield")
            settle_animations(page)
            assert_zero_dock_occlusion(page, "1440x900-savings")
            assert_no_duplicate_copy_buttons(page, "savings")
            assert_single_primary_cta(page, "1440x900-savings")
            assert_column_balance(page, "1440x900-savings")
            assert_no_monospace_kpis(page, "1440x900-savings")
            assert_travel_lens_visible(
                page, "1440x900-savings-choicebar", '[role="radiogroup"][aria-label="Risk profile"]'
            )
            assert_action_strip_unclipped(page, "1440x900-savings")

            # Check 1280x800 MacBook 14" above-the-fold zero-occlusion & capture
            page.set_viewport_size({"width": 1280, "height": 800})
            page.wait_for_function("() => window.innerWidth === 1280", timeout=4000, polling="raf")
            settle_animations(page)
            assert_zero_dock_occlusion(page, "1280x800-savings")
            assert_action_strip_unclipped(page, "1280x800-savings")
            page.screenshot(path=str(ARTIFACTS / "09-light-1280-savings.png"), full_page=False)
            page.set_viewport_size({"width": 1440, "height": 900})
            page.wait_for_function("() => window.innerWidth === 1440", timeout=4000, polling="raf")
            settle_animations(page)

            # 1. Slider direct manipulation -> live recalculation + SVG ProjectionChart curve update
            before_text = page.locator("article").inner_text()
            assert "$1,248" in before_text, f"Expected initial $1,248 monthly savings in:\n{before_text}"
            chart_slider = page.get_by_role("slider", name="Projected balance vs contributions projection curve")
            chart_slider.wait_for(timeout=6000)
            initial_curve_d = chart_slider.locator("path").last.get_attribute("d") or ""
            assert len(initial_curve_d) > 20, "Expected ProjectionChart SVG curve path"

            slider = page.get_by_role("slider", name="Savings rate", exact=True)
            # Geste 2 — Hold-to-Lens on the Savings rate FormaRange
            assert_hold_to_lens(page, "1440x900-savings", "Savings rate")
            t_slide = time.perf_counter()
            slider.fill("40")
            slider.dispatch_event("input")
            slider.dispatch_event("change")
            wait_article_text(page, "$2,080", timeout=6000)
            wait_two_raf(page)
            slider_recalc_ms = round((time.perf_counter() - t_slide) * 1000.0, 1)
            after_slide_text = page.locator("article").inner_text()
            assert "$2,080" in after_slide_text, f"Slider reactive update failed! Got:\n{after_slide_text}"
            updated_curve_d = chart_slider.locator("path").last.get_attribute("d") or ""
            assert updated_curve_d != initial_curve_d, "ProjectionChart SVG curve did not update on slider change"

            # 1b. ChoiceBar direct manipulation -> live yield & balance recalculation
            savings_choice_selector = '[role="radiogroup"][aria-label="Risk profile"]'
            savings_lens_before = assert_travel_lens_visible(
                page, "1440x900-savings-choicebar", savings_choice_selector
            )
            page.get_by_role("radio", name="Aggressive").click()
            wait_article_text(page, "8.5% annual yield", timeout=4000)
            wait_travel_lens_transform_changed(
                page, "1440x900-savings-choicebar", savings_choice_selector, savings_lens_before
            )
            after_risk_text = page.locator("article").inner_text()
            assert "8.5% annual yield" in after_risk_text, f"ChoiceBar reactive yield failed:\n{after_risk_text}"
            aggressive_curve_d = chart_slider.locator("path").last.get_attribute("d") or ""
            assert aggressive_curve_d != updated_curve_d, "ProjectionChart SVG curve did not update on ChoiceBar change"

            # 1c. Keyboard scrub on ProjectionChart -> inspects earlier point cleanly
            chart_slider.focus()
            chart_slider.press("ArrowLeft")
            chart_slider.press("ArrowLeft")
            page.wait_for_function(
                """(selector) => {
                  const el = document.querySelector(selector);
                  return !!el && (el.getAttribute('aria-valuetext') || '').includes('Point ');
                }""",
                arg="[role='slider'][aria-label='Projected balance vs contributions projection curve']",
                timeout=4000,
                polling="raf",
            )
            scrub_valuetext = chart_slider.get_attribute("aria-valuetext") or ""
            assert "Point " in scrub_valuetext, f"ProjectionChart keyboard scrub failed: {scrub_valuetext}"
            chart_slider.press("Escape")
            page.get_by_role("radio", name="Balanced").click()
            wait_article_text(page, "6.5% annual yield", timeout=4000)

            # Screenshot 1: Light Wide 1440x900
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "01-light-wide-savings.png"), full_page=False)

            # 2. Live mergeStatements in-place patch (updates KPIs + ProjectionChart comparison + surgical pulse)
            # LOT 20 (Worker 20C): a local patch must move the surface by EXACTLY 0px
            # (no StreamingStatusPill insert/remove above the card, no dock flash).
            article_top_before_patch = page.evaluate(
                "() => document.querySelector('article')?.getBoundingClientRect().top ?? -9999"
            )
            page.get_by_role("button", name="Stress-test +2% yield").click()
            page.locator("article").get_by_text("8.5% stress yield", exact=True).wait_for(timeout=6000)
            page.locator("article").get_by_text("Stress-test (8.5% yield) vs 6.5% base", exact=True).wait_for(timeout=6000)
            # The deterministic change carries the patch label, without suggesting a live AI call.
            page.get_by_test_id("forma-toast").get_by_text("Updated · Stress-test +2% yield", exact=True).wait_for(timeout=6000)
            settle_animations(page)
            article_top_after_patch = page.evaluate(
                "() => document.querySelector('article')?.getBoundingClientRect().top ?? -9999"
            )
            patch_jump_px = abs(article_top_after_patch - article_top_before_patch)
            assert patch_jump_px <= 1, (
                f"LOT20 zero-jump veto failed: article moved {patch_jump_px:.1f}px on local patch "
                f"(before={article_top_before_patch:.1f} after={article_top_after_patch:.1f})"
            )
            patched_dom_count = page.locator("article [data-forma-patched='true']").count()
            assert patched_dom_count >= 1, f"Veto #8 failed: expected patched block pulse, found {patched_dom_count}"
            toast_box = page.get_by_test_id("forma-toast").bounding_box()
            assert toast_box and toast_box["y"] > 500, f"Toast should anchor cleanly above dock, got: {toast_box}"

            # LOT 15 hard gate: toast Undo + keyboard undo/redo around the live
            # patch. Undo via the toast button, redo via Control+y, then undo
            # via Control+z and re-apply the patch so the inspector highlight
            # below (step 3) is regenerated by a fresh commitPatch.
            toast_undo = page.get_by_test_id("forma-toast-undo")
            toast_undo.wait_for(state="visible", timeout=4000)
            toast_undo.click()
            wait_article_text(page, "6.5% annual yield", timeout=6000)
            page.wait_for_function(
                "() => !(document.querySelector('article')?.innerText || '').includes('8.5% stress yield')",
                timeout=4000,
                polling="raf",
            )
            page.evaluate("() => { document.activeElement?.blur(); }")
            page.keyboard.press("Control+y")
            page.locator("article").get_by_text("8.5% stress yield", exact=True).wait_for(timeout=6000)
            page.keyboard.press("Control+z")
            wait_article_text(page, "6.5% annual yield", timeout=6000)
            page.wait_for_function(
                "() => !(document.querySelector('article')?.innerText || '').includes('8.5% stress yield')",
                timeout=4000,
                polling="raf",
            )
            wait_button_enabled(page, "Stress-test +2% yield")
            page.get_by_role("button", name="Stress-test +2% yield").click()
            page.locator("article").get_by_text("8.5% stress yield", exact=True).wait_for(timeout=6000)
            page.locator("article").get_by_text("Stress-test (8.5% yield) vs 6.5% base", exact=True).wait_for(timeout=6000)
            patched_dom_count = page.locator("article [data-forma-patched='true']").count()
            assert patched_dom_count >= 1, f"Veto #8 failed after undo/redo re-patch: expected patched block pulse, found {patched_dom_count}"

            # 3. Open OpenUI Lang Inspector & verify 0 errors + patched lines highlighted + clean shift
            more(page, "space-advanced", "space-inspector")
            page.wait_for_function(
                """() => {
                  const el = document.querySelector('#forma-inspector');
                  if (!el || el.getAttribute('data-open') !== 'true') return false;
                  const x = Math.round(el.getBoundingClientRect().x);
                  const previous = window.__formaInspectorX;
                  window.__formaInspectorX = x;
                  return x > 0 && previous === x;
                }""",
                timeout=4000,
                polling="raf",
            )
            inspector_text = page.locator("#forma-inspector").inner_text()
            assert "0 errors" in inspector_text, f"Expected 0 errors in inspector:\n{inspector_text}"
            assert "root = Surface" in inspector_text, "Expected real OpenUI Lang in inspector"
            assert page.locator("#forma-inspector .forma-line-patched").count() >= 1, "Expected patched lines highlighted in inspector"
            assert_inspector_code_uses_monospace(page, "1440x900-inspector")
            # LOT 26 inspector_state_synced_ok: live $state mirrors into </> while
            # the inspector is open (move Horizon 36 -> 42 -> 36, code follows).
            page.get_by_role("slider", name="Horizon", exact=True).fill("42")
            page.wait_for_function(
                "() => document.querySelector('#forma-inspector')?.textContent?.includes('$months = 42') ?? false",
                timeout=4000,
                polling="raf",
            )
            page.get_by_role("slider", name="Horizon", exact=True).fill("36")
            page.wait_for_function(
                "() => document.querySelector('#forma-inspector')?.textContent?.includes('$months = 36') ?? false",
                timeout=4000,
                polling="raf",
            )
            # Separate protocol calls can sample two different animation frames.
            main_box, inspector_box = page.evaluate("""() => ['main', '#forma-inspector'].map(selector => {
              const el = document.querySelector(selector);
              if (!el?.getClientRects().length) return null;
              return el.getBoundingClientRect().toJSON();
            })""")
            assert main_box and inspector_box, "Missing main or inspector bounding boxes"
            assert main_box["x"] >= 0 and main_box["x"] + main_box["width"] <= inspector_box["x"] + 1, (
                f"Inspector overlaps <main>: main={main_box}, inspector={inspector_box}"
            )
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "02-light-inspector.png"), full_page=False)
            page.get_by_role("button", name="Close inspector").click()
            page.wait_for_function(
                "() => document.querySelector('#forma-inspector')?.getAttribute('data-open') === 'false'",
                timeout=4000,
                polling="raf",
            )

            # 4. Chained @ToAssistant screen (BudgetSplit) inherits live $2,080/mo savings!
            page.get_by_role("button", name="Open allocation breakdown").click()
            page.get_by_role("heading", name="Allocation Breakdown").wait_for(timeout=8000)
            wait_button_enabled(page, "Reset split")
            settle_animations(page)
            wait_article_text(page, "100% allocated", timeout=6000)
            alloc_text = page.locator("article").inner_text()
            assert "$2,080" in alloc_text, f"Veto #6 failed: chained Allocation did not inherit $2,080 live savings:\n{alloc_text}"
            assert_no_duplicate_copy_buttons(page, "allocation")
            assert_single_primary_cta(page, "1440x900-allocation")
            assert_zero_dock_occlusion(page, "1440x900-allocation")
            assert_column_balance(page, "1440x900-allocation")

            # 4b. BudgetSplit rAF stress
            budget_frames, budget_work, budget_errors, budget_attempts = run_raf_sweep(page, "Stocks")
            assert budget_errors == [], f"BudgetSplit rAF sweep reported JS errors: {budget_errors}"
            assert not console_errors, f"Console errors during BudgetSplit rAF sweep: {console_errors}"
            assert not page_errors, f"Page errors during BudgetSplit rAF sweep: {page_errors}"
            budget_stats = raf_metrics("budget", budget_frames, budget_work)
            # LOT 13 TRUE 120 Hz hard gate: steady-state work p95 within the
            # 8.33ms frame budget and zero dropped 60 Hz frames.
            assert budget_stats["budget_dropped_60hz_frames"] == 0, (
                f"BudgetSplit dropped 60Hz frames (120 Hz gate): {budget_stats}"
            )
            assert float(budget_stats["budget_work_p95_ms"]) <= RAF_WORK_BUDGET_120HZ_MS, (
                f"BudgetSplit work p95 {budget_stats['budget_work_p95_ms']}ms exceeds 120 Hz budget {RAF_WORK_BUDGET_120HZ_MS}ms: {budget_stats}"
            )

            stocks_slider = page.get_by_role("slider", name="Stocks")
            stocks_slider.fill("75")
            stocks_slider.dispatch_event("input")
            stocks_slider.dispatch_event("change")
            wait_article_text(page, "Over by 15%", timeout=4000)
            page.get_by_role("button", name="Reset split").click()
            wait_article_text(page, "100% allocated", timeout=4000)
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "07-light-wide-allocation.png"), full_page=False)
            page.get_by_test_id("space-title").click()
            page.get_by_role("tab", name="Savings & Runway Simulator").click()
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=8000)
            wait_article_text(page, "$2,080", timeout=6000)

            # 5. Laptop Decision Matrix (WeightedMatrix + FLIP + Spotlight + +Add option + zero duplicate Copy)
            start_scenario_from_home(page, "laptop")
            page.get_by_role("heading", name="Laptop & Gear Decision Matrix").wait_for(timeout=8000)
            wait_button_enabled(page, "Tighten budget under $1,500")
            settle_animations(page)
            assert_no_duplicate_copy_buttons(page, "laptop")
            assert_zero_dock_occlusion(page, "1440x900-laptop")
            assert_column_balance(page, "1440x900-laptop")
            # Concept 10 replaced the 3-axis radar with stacked contribution bars;
            # the "why #1 leads" panel starts collapsed under 900px tall.
            contribution = page.get_by_test_id("matrix-contribution")
            contribution.wait_for(timeout=6000)
            assert contribution.first.is_visible(), "Contribution bars (matrix-contribution) are not visible on Laptop matrix"
            why = page.get_by_test_id("matrix-why")
            assert why.count() == 1, "Why-leader panel (matrix-why) is missing on Laptop matrix"
            why_toggle = why.get_by_role("button")
            assert why_toggle.count() == 1, "Why-leader disclosure button is missing on Laptop matrix"
            assert why_toggle.first.get_attribute("aria-expanded") in {"true", "false"}, (
                "Why-leader disclosure has no aria-expanded state"
            )
            assert why_toggle.first.get_attribute("aria-expanded") == "false", (
                "Why-leader panel must start collapsed at 1440x900 so the ranking stays above the fold"
            )
            # LOT 23: never "Leader Leader" — leader tag suppressed when the Leader badge renders.
            leader_row_text = page.evaluate(
                """() => {
                  const row = document.querySelector('[data-candidate-id="air-m4"]');
                  return row ? (row.innerText || '').replace(/\\s+/g, ' ') : '';
                }"""
            )
            assert (leader_row_text.count("Leader") <= 1), f"LOT23: double Leader in leader row: {leader_row_text!r}"
            article_text_flat = page.evaluate(
                """() => (document.querySelector('article')?.innerText || '').replace(/\\s+/g, ' ')"""
            )
            assert "Leader Leader" not in article_text_flat, f"LOT23: 'Leader Leader' leaked into matrix: {article_text_flat[:400]!r}"
            no_double_leader_ok = True
            wait_article_text(page, "3 finalists", timeout=4000)
            page.wait_for_function(
                "() => document.querySelector('[data-candidate-id=\"air-m4\"]')?.style.order === '0'",
                timeout=6000,
                polling="raf",
            )

            # 5b. WeightedMatrix rAF stress on Battery weight (20 frames)
            matrix_frames, matrix_work, matrix_errors, matrix_attempts = run_raf_sweep(page, "Battery weight")
            assert matrix_errors == [], f"WeightedMatrix rAF sweep reported JS errors: {matrix_errors}"
            assert not console_errors, f"Console errors during WeightedMatrix rAF sweep: {console_errors}"
            assert not page_errors, f"Page errors during WeightedMatrix rAF sweep: {page_errors}"
            matrix_stats = raf_metrics("matrix", matrix_frames, matrix_work)
            assert matrix_stats["matrix_dropped_60hz_frames"] == 0, (
                f"WeightedMatrix dropped 60Hz frames (120 Hz gate): {matrix_stats}"
            )
            assert float(matrix_stats["matrix_work_p95_ms"]) <= RAF_WORK_BUDGET_120HZ_MS, (
                f"WeightedMatrix work p95 {matrix_stats['matrix_work_p95_ms']}ms exceeds 120 Hz budget {RAF_WORK_BUDGET_120HZ_MS}ms: {matrix_stats}"
            )

            # 5c. Synced priority preset -> moves real weight sliders & FLIP-reorders ThinkPad to #1 (order 0)
            page.locator("article button", has_text="Portability").last.click()
            page.wait_for_function(
                "() => document.querySelector('[data-candidate-id=\"x1-carbon\"]')?.style.order === '0'",
                timeout=4000,
                polling="raf",
            )
            page.locator("[role='radio']", has_text="ThinkPad X1 Carbon").click()
            page.wait_for_function(
                """({ name }) => {
                  const el = [...document.querySelectorAll('[role="radio"]')]
                    .find((node) => (node.textContent || '').includes(name));
                  return !!el && el.getAttribute('aria-checked') === 'true';
                }""",
                arg={"name": "ThinkPad X1 Carbon"},
                timeout=4000,
                polling="raf",
            )
            # 5d. Add custom option -> persists across reload (Geste 3 — Liquid Expand)
            wait_for_liquid_expand(page, False)
            page.get_by_role("button", name="+ Add option").click()
            wait_for_liquid_expand(page, True)
            page.wait_for_function(
                "() => { const el = document.querySelector('.forma-liquid-expand[data-open=\"true\"]'); return !!el && el.getBoundingClientRect().height > 10; }",
                timeout=4000,
                polling="raf",
            )
            option_name_input = page.get_by_label("Option name")
            option_name_input.wait_for(state="visible", timeout=4000)
            assert option_name_input.is_enabled(), "Liquid-expand option input must be interactive when open"
            option_name_input.fill("Zenbook S 14")
            page.get_by_label("Option price or meta").fill("$1,399")
            page.get_by_role("button", name="Add option", exact=True).click()
            wait_for_liquid_expand(page, False)
            wait_article_text(page, "Zenbook S 14", timeout=4000)
            wait_article_text(page, "4 finalists", timeout=4000)
            # Zenbook S 14 renders as a selectable radio row with its radio circle
            zenbook_radio = page.locator("[role='radio']", has_text="Zenbook S 14").first
            zenbook_radio.wait_for(state="visible", timeout=4000)
            has_radio_circle = page.evaluate(
                """(name) => {
                  const row = [...document.querySelectorAll('[role="radio"]')]
                    .find((el) => (el.textContent || '').includes(name));
                  if (!row) return false;
                  return [...row.querySelectorAll('span[aria-hidden="true"].rounded-full')].some((el) => {
                    const r = el.getBoundingClientRect();
                    return r.width >= 12 && r.width <= 24 && r.height >= 12 && r.height <= 24 && Math.abs(r.width - r.height) <= 2;
                  });
                }""",
                "Zenbook S 14",
            )
            assert has_radio_circle, "Zenbook S 14 radio row is missing its radio circle"
            zenbook_radio.click()
            page.wait_for_function(
                """({ name }) => {
                  const el = [...document.querySelectorAll('[role="radio"]')]
                    .find((node) => (node.textContent || '').includes(name));
                  return !!el && el.getAttribute('aria-checked') === 'true';
                }""",
                arg={"name": "Zenbook S 14"},
                timeout=4000,
                polling="raf",
            )
            # Re-select a scored finalist so the contribution bars and why panel stay populated for dark verification.
            page.locator("[role='radio']", has_text="ThinkPad X1 Carbon").first.click()
            page.wait_for_function(
                """({ name }) => {
                  const el = [...document.querySelectorAll('[role="radio"]')]
                    .find((node) => (node.textContent || '').includes(name));
                  return !!el && el.getAttribute('aria-checked') === 'true';
                }""",
                arg={"name": "ThinkPad X1 Carbon"},
                timeout=4000,
                polling="raf",
            )

            settings(page, "toggle-theme")
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(0, 0, 0)",
                timeout=4000,
                polling="raf",
            )
            dark_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
            assert dark_bg == "rgb(0, 0, 0)", f"Unexpected dark mode bg: {dark_bg}"
            assert_dark_monochrome(page, "1440x900-laptop-dark")
            settle_animations(page)
            contribution.wait_for(timeout=6000)
            assert contribution.first.is_visible(), "Contribution bars (matrix-contribution) are not visible on dark wide Laptop capture"
            why_toggle.wait_for(timeout=6000)
            assert why_toggle.first.get_attribute("aria-expanded") == "false", (
                "Why-leader panel must stay collapsed at 1440x900"
            )
            assert_no_monospace_kpis(page, "1440x900-laptop-dark")
            assert_single_primary_cta(page, "1440x900-laptop-dark")
            page.screenshot(path=str(ARTIFACTS / "03-dark-wide-laptop.png"), full_page=False)
            page.set_viewport_size({"width": 1280, "height": 800})
            page.wait_for_function("() => window.innerWidth === 1280", timeout=4000, polling="raf")
            settle_animations(page)
            assert_zero_dock_occlusion(page, "1280x800-laptop")
            contribution.wait_for(timeout=6000)
            assert contribution.first.is_visible(), "Contribution bars (matrix-contribution) are not visible on dark 1280 Laptop capture"
            assert why_toggle.first.get_attribute("aria-expanded") == "false", (
                "Why-leader panel must stay collapsed at 1280x800"
            )
            page.screenshot(path=str(ARTIFACTS / "10-dark-1280-laptop.png"), full_page=False)
            page.set_viewport_size({"width": 1440, "height": 900})
            page.wait_for_function("() => window.innerWidth === 1440", timeout=4000, polling="raf")
            settle_animations(page)

            # 6. Sprint Planner (TimelineBoard) + Phase filter + Checkbox toggle + Narrow 420x844 check
            start_scenario_from_home(page, "sprint")
            page.get_by_role("heading", name="Weekly Deep-Work Sprint Planner").wait_for(timeout=8000)
            # LOT 26: duplicate 'Reset week' button removed (TopBar owns Reset);
            # the timeline progress text proves the sprint surface is live.
            wait_article_text(page, "1 / 4 done", timeout=8000)
            settle_animations(page)
            assert_zero_dock_occlusion(page, "1440x900-sprint")
            wait_article_text(page, "1 / 4 done", timeout=6000)
            # The only progress mark on a list is the monochrome count in its header.
            board_list = page.locator("article [data-board-list]").first
            progress_gap_px = board_list.evaluate(
                """list => {
                  const board = list.closest("section");
                  const counter = board?.querySelector('[role="status"]');
                  const arc = counter?.querySelector('circle[stroke-dasharray]');
                  if (!arc || Number(arc.getAttribute('stroke-dashoffset')) !== 0.75) return -1;
                  if (board.querySelector('.forma-progress-sheen, [role="progressbar"]')) return -1;
                  return list.getBoundingClientRect().top - counter.getBoundingClientRect().bottom;
                }"""
            )
            assert progress_gap_px >= 12, f"Invalid board progress or tight header gap ({progress_gap_px:.1f}px)"
            # Meeting a target must not turn a full-width gauge green.
            focus = page.locator('article input[type="range"]').first
            goal = page.get_by_role("progressbar", name="Focus hours vs 32 h target")
            for key, percent in [("ArrowRight", "100"), ("ArrowLeft", "69")]:
                for _ in range(5):
                    focus.press(key)
                settle_animations(page)
                assert goal.get_attribute("aria-valuenow") == percent
                assert goal.evaluate(
                    """el => {
                      const fill = el.firstElementChild;
                      if (!fill) return false;
                      const style = getComputedStyle(fill);
                      const hasFill = (style.backgroundImage && style.backgroundImage !== 'none')
                        || (style.backgroundColor && style.backgroundColor !== 'rgba(0, 0, 0, 0)');
                      return el.clientHeight >= 8 && el.clientHeight <= 16 && hasFill;
                    }"""
                ), "Sculpted SparkBar must render 8-16px height with visible fill"
            # Geste 1 — Travel Lens inside TimelineBoard's phase filter
            timeline_lens_selector = '[role="radiogroup"][aria-label="Filter by phase"]'
            timeline_lens_before = assert_travel_lens_visible(
                page, "1440x900-sprint-timeline", timeline_lens_selector
            )
            phase_radio = page.get_by_role("radio", name="Wed–Thu")
            checkboxes = board_list.get_by_role("checkbox")
            def row_states():
                return checkboxes.evaluate_all("""buttons => buttons.map(button => [
                  button.innerText.trim(), button.getAttribute("aria-checked")
                ])""")
            def phase_target():
                return phase_radio.evaluate("""button => {
                  const box = button.getBoundingClientRect();
                  const front = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
                  return [box.left, box.top, !!front && button.contains(front)];
                }""")
            source_rows = row_states()
            assert len(source_rows) == 4, source_rows
            phase_radio.scroll_into_view_if_needed()
            before_filter = phase_target()
            phase_radio.click()
            at_click = phase_target()
            wait_travel_lens_transform_changed(
                page, "1440x900-sprint-timeline", timeline_lens_selector, timeline_lens_before
            )
            page.get_by_role("checkbox", name="Block two 90-minute maker mornings").wait_for(
                state="detached", timeout=4000
            )
            settle_animations(page)
            # A single row should fit its text; protect the actual target rather than
            # reserving an empty rectangle equivalent to several invisible rows.
            assert phase_radio.get_attribute("aria-checked") == "true"
            for x, y, unobstructed in [at_click, phase_target()]:
                assert before_filter[2] and unobstructed and abs(x-before_filter[0])<=1 and abs(y-before_filter[1])<=1, (
                    "The phase control moved under the pointer", before_filter, x, y
                )
            assert checkboxes.count() == 1 and row_states()[0] in source_rows
            gap = board_list.evaluate("""list => {
              const row = list.querySelector('[role="checkbox"]')?.closest('.forma-wave-row');
              return row ? list.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom : -100;
            }""")
            assert -1 <= gap <= 12, f"Empty or clipped space after the visible milestone: {gap:.1f}px"
            wait_article_text(page, "1 / 4 done", timeout=4000)
            page.get_by_role("radio", name="All").click()
            checkboxes.nth(3).wait_for(state="visible",timeout=4000)
            assert row_states() == source_rows, "Filtering changed a milestone, its order or its checkmark"
            cb = page.get_by_role("checkbox", name="Batch meetings into two afternoons")
            cb.wait_for(state="visible", timeout=4000)
            before_checked = cb.get_attribute("aria-checked")
            original_checked = before_checked or "false"
            # Geste 4 — Confirmation Optical Wave on this TimelineItem check-off
            install_optical_wave_probe(page)
            cb.click()
            expected_checked = "false" if before_checked == "true" else "true"
            page.wait_for_function(
                """({ label, checked }) => {
                  const el = [...document.querySelectorAll('[role="checkbox"]')]
                    .find((node) => (node.textContent || '').includes(label));
                  return !!el && el.getAttribute('aria-checked') === checked;
                }""",
                arg={"label": "Batch meetings into two afternoons", "checked": expected_checked},
                timeout=4000,
                polling="raf",
            )
            wait_for_optical_wave_sample(page, "1440x900-sprint-checkbox")
            wait_for_optical_wave_cleanup(page, "1440x900-sprint-checkbox")
            wait_article_text(page, "2 / 4 done", timeout=4000)
            arc = page.locator('article [role="status"] circle[stroke-dasharray]').first
            assert arc.get_attribute("stroke-dashoffset") == "0.5", "Ring failed to update with the count"
            page.screenshot(path=str(ARTIFACTS / "04-dark-sprint-progress.png"), full_page=False)
            # Geste 4 (reduced motion): the same confirmation toggles this item
            # back and must emit NO wave under prefers-reduced-motion: reduce.
            install_optical_wave_probe(page)
            page.emulate_media(reduced_motion="reduce")
            try:
                cb.click()
                page.wait_for_function(
                    """({ label, checked }) => {
                      const el = [...document.querySelectorAll('[role="checkbox"]')]
                        .find((node) => (node.textContent || '').includes(label));
                      return !!el && el.getAttribute('aria-checked') === checked;
                    }""",
                    arg={"label": "Batch meetings into two afternoons", "checked": original_checked},
                    timeout=4000,
                    polling="raf",
                )
                wait_two_raf(page)
                settle_animations(page)
                reduced_wave_samples = optical_wave_samples(page)
                assert reduced_wave_samples == [], (
                    f"Optical wave emitted under prefers-reduced-motion: reduce: {reduced_wave_samples}"
                )
                assert page.evaluate(
                    "document.querySelectorAll('[data-testid=\"forma-optical-wave\"]').length"
                ) == 0, "Optical wave element present under prefers-reduced-motion: reduce"
            finally:
                page.emulate_media(reduced_motion="no-preference")
                stop_optical_wave_probe(page)

            overflow_wide = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            page.set_viewport_size({"width": 420, "height": 844})
            page.wait_for_function("() => window.innerWidth === 420", timeout=4000, polling="raf")
            overflow_narrow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            assert_zero_dock_occlusion(page, "420x844-sprint", check_above_fold=False)
            # Sample immediately, not just after settling. Changing the OS motion
            # setting must not replay an entrance across either fixed boundary.
            boundary_px = page.evaluate("""async () => {
                const stage = document.querySelector(".forma-arrive-stage");
                const dock = document.querySelector(".forma-dock-shell").parentElement;
                const top = document.querySelector(".forma-arrive-top");
                let worst = 0;
                for (let frame = 0; frame <= 20; frame++) {
                    if (frame) await new Promise(resolve => requestAnimationFrame(resolve));
                    const box = stage.getBoundingClientRect();
                    worst = Math.max(worst, box.bottom - dock.getBoundingClientRect().top,
                                     top.getBoundingClientRect().bottom - box.top);
                }
                return worst;
            }""")
            assert boundary_px == 0, f"Motion preference change overlaps chrome: {boundary_px}px"
            devtools_count = page.locator("[data-openui-devtools-auto-mount]").count()
            assert devtools_count == 0, f"Unexpected auto-mounted OpenUI devtools widget ({devtools_count})"
            settle_animations(page)
            # LOT 26: sprint is a deliberate 2-KPI surface (mMode duplicate removed).
            assert_no_orphan_metric_tiles(page, "420x844-sprint", require_three_grid=False)
            wait_two_raf(page)  # let the post-resize compositor frame paint before capture
            page.screenshot(path=str(ARTIFACTS / "04-dark-narrow-sprint.png"), full_page=False)
            page.evaluate("document.querySelector('main')?.parentElement?.scrollTo(0, 520)")
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "08-dark-narrow-timeline.png"), full_page=False)

            # 6b. Smart Free-Form Prompt Parsing in Instant mode ("10-day Japan trip for 2, €4500")
            page.set_viewport_size({"width": 1440, "height": 900})
            page.wait_for_function("() => window.innerWidth === 1440", timeout=4000, polling="raf")
            settings(page, "toggle-theme")
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(248, 250, 252)",
                timeout=4000,
                polling="raf",
            )
            page.keyboard.press("Escape")
            start_scenario_from_home_prompt = "10-day Japan trip budget for 2, €4500"
            open_home_canvas(page)
            ensure_offline_mode(page)
            prompt_input = page.get_by_test_id("forma-home-input")
            prompt_input.fill(start_scenario_from_home_prompt)
            page.get_by_test_id("forma-home-send-orb").click()
            try:
                page.get_by_role("heading", name="Japan Trip Budget").wait_for(timeout=8000)
            except Exception as exc:
                raise AssertionError(f"Japan Trip Budget missing. Body:\n{page.locator('body').inner_text()[:500]}") from exc
            wait_article_text(page, "€4,500", timeout=6000)
            assert_zero_dock_occlusion(page, "1440x900-japan-trip")
            # Primary ActionButton enabled == stream 100% finished (crisp, non-dimmed)
            wait_button_enabled(page, "Fund from savings runway")
            settle_animations(page)
            assert_column_balance(page, "1440x900-japan-trip")
            assert_single_primary_cta(page, "1440x900-japan-trip")
            page.screenshot(path=str(ARTIFACTS / "11-light-wide-japan-trip.png"), full_page=False)

            # 6c. Sixth flagship screen — Spend Audit (subscriptions) in Luminous Obsidian.
            # (The Rent vs Buy signature verification now runs at cold boot above.)
            settings(page, "toggle-theme")
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(0, 0, 0)",
                timeout=4000,
                polling="raf",
            )
            spend_dark_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
            assert spend_dark_bg == "rgb(0, 0, 0)", f"Unexpected dark mode bg (Spend Audit): {spend_dark_bg}"
            assert_dark_monochrome(page, "1440x900-spend-audit-dark")
            start_scenario_from_home(page, "subscriptions")
            page.get_by_role("heading", name="Monthly subscription plan").wait_for(timeout=8000)
            wait_button_enabled(page, "Try a 20% reduction")
            assert_zero_dock_occlusion(page, "1440x900-spend-audit")
            assert_column_balance(page, "1440x900-spend-audit")
            assert_no_duplicate_copy_buttons(page, "spend-audit")
            assert_single_primary_cta(page, "1440x900-spend-audit-dark")
            settle_animations(page)
            assert_action_strip_unclipped(page, "1440x900-spend-audit")
            assert_no_monospace_kpis(page, "1440x900-spend-audit-dark")
            page.screenshot(path=str(ARTIFACTS / "14-dark-wide-spend-audit.png"), full_page=False)
            assert_subscription_projection(page)
            # Back to Architectural White for the light workspace/compare flow below
            settings(page, "toggle-theme")
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(248, 250, 252)",
                timeout=4000,
                polling="raf",
            )

            # 7. Living Workspace Switching + Reload Persistence (Savings $2,080 + Laptop custom Zenbook S 14)
            page.get_by_test_id("space-title").click()
            savings_tab = page.get_by_role("tab", name="Savings & Runway Simulator")
            savings_tab.wait_for(timeout=6000)
            t_switch = time.perf_counter()
            savings_tab.click()
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=6000)
            wait_article_text(page, "$2,080", timeout=6000)
            wait_two_raf(page)
            workspace_switch_ms = round((time.perf_counter() - t_switch) * 1000.0, 1)
            assert "8.5% stress yield" in page.locator("article").inner_text()
            savings_ws_id = find_workspace_id_by_title(page, "Savings & Runway Simulator")
            wait_for_workspace_state(page, savings_ws_id, "$rate", 40)
            wait_for_workspace_first(page, savings_ws_id)
            # Lock Savings decision and verify status + living verdict survive full reload
            page.get_by_test_id("space-title").click()
            verdict_pill = page.locator('[role="tab"][aria-selected="true"] [data-testid="workspace-verdict"]')
            verdict_pill.wait_for(timeout=4000)
            savings_verdict_pill = verdict_pill.inner_text().strip()
            assert len(savings_verdict_pill) > 0, "Expected non-empty living verdict pill in WorkspaceBar"
            page.keyboard.press("Escape")
            more(page)
            page.get_by_role("menuitem", name="Lock decision").click()
            more(page)
            page.get_by_role("menuitem", name="Unlock decision").wait_for(timeout=4000)
            settle_animations(page)
            page.keyboard.press("Escape")
            page.get_by_test_id("space-title").click()
            workspace_bar_text = page.get_by_role("tablist").inner_text()
            assert "Patched live" not in workspace_bar_text, (
                f"LOT20: duplicate Patched-live badge still in WorkspaceBar: {workspace_bar_text!r}"
            )
            assert not re.search(r"\+\d", workspace_bar_text), (
                f"LOT20: +N patch counter still on a WorkspaceBar tab: {workspace_bar_text!r}"
            )
            page.screenshot(path=str(ARTIFACTS / "05-light-wide-workspaces.png"), full_page=False)

            page.keyboard.press("Escape")
            more(page)
            note_toggle = page.get_by_test_id("forma-note-toggle")
            note_toggle.wait_for(state="visible", timeout=4000)
            note_toggle.click()
            note_input = page.get_by_label("Decision note")
            note_input.wait_for(state="visible", timeout=4000)
            assert note_input.evaluate("el => el.closest('[data-testid=space-menu]') !== null")
            assert not page.locator("header textarea").count()
            note_box = note_input.bounding_box()
            assert note_box is not None, "Decision note input must have a bounding box while open"
            assert note_box["width"] <= 480, f"LOT21: decision note field too wide ({note_box['width']:.0f}px > 480px)"
            assert note_box["height"] <= 144 and note_box["width"] + note_box["x"] <= 1440, note_box
            decision_note_compact_ok = True
            note_input.fill("Hold until rates drop below 5.8%")
            page.get_by_role("button", name="Save", exact=True).click()
            more(page)
            page.wait_for_function(
                "() => (document.querySelector('[data-testid=\"forma-note-toggle\"]')?.textContent || '').includes('Edit note')",
                timeout=4000,
                polling="raf",
            )
            page.get_by_test_id("forma-note-toggle").click()
            assert page.get_by_label("Decision note").input_value() == "Hold until rates drop below 5.8%", (
                "Saved decision note must re-open inside the note editor before reload"
            )

            # Full reload -> Savings $state + locked status + Laptop custom Zenbook S 14 must all survive!
            page.reload(wait_until="domcontentloaded")
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=8000)
            wait_article_text(page, "$2,080", timeout=8000)
            assert "8.5% stress yield" in page.locator("article").inner_text()
            more(page)
            page.get_by_role("menuitem", name="Unlock decision").wait_for(timeout=4000)
            # LOT 15 hard gate (post-reload): the decision note persisted.
            page.wait_for_function(
                "() => (document.querySelector('[data-testid=\"forma-note-toggle\"]')?.textContent || '').includes('Edit note')",
                timeout=4000,
                polling="raf",
            )
            page.get_by_test_id("forma-note-toggle").click()
            assert page.get_by_label("Decision note").input_value() == "Hold until rates drop below 5.8%", (
                "Decision note must survive page.reload()"
            )
            page.keyboard.press("Escape")
            page.get_by_test_id("space-title").click()
            page.get_by_role("tab", name="Laptop & Gear Decision Matrix").click()
            wait_article_text(page, "Zenbook S 14", timeout=6000)
            page.get_by_test_id("space-title").click()
            page.get_by_role("tab", name="Savings & Runway Simulator").click()
            wait_article_text(page, "$2,080", timeout=6000)
            page.get_by_test_id("space-title").click()
            active_tab = page.get_by_role("tab", name="Savings & Runway Simulator")
            active_tab.focus()
            active_tab.press("ArrowRight")
            assert page.locator('[role="tab"]:focus').get_attribute('aria-selected') == 'false'
            page.keyboard.press("Home")
            assert page.get_by_role("tab").first.evaluate("el => el === document.activeElement")
            page.keyboard.press("End")
            assert page.get_by_role("tab").last.evaluate("el => el === document.activeElement")
            page.keyboard.press("Enter")
            page.get_by_test_id("space-switcher").wait_for(state="detached")
            page.get_by_test_id("space-title").click()
            page.get_by_role("tab", name="Savings & Runway Simulator").click()
            wait_article_text(page, "$2,080", timeout=6000)
            # Compare modal opens cleanly when >= 2 workspaces saved
            more(page, "space-compare")
            page.get_by_role("dialog", name="Compare saved workspaces").wait_for(timeout=4000)
            page.keyboard.press("Escape")
            page.get_by_role("dialog", name="Compare saved workspaces").wait_for(state="detached", timeout=4000)

            # 9. Clicking the quiet TopBar connection settings icon opens LiveConnectModal cleanly.
            settings(page, "forma-connection-settings")
            page.get_by_role("dialog", name="Connect live OpenUI").wait_for(timeout=4000)
            settle_animations(page)
            # Luminous Kinetic glass modal over strengthened scrim — surface text never bleeds through.
            modal_bg = page.get_by_role("dialog", name="Connect live OpenUI").evaluate(
                "el => getComputedStyle(el).backgroundColor"
            )
            scrim_bg = page.evaluate(
                "() => { const s = document.querySelector('.forma-backdrop-scrim'); return s ? getComputedStyle(s).backgroundColor : ''; }"
            )
            assert modal_bg in ("rgb(255, 255, 255)", "rgba(255, 255, 255, 0.9)"), f"Unexpected light live modal bg: {modal_bg!r}"
            assert scrim_bg == "rgba(6, 7, 11, 0.52)", f"Modal scrim must use Luminous scrim token, got: {scrim_bg!r}"
            modal_opaque_ok = True
            assert_no_monospace_kpis(page, "live-connect-modal")
            page.screenshot(path=str(ARTIFACTS / "06-light-live-modal.png"), full_page=False)
            page.keyboard.press("Escape")
            page.get_by_role("dialog", name="Connect live OpenUI").wait_for(state="detached", timeout=4000)
            wait_for_workspace_first(page, savings_ws_id)

            # 9b. Second documented placeholder prompt -> Savings & Runway (never planner).
            # No server key in this harness: the pill reads Demo · Connect AI
            # and the engine is already Instant — no toggle click needed.
            prompt_input = new_prompt(page)
            prompt_input.fill("Simulate saving $8k income at 30% for 48 months")
            page.get_by_role("button", name="Send prompt").click()
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=8000)
            for needle in ("$8,000", "30%", "48 months"):
                wait_article_text(page, needle, timeout=6000)
            custom_savings_text = page.locator("article").inner_text()
            assert "Daily planner" not in custom_savings_text, (
                f"Veto #7 failed: second placeholder prompt fell back to planner:\n{custom_savings_text}"
            )
            assert "$8,000" in custom_savings_text and "30%" in custom_savings_text and "48 months" in custom_savings_text, (
                f"Veto #7 failed: second placeholder prompt values missing:\n{custom_savings_text}"
            )

            # 9c. Inline numeric edit on SliderControl persists live ($8,000 -> $6,400)
            page.get_by_role("button", name="Edit Monthly income value").click()
            income_input = page.get_by_label("Edit Monthly income value")
            income_input.fill("6400")
            income_input.press("Enter")
            wait_article_text(page, "$6,400", timeout=4000)

            # 9d. Fork Plan B -> tweak slider -> surgical A/B Compare signed net delta
            more(page, "space-fork")
            page.get_by_test_id("space-title").filter(has_text="Plan B").wait_for(timeout=4000)
            rate_b = page.get_by_role("slider", name="Savings rate", exact=True)
            rate_b.fill("45")
            wait_article_text(page, "45%", timeout=4000)
            more(page, "space-compare")
            compare_dialog = page.get_by_role("dialog", name="Compare saved workspaces")
            compare_dialog.wait_for(timeout=4000)
            compare_delta_el = compare_dialog.get_by_test_id("compare-delta")
            compare_delta_el.wait_for(timeout=4000)
            compare_delta_text = compare_delta_el.inner_text().strip()
            assert "+$" in compare_delta_text, f"Expected immediate signed positive delta after flushing Plan B, got: {compare_delta_text!r}"
            # Compare defaults: "Changes only" pressed, and no raw S1/S2/S3 flags as <th> headers
            changes_only = compare_dialog.get_by_role("button", name="Changes only")
            changes_only.wait_for(timeout=4000)
            assert changes_only.get_attribute("aria-pressed") == "true", (
                'Expected "Changes only" to be pressed by default when comparing Plan A vs Plan B'
            )
            compare_header_texts = page.evaluate(
                """() => [...document.querySelectorAll('[role="dialog"] th')]
                  .map((el) => (el.textContent || '').trim())"""
            )
            for raw_flag in ("S1", "S2", "S3"):
                assert raw_flag not in compare_header_texts, (
                    f"Raw internal flag {raw_flag!r} leaked as a Compare table header: {compare_header_texts}"
                )
            settle_animations(page)
            assert_no_monospace_kpis(page, "compare-modal-open")
            # LOT 13 hard gate: diff rows carry units (Savings rate 30% -> 45%)
            # and no toast leaks behind the modal scrim while Compare is open.
            compare_text = compare_dialog.inner_text()
            assert "Savings rate" in compare_text, f"Compare diff table missing Savings rate row:\n{compare_text}"
            assert "30%" in compare_text and "45%" in compare_text, (
                f"Compare diff table missing unit values 30%/45%:\n{compare_text}"
            )
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"forma-toast\"]') === null",
                timeout=4000,
                polling="raf",
            )
            assert page.get_by_test_id("forma-toast").count() == 0, (
                "Toast must be hidden behind the Compare modal scrim while the modal is open"
            )
            page.screenshot(path=str(ARTIFACTS / "13-light-wide-compare.png"), full_page=False)
            page.keyboard.press("Escape")
            compare_dialog.wait_for(state="detached", timeout=4000)

            # 9e. Validated .openui snapshot import via Export menu
            sample_openui = (
                'root = Surface([head, panel])\n'
                'head = SurfaceHeader("Imported Studio Check", "Snapshot")\n'
                'panel = ControlPanel("Checks", [m1])\n'
                'm1 = MetricTile("Imported metric", "$9,900", "Verified snapshot", "positive")\n'
            )
            more(page, "space-settings")
            with page.expect_file_chooser(timeout=4000) as fc_info:
                page.get_by_test_id("restore-backup").click()
            fc_info.value.set_files([{"name": "studio-check.openui", "mimeType": "text/plain", "buffer": sample_openui.encode("utf-8")}])
            page.get_by_role("heading", name="Imported Studio Check").wait_for(timeout=6000)
            wait_article_text(page, "$9,900", timeout=4000)
            # Clean up imported snapshot, then make Rent vs Buy the newest
            # workspace so the production preview cold-boots on it cleanly.
            more(page, "space-settings", "space-delete")
            assert "Imported Studio Check" in page.get_by_test_id("space-menu").inner_text()
            page.get_by_test_id("space-confirm").click()
            page.get_by_role("heading", name="Imported Studio Check").wait_for(state="detached", timeout=4000)
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=6000)
            start_scenario_from_home(page, "rent-vs-buy")
            page.get_by_role("heading", name="Illustrative comparison").wait_for(timeout=8000)
            rent_ws_id = find_workspace_id_by_title(page, "Rent vs Buy Home Simulator")
            wait_for_workspace_first(page, rent_ws_id)

            # 9f. Private localOnly workspaces withhold "Copy share link" in ExportMenu
            # (full #forma= share-link round-trip is verified on a non-private Live surface below).
            more(page, "space-export")
            assert page.get_by_role("menuitem", name="Copy share link").count() == 0, (
                "Private localOnly workspace must not expose Copy share link"
            )
            page.keyboard.press("Escape")

            # 9g. Instant free-form Japan trip budget generation settles cleanly without blueprint leftover
            prompt_input = new_prompt(page)
            prompt_input.fill("10-day Japan trip budget for 2, €4500")
            page.get_by_role("button", name="Send prompt").click()
            page.get_by_role("heading", name="Japan Trip Budget").wait_for(timeout=8000)
            wait_article_text(page, "€4,500", timeout=6000)
            wait_button_enabled(page, "Fund from savings runway")
            assert page.get_by_test_id("forma-generation-blueprint").count() == 0, (
                "GenerationBlueprint must disappear cleanly once the surface settles"
            )
            settle_animations(page)
            start_scenario_from_home(page, "rent-vs-buy")
            page.get_by_role("heading", name="Illustrative comparison").wait_for(timeout=8000)
            wait_button_enabled(page, "Copy assumptions")
            rent_ws_id = find_workspace_id_by_title(page, "Rent vs Buy Home Simulator")
            wait_for_workspace_first(page, rent_ws_id)

            # 9h. SelectControl via .openui import: menu highlight + tick draw,
            # then a reactive MetricTile that follows the selection instantly.
            select_openui = (
                '$cadence = "Weekly"\n'
                'root = Surface([head, panel])\n'
                'head = SurfaceHeader("Cadence Studio Check", "Snapshot")\n'
                'panel = ControlPanel("Checks", [sel, metrics])\n'
                'sel = SelectControl("cadence", "Cadence", $cadence, ["Daily", "Weekly", "Monthly"])\n'
                'metrics = MetricStrip([m1])\n'
                'm1 = MetricTile("Cadence", $cadence, "Verified snapshot", "positive")\n'
            )
            more(page, "space-settings")
            with page.expect_file_chooser(timeout=4000) as fc_info:
                page.get_by_test_id("restore-backup").click()
            fc_info.value.set_files([{"name": "cadence-check.openui", "mimeType": "text/plain", "buffer": select_openui.encode("utf-8")}])
            page.get_by_role("heading", name="Cadence Studio Check").wait_for(timeout=6000)
            select_trigger = page.get_by_test_id("forma-select")
            select_trigger.wait_for(state="visible", timeout=6000)
            select_trigger.click()
            select_menu = page.get_by_test_id("forma-select-menu")
            select_menu.wait_for(state="visible", timeout=4000)
            assert select_menu.locator(".forma-menu-highlight").count() >= 1, (
                "SelectControl menu must render its gliding .forma-menu-highlight"
            )
            assert page.locator(".forma-tick-draw").count() >= 1, (
                "SelectControl selected option must draw its .forma-tick-draw checkmark"
            )
            select_menu_text = select_menu.inner_text()
            assert "Daily" in select_menu_text and "Weekly" in select_menu_text and "Monthly" in select_menu_text, (
                f"SelectControl menu options missing:\n{select_menu_text}"
            )
            page.get_by_role("option", name="Monthly").click()
            select_menu.wait_for(state="detached", timeout=4000)
            page.wait_for_function(
                """() => {
                  const delta = [...document.querySelectorAll('article span')]
                    .find((el) => (el.textContent || '').trim() === 'Verified snapshot');
                  return !!delta && (delta.previousElementSibling?.textContent || '').trim() === 'Monthly';
                }""",
                timeout=4000,
                polling="raf",
            )
            assert "Monthly" in (select_trigger.first.inner_text() or ""), (
                "SelectControl trigger must display the newly selected Monthly value"
            )
            more(page, "space-settings", "space-delete")
            assert "Cadence Studio Check" in page.get_by_test_id("space-menu").inner_text()
            page.get_by_test_id("space-confirm").click()
            page.get_by_role("heading", name="Cadence Studio Check").wait_for(state="detached", timeout=4000)
            start_scenario_from_home(page, "rent-vs-buy")
            page.get_by_role("heading", name="Illustrative comparison").wait_for(timeout=8000)
            wait_button_enabled(page, "Copy assumptions")
            rent_ws_id = find_workspace_id_by_title(page, "Rent vs Buy Home Simulator")
            wait_for_workspace_first(page, rent_ws_id)

            # 9i. Refine mode: New | Refine toggle refines the living surface
            # in place ("switch to euros" -> €) without error, then back to New.
            rent_text_before_refine = page.locator("article").inner_text()
            assert "$" in rent_text_before_refine and "€" not in rent_text_before_refine, (
                f"Refine fixture must start as a $ surface:\n{rent_text_before_refine}"
            )
            ensure_capsule_expanded(page)
            assert not page.locator('[aria-label="Prompt mode"]').count()
            prompt_input = page.get_by_test_id("space-update")
            before_title = page.get_by_test_id("space-title").inner_text()
            prompt_input.fill("relabel all amounts in euros without converting")
            page.get_by_role("button", name="Send prompt").click()
            wait_article_text(page, "€", timeout=6000)
            page.get_by_role("heading", name="Illustrative comparison").wait_for(timeout=4000)
            assert page.get_by_test_id("space-title").inner_text() == before_title
            assert not page.get_by_test_id("forma-home-input").count()
            wait_for_workspace_first(page, rent_ws_id)

            # 9j. LOT 15 hard gate: ToggleSwitch + DataTable via .openui import —
            # switch flips aria-checked, header click sorts (aria-sort), row
            # click selects, then the temp workspace is removed cleanly.
            table_openui = (
                '$compact = false\n'
                '$pick = "alpha"\n'
                'root = Surface([head, toggle, table])\n'
                'head = SurfaceHeader("Table Studio Check", "Snapshot")\n'
                'toggle = ToggleSwitch("compact-rows", "Compact rows", $compact, "Denser rows for small screens")\n'
                'table = DataTable("Latency", ["Name", "p95 read", "Score"], [r1, r2, r3], $pick)\n'
                'r1 = TableRow("alpha", ["Alpha", "12 ms", "92"], "Best", @Set($pick, "alpha"))\n'
                'r2 = TableRow("beta", ["Beta", "42 ms", "84"], null, @Set($pick, "beta"))\n'
                'r3 = TableRow("gamma", ["Gamma", "8 ms", "77"])\n'
            )
            more(page, "space-settings")
            with page.expect_file_chooser(timeout=4000) as fc_info:
                page.get_by_test_id("restore-backup").click()
            fc_info.value.set_files([{"name": "table-check.openui", "mimeType": "text/plain", "buffer": table_openui.encode("utf-8")}])
            page.get_by_role("heading", name="Table Studio Check").wait_for(timeout=6000)
            toggle_switch = page.get_by_test_id("forma-toggle-switch")
            toggle_switch.wait_for(state="visible", timeout=6000)
            assert toggle_switch.get_attribute("aria-checked") == "false", (
                "ToggleSwitch must boot unchecked (aria-checked=false) for the LOT 15 flip gate"
            )
            toggle_switch.click()
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"forma-toggle-switch\"]')?.getAttribute('aria-checked') === 'true'",
                timeout=4000,
                polling="raf",
            )
            assert toggle_switch.get_attribute("aria-checked") == "true", "ToggleSwitch aria-checked must flip false -> true on click"
            page.get_by_test_id("forma-data-table").wait_for(state="visible", timeout=6000)
            page.get_by_role("button", name="Sort by Score").click()
            page.wait_for_function(
                """() => {
                  const btn = document.querySelector('[data-testid="forma-data-table"] [aria-label="Sort by Score"]');
                  return btn?.closest('[role="columnheader"]')?.getAttribute('aria-sort') === 'ascending';
                }""",
                timeout=4000,
                polling="raf",
            )
            beta_row = page.locator('[data-testid="forma-data-table"] [data-row-id="beta"]')
            beta_row.click()
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"forma-data-table\"] [data-row-id=\"beta\"]')?.getAttribute('data-selected') === 'true'",
                timeout=4000,
                polling="raf",
            )
            more(page, "space-settings", "space-delete")
            assert "Table Studio Check" in page.get_by_test_id("space-menu").inner_text()
            page.get_by_test_id("space-confirm").click()
            page.get_by_role("heading", name="Table Studio Check").wait_for(state="detached", timeout=4000)
            start_scenario_from_home(page, "rent-vs-buy")
            page.get_by_role("heading", name="Illustrative comparison").wait_for(timeout=8000)
            wait_button_enabled(page, "Copy assumptions")
            rent_ws_id = find_workspace_id_by_title(page, "Rent vs Buy Home Simulator")
            wait_for_workspace_first(page, rent_ws_id)

            # 9k. LOT 15 hard gate: universal instant compare — the free-form
            # "Compare Lisbon vs Tokyo vs Berlin" prompt streams an unranked EvidenceGrid
            # with all three candidates at 0 errors, then the temp workspace is
            # removed and Rent vs Buy restored.
            prompt_input = new_prompt(page)
            prompt_input.fill("Compare Lisbon vs Tokyo vs Berlin")
            page.get_by_role("button", name="Send prompt").click()
            page.get_by_role("heading", name="Lisbon vs Tokyo vs Berlin").wait_for(timeout=8000)
            wait_button_enabled(page, "Copy summary")
            page.locator('[data-evidence-status="missing"]').wait_for(state="visible", timeout=6000)
            assert "leads the shortlist" not in page.inner_text("main")
            for city in ("Lisbon", "Tokyo", "Berlin"):
                page.locator(f'[data-candidate-id="{city.lower()}"]').wait_for(state="visible", timeout=6000)
            assert not console_errors, f"Console errors during universal instant compare: {console_errors}"
            assert not page_errors, f"Page errors during universal instant compare: {page_errors}"
            more(page, "space-advanced", "space-inspector")
            page.wait_for_function(
                "() => document.querySelector('#forma-inspector')?.getAttribute('data-open') === 'true'",
                timeout=4000,
                polling="raf",
            )
            compare_inspector_text = page.locator("#forma-inspector").inner_text()
            assert "0 errors" in compare_inspector_text, (
                f"Universal instant compare must parse with 0 errors:\n{compare_inspector_text}"
            )
            # Sample raw positions BEFORE, THROUGH and AFTER closing; never
            # reset scrollLeft or subtract an existing horizontal displacement.
            page.evaluate("""() => {
              const main = document.querySelector("main");
              const stage = document.querySelector(".forma-arrive-stage");
              const samples = window.__inspectorClose = [];
              const record = () => {
                const r = main.getBoundingClientRect();
                samples.push({
                  left: r.left, right: r.right, vw: window.innerWidth,
                  scrollX: window.scrollX, stageScrollL: stage.scrollLeft,
                  excess: stage.scrollWidth - stage.clientWidth,
                  pageExcess: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                });
              };
              record();
              window.__endInspectorClose = () => { record(); window.__endInspectorClose = null; return samples; };
              const tick = () => {
                if (window.__endInspectorClose) { record(); requestAnimationFrame(tick); }
              };
              requestAnimationFrame(tick);
            }""")
            page.get_by_role("button", name="Close inspector").click()
            page.wait_for_function(
                "() => document.querySelector('#forma-inspector')?.getAttribute('data-open') === 'false'",
                timeout=4000,
                polling="raf",
            )
            page.evaluate("""async () => {
              const stage = document.querySelector(".forma-arrive-stage");
              await new Promise(resolve => requestAnimationFrame(resolve));
              await Promise.allSettled(stage.getAnimations().map(anim => anim.finished));
              await new Promise(resolve => requestAnimationFrame(resolve));
            }""")
            close_samples = page.evaluate("() => window.__endInspectorClose()")
            assert len(close_samples) >= 3, "Missing inspector close samples"
            for sample in close_samples:
                assert sample["left"] >= -0.5 and sample["right"] <= sample["vw"] + 0.5, sample
                assert sample["scrollX"] == 0 and sample["stageScrollL"] == 0, sample
                assert sample["excess"] <= 1 and sample["pageExcess"] <= 1, sample
            settle_animations(page)
            main_rect = page.locator("main").bounding_box()
            assert main_rect and main_rect["x"] >= 0, f"<main> must stay on-screen after inspector close: {main_rect}"
            page.screenshot(path=str(ARTIFACTS / "16-light-wide-universal-compare.png"), full_page=False)
            more(page, "space-settings", "space-delete")
            assert "Lisbon vs Tokyo vs Berlin" in page.get_by_test_id("space-menu").inner_text()
            page.get_by_test_id("space-confirm").click()
            page.get_by_role("heading", name="Lisbon vs Tokyo vs Berlin").wait_for(state="detached", timeout=4000)
            start_scenario_from_home(page, "rent-vs-buy")
            page.get_by_role("heading", name="Illustrative comparison").wait_for(timeout=8000)
            wait_button_enabled(page, "Copy assumptions")
            rent_ws_id = find_workspace_id_by_title(page, "Rent vs Buy Home Simulator")
            wait_for_workspace_first(page, rent_ws_id)

            # LOT 22: the TopBar logo returns Home (saved workspaces preserved)
            # and the Recent row reopens a saved workspace in one click.
            open_home_canvas(page)
            page.locator('[data-testid^="forma-home-recent-"]').first.wait_for(state="visible", timeout=4000)
            page.locator('[data-testid^="forma-home-recent-"]').first.click()
            page.locator("article").wait_for(timeout=8000)
            assert page.get_by_test_id("forma-home-canvas").count() == 0, (
                "LOT22: Recent click must leave the home canvas"
            )
            start_scenario_from_home(page, "rent-vs-buy")
            page.get_by_role("heading", name="Illustrative comparison").wait_for(timeout=8000)
            wait_button_enabled(page, "Copy assumptions")
            rent_ws_id = find_workspace_id_by_title(page, "Rent vs Buy Home Simulator")
            wait_for_workspace_first(page, rent_ws_id)

            dom_nodes = page.evaluate("document.querySelectorAll('*').length")
            context.close()

            # 10. Production preview: 3 cold isolated loads prove real split-chunk median speed.
            # Reuse the already-running preview_proc on PREVIEW_PORT instead of
            # spawning a second preview server.
            # Keep the actual service and network timings. A new browser alone would
            # receive all previously tested workspaces and land on My spaces.
            kill_group(rust_proc)
            env_rust["FORMA_DATA_DIR"] = os.path.join(tmp_profile, "cold-data")
            rust_proc = subprocess.Popen(
                [str(rust_bin)], cwd=str(ROOT), env=env_rust, start_new_session=True,
                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            )
            wait_http(f"http://127.0.0.1:{RUST_PORT}/api/health", timeout=10.0, proc=rust_proc)
            prod_first_heading_samples_ms: list[float] = []
            bundle_stats = bundle_metrics()
            prod_browser = p.chromium.launch(
                executable_path=CHROME_PATH,
                headless=True,
                args=["--no-first-run", "--disable-extensions"],
            )
            for _ in range(PROD_COLD_RUNS):
                prod_ctx = prod_browser.new_context(viewport={"width": 1440, "height": 900}, locale="en-US", color_scheme="light")
                prod_page = prod_ctx.new_page()
                prod_page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
                prod_page.on("pageerror", lambda e: page_errors.append(str(e)))
                prod_page.on(
                    "requestfailed",
                    lambda req: failed_requests.append(f"{req.method} {req.url} ({req.failure})")
                    if req.failure != "net::ERR_ABORTED"
                    else None,
                )
                t_prod = time.perf_counter()
                prod_page.goto(f"http://127.0.0.1:{PREVIEW_PORT}/", wait_until="domcontentloaded")
                prod_page.get_by_role("heading", name="What are you working out?").wait_for(timeout=10000)
                prod_page.get_by_test_id("open-blank-tools").wait_for(state="visible")
                assert not prod_page.get_by_test_id("blank-tools").is_visible()
                prod_first_heading_samples_ms.append(round((time.perf_counter() - t_prod) * 1000.0, 1))
                prod_ctx.close()
            prod_first_heading_ms = round(percentile_value(prod_first_heading_samples_ms, 50), 1)
            prod_browser.close()
            prod_browser = None

            # 11. LOT 21 correction: real-key Live path, end to end.
            # A second Rust instance runs with a server-side key pointed at a
            # local mock OpenAI-compatible gateway (only the upstream model
            # is faked). This proves what the no-key harness cannot: the
            # auto-Live pill engages at boot and free home text streams a
            # real Live surface through Rust -> gateway -> parser -> Renderer.
            live_mock_server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), MockGatewayHandler)
            live_mock_server.mock_program = LIVE_MOCK_PROGRAM  # type: ignore[attr-defined]
            live_mock_server.captured_requests = []  # type: ignore[attr-defined]
            mock_port = int(live_mock_server.server_address[1])
            threading.Thread(target=live_mock_server.serve_forever, daemon=True).start()

            live_rust_port = pick_free_port()
            live_preview_port = pick_free_port()
            env_live_rust = os.environ.copy()
            env_live_rust["PATH"] = f"{os.path.expanduser('~/.cargo/bin')}:{env_live_rust.get('PATH', '')}"
            env_live_rust["CARGO_BUILD_JOBS"] = "1"
            env_live_rust["FORMA_RUST_PORT"] = str(live_rust_port)
            env_live_rust["FORMA_DATA_DIR"] = os.path.join(tmp_profile, "forma-live-data")
            env_live_rust["THESYS_API_KEY"] = LIVE_MOCK_KEY
            env_live_rust["OPENAI_API_KEY"] = ""
            env_live_rust["OPENUI_BASE_URL"] = f"http://127.0.0.1:{mock_port}/v1"
            env_live_rust.pop("OPENUI_MODEL", None)
            live_rust_proc = subprocess.Popen(
                [str(rust_bin)],
                cwd=str(ROOT),
                env=env_live_rust,
                start_new_session=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            wait_http(f"http://127.0.0.1:{live_rust_port}/api/health", timeout=10.0, proc=live_rust_proc)
            with urllib.request.urlopen(f"http://127.0.0.1:{live_rust_port}/api/live/status", timeout=2.0) as r:
                live_status_raw = r.read().decode("utf-8")
            live_status = json.loads(live_status_raw)
            assert live_status.get("available") is True, f"LOT21 live phase: status must be available: {live_status!r}"
            assert live_status.get("provider") == "openai-compatible", f"LOT21 live phase: custom base must select openai-compatible: {live_status!r}"
            assert LIVE_MOCK_KEY not in live_status_raw and "api_key" not in live_status_raw, (
                "LOT21 live phase: server key leaked into /api/live/status"
            )

            env_live_preview = os.environ.copy()
            env_live_preview["NODE_OPTIONS"] = "--max-old-space-size=1024"
            env_live_preview["FORMA_RUST_URL"] = f"http://127.0.0.1:{live_rust_port}"
            # Two guards for the second preview: `--bypass-lock` because Vite
            # refuses a concurrent preview of the same project
            # (vite:command-lock), and a fresh-port retry because the
            # pre-picked port can be taken by an ephemeral client port (e.g.
            # curl -> mock gateway) between pick and bind.
            live_preview_ready = False
            for _attempt in range(3):
                live_preview_proc = subprocess.Popen(
                    [str(ROOT / "node_modules/.bin/vite"), "preview", "--host", "127.0.0.1", "--port", str(live_preview_port), "--strictPort", "--bypass-lock"],
                    cwd=str(ROOT),
                    env=env_live_preview,
                    start_new_session=True,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                try:
                    wait_http(f"http://127.0.0.1:{live_preview_port}/", timeout=20.0, proc=live_preview_proc)
                    live_preview_ready = True
                    break
                except RuntimeError:
                    kill_group(live_preview_proc)
                    live_preview_proc = None
                    live_preview_port = pick_free_port()
            assert live_preview_ready, "LOT21 live phase: vite preview never became ready on any port"

            live_browser = p.chromium.launch(
                executable_path=CHROME_PATH,
                headless=True,
                args=["--no-first-run", "--disable-extensions"],
            )
            try:
                live_ctx = live_browser.new_context(viewport={"width": 1440, "height": 900}, locale="en-US", color_scheme="light")
                live_page = live_ctx.new_page()
                live_page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
                live_page.on("pageerror", lambda e: page_errors.append(str(e)))
                live_page.on(
                    "requestfailed",
                    lambda req: failed_requests.append(f"{req.method} {req.url} ({req.failure})")
                    if req.failure != "net::ERR_ABORTED"
                    else None,
                )
                live_page.goto(f"http://127.0.0.1:{live_preview_port}/", wait_until="domcontentloaded")
                live_page.get_by_role("heading", name="What are you working out?").wait_for(timeout=10000)
                # Veto #4: zero visible AI-mode pills; auto-live activates silently when gateway is configured.
                more(live_page)
                live_conn = live_page.get_by_test_id("forma-connection-settings")
                live_conn.wait_for(state="visible", timeout=8000)
                live_page.wait_for_function(
                    "() => document.querySelector('[data-testid=\"forma-connection-settings\"]')?.getAttribute('data-live-status') === 'live'",
                    timeout=8000,
                    polling="raf",
                )
                live_page.keyboard.press("Escape")
                live_header_text = live_page.locator("header").first.inner_text().strip()
                assert "AI · Live" not in live_header_text, f"Veto #4: AI · Live pill must not appear: {live_header_text!r}"
                assert live_page.get_by_test_id("prompt-mode").count() == 0, "Veto #4: prompt-mode pill must not appear"
                explicit_live_consent_ok = True

                # Confirm offline toggle keeps requests strictly local before switching back to live.
                ensure_offline_mode(live_page, True)
                assert not live_mock_server.captured_requests
                live_page.get_by_test_id("forma-home-input").fill(HOME_PROMPT_FALLBACKS["savings"])
                live_page.get_by_test_id("forma-home-send-orb").click()
                live_page.locator("article").wait_for(timeout=10000)
                ensure_capsule_expanded(live_page)
                live_page.get_by_test_id("space-update").fill("relabel all amounts in euros without converting")
                live_page.get_by_test_id("space-update").press("Enter")
                wait_article_text(live_page, "€", timeout=6000)
                assert not live_mock_server.captured_requests
                open_home_canvas(live_page)
                ensure_offline_mode(live_page, False)

                live_prompt = "Compare Lisbon vs Tokyo vs Berlin"
                install_generation_blueprint_probe(live_page)

                def _delay_live_for_blueprint(route, request) -> None:
                    time.sleep(0.18)
                    route.continue_()

                live_page.route("**/api/live", _delay_live_for_blueprint)
                try:
                    live_page.get_by_test_id("forma-home-input").fill(live_prompt)
                    live_page.get_by_test_id("forma-home-send-orb").click()
                    wait_for_generation_blueprint_sample(live_page, "living-generation-blueprint")
                    live_page.get_by_role("heading", name="Live Gateway Check").wait_for(timeout=15000)
                    wait_article_text(live_page, "$9,900", timeout=8000)
                finally:
                    live_page.unroute("**/api/live", _delay_live_for_blueprint)
                    stop_generation_blueprint_probe(live_page)
                assert live_page.get_by_test_id("forma-generation-blueprint").count() == 0
                assert not console_errors, f"Console errors during live gateway e2e: {console_errors}"
                assert not page_errors, f"Page errors during live gateway e2e: {page_errors}"

                more(live_page, "space-advanced", "space-inspector")
                live_page.wait_for_function(
                    "() => document.querySelector('#forma-inspector')?.getAttribute('data-open') === 'true'",
                    timeout=4000,
                    polling="raf",
                )
                live_inspector_text = live_page.locator("#forma-inspector").inner_text()
                assert "0 errors" in live_inspector_text, f"Live gateway surface must parse with 0 errors:\n{live_inspector_text}"
                live_page.get_by_role("button", name="Close inspector").click()
                live_page.wait_for_function(
                    "() => document.querySelector('#forma-inspector')?.getAttribute('data-open') === 'false'",
                    timeout=4000,
                    polling="raf",
                )
                settle_animations(live_page)
                live_page.screenshot(path=str(ARTIFACTS / "17-light-wide-live-gateway.png"), full_page=False)

                # Share-link round-trip (#forma=...) on non-private Live surface
                live_page.evaluate("""() => {
                  window.__formaCopiedShareUrl = "";
                  const capture = async (text) => { window.__formaCopiedShareUrl = String(text); };
                  try {
                    Object.defineProperty(navigator, "clipboard", { value: { writeText: capture }, configurable: true });
                  } catch {}
                  try {
                    if (navigator.clipboard && navigator.clipboard.writeText !== capture) {
                      navigator.clipboard.writeText = capture;
                    }
                  } catch {}
                }""")
                more(live_page, "space-export")
                live_page.get_by_role("menuitem", name="Copy share link").click()
                live_page.wait_for_function("() => !!window.__formaCopiedShareUrl", timeout=4000, polling="raf")
                shared_url = live_page.evaluate("() => window.__formaCopiedShareUrl")
                assert isinstance(shared_url, str) and shared_url.startswith("http") and "#forma=" in shared_url, shared_url
                live_page.evaluate("localStorage.clear()")
                live_page.goto("about:blank")
                live_page.goto(shared_url, wait_until="domcontentloaded")
                live_page.get_by_role("heading", name="Live Gateway Check").wait_for(timeout=8000)
                live_page.wait_for_function("() => window.location.hash === ''", timeout=4000, polling="raf")
                more(live_page, "space-advanced", "space-inspector")
                live_page.wait_for_function(
                    "() => document.querySelector('#forma-inspector')?.getAttribute('data-open') === 'true'",
                    timeout=4000,
                    polling="raf",
                )
                assert "0 errors" in live_page.locator("#forma-inspector").inner_text()
                live_page.get_by_role("button", name="Close inspector").click()

                captured = live_mock_server.captured_requests  # type: ignore[attr-defined]
                assert len(captured) >= 1, "LOT21 live phase: mock gateway received no completion request"
                last_request = captured[-1]
                assert last_request["path"].endswith("/chat/completions"), f"LOT21 live phase: bad upstream path {last_request['path']!r}"
                assert last_request["authorization"] == f"Bearer {LIVE_MOCK_KEY}", (
                    "LOT21 live phase: Rust must forward the server-side key as Bearer"
                )
                assert live_prompt in last_request["body"], "LOT21 live phase: free home text never reached the gateway"
                assert LIVE_MOCK_KEY not in last_request["body"], "LOT21 live phase: server key leaked into the request body"
                live_gateway_ok = True
                live_mock_requests = len(captured)
                live_ctx.close()
            finally:
                live_browser.close()
        result = {
            "ok": len(console_errors) == 0 and len(page_errors) == 0 and len(failed_requests) == 0 and not overflow_wide and not overflow_narrow,
            "git_sha": git_short_sha(),
            "timestamp_utc": utc_now_iso(),
            "rust_engine": health_body,
            "rust_health_ms": health_ms,
            "rust_rss_mb": rust_rss_mb,
            "first_heading_ms": first_heading_ms,
            "prod_first_heading_ms": prod_first_heading_ms,
            "prod_first_heading_samples_ms": prod_first_heading_samples_ms,
            "header_clean_no_telemetry_ok": True,
            "zero_dock_occlusion_ok": True,
            "motion_switch_overlap_px": boundary_px,
            "zero_duplicate_copy_ok": True,
            "chained_state_inherited_ok": True,
            "custom_option_persisted_ok": True,
            "free_prompt_param_parse_ok": True,
            "column_balance_ok": True,
            "no_orphan_metric_tiles_ok": True,
            "second_placeholder_prompt_ok": True,
            "inline_numeric_edit_ok": True,
            "patch_highlight_ok": True,
            "compare_modal_ok": True,
            "compare_delta_text": compare_delta_text,
            "savings_verdict_pill": savings_verdict_pill,
            "decision_lock_persisted_ok": True,
            "openui_snapshot_import_ok": True,
            "single_primary_cta_ok": True,
            "share_link_roundtrip_ok": True,
            "living_generation_blueprint_ok": True,
            "select_control_ok": True,
            "compare_units_and_toast_hidden_ok": True,
            "refine_mode_ok": True,
            "undo_redo_ok": True,
            "decision_note_persisted_ok": True,
            "data_table_and_toggle_ok": True,
            "universal_instant_compare_ok": True,
            "live_connect_modal_ok": True,
            "live_status_endpoint_ok": True,
            "cors_localhost_only_ok": True,
            "live_503_missing_key_ok": True,
            "live_toggle_banner_ok": True,
            "tablist_keyboard_nav_ok": True,
            "slider_reactive_ok": True,
            "slider_recalc_ms": slider_recalc_ms,
            "projection_chart_ok": True,
            "rent_breakeven_before": rent_breakeven_before,
            "rent_breakeven_after": rent_breakeven_after,
            "rent_horizon_switch_ok": True,
            "rent_cash_and_stress_reversible_ok": True,
            "subscription_projection_and_undo_ok": True,
            "inspector_no_overlap_ok": True,
            "inspector_state_synced_ok": True,
            "action_strip_unclipped_ok": True,
            "live_patch_ok": True,
            "chained_screen_ok": True,
            "option_row_click_ok": True,
            "weighted_matrix_ok": True,
            "budget_split_ok": True,
            "timeline_board_ok": True,
            "patch_zero_jump_ok": True,
            "progress_separation_ok": True,
            "monochrome_progress_ok": True,
            "timeline_filter_no_collapse_ok": True,
            "chrome_debloat_ok": True,
            "home_canvas_ok": home_canvas_ok,
            "no_bottom_preset_ribbon_ok": no_bottom_preset_ribbon_ok,
            "topbar_single_pill_ok": topbar_single_pill_ok,
            "decision_note_compact_ok": decision_note_compact_ok,
            "no_double_plus_ok": no_double_plus_ok,
            "zero_subtitles_ok": zero_subtitles_ok,
            "zero_status_dots_ok": zero_status_dots_ok,
            "zero_ai_mode_chrome_ok": zero_ai_mode_chrome_ok,
            "no_double_leader_ok": no_double_leader_ok,
            "modal_opaque_ok": modal_opaque_ok,
            "explicit_live_consent_ok": explicit_live_consent_ok,
            "live_gateway_e2e_ok": live_gateway_ok,
            "live_mock_requests": live_mock_requests,
            "budget_raf_attempts": budget_attempts,
            "matrix_raf_attempts": matrix_attempts,
            "checkbox_toggle_ok": True,
            "inspector_zero_errors_ok": True,
            "toast_above_dock_ok": True,
            "workspace_switch_restore_ok": True,
            "workspace_switch_ms": workspace_switch_ms,
            "reload_persistence_ok": True,
            "dark_mode_bg": dark_bg,
            "no_monospace_kpis_ok": True,
            "dark_monochrome_ok": True,
            "travel_lens_ok": True,
            "hold_to_lens_ok": True,
            "liquid_expand_ok": True,
            "liquid_capsule_v4_ok": True,
            "optical_wave_ok": True,
            "overflow_wide": overflow_wide,
            "overflow_narrow": overflow_narrow,
            "dom_nodes": dom_nodes,
            "budget_raf_ok": True,
            "matrix_raf_ok": True,
            **budget_stats,
            **matrix_stats,
            **bundle_stats,
            "console_errors": console_errors,
            "page_errors": page_errors,
            "failed_requests": failed_requests,
            "screenshots": sorted(p.name for p in ARTIFACTS.glob("*.png")),
        }
        (ARTIFACTS / "report.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        return result
    finally:
        if prod_browser is not None:
            try:
                prod_browser.close()
            except Exception:
                pass
        kill_group(live_preview_proc)
        kill_group(live_rust_proc)
        if live_mock_server is not None:
            live_mock_server.shutdown()
            live_mock_server.server_close()
        kill_group(preview_proc)
        kill_group(rust_proc)
        shutil.rmtree(tmp_profile, ignore_errors=True)


if __name__ == "__main__":
    if "--visual" in sys.argv or os.environ.get("FORMA_VERIFY_VISUAL") == "1":
        from visual_gate.run import main as run_visual_gate

        sys.exit(run_visual_gate())
    report = run_verification()
    print(json.dumps(report, indent=2))
    sys.exit(0 if report["ok"] else 1)
