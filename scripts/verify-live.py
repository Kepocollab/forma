#!/usr/bin/env python3
"""Live end-to-end browser verification & benchmark gate for Forma (Burn The Chat)."""
from __future__ import annotations

import gzip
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
import time
import urllib.error
import urllib.request

from playwright.sync_api import Browser, Page, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
ARTIFACTS = ROOT / ".btc-artifacts" / "verify-live"
def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


RUST_PORT = pick_free_port()
VITE_PORT = pick_free_port()
PREVIEW_PORT = pick_free_port()
CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
RAF_FRAMES = 20
RAF_DROPPED_60HZ_MS = 25.0
RAF_WORK_BUDGET_120HZ_MS = 8.33
PROD_COLD_RUNS = 3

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


def wait_for_workspace_state(workspace_id: str, key: str, value: object, timeout: float = 4.0) -> None:
    """Wait until Rust actually persisted a workspace state field (debounce-safe)."""
    deadline = time.perf_counter() + timeout
    url = f"http://127.0.0.1:{RUST_PORT}/api/workspaces"
    while time.perf_counter() < deadline:
        try:
            payload = fetch_json(url)
        except Exception:
            time.sleep(0.05)
            continue
        for item in payload.get("workspaces", []):
            state = item.get("state") or {}
            if item.get("id") == workspace_id and state.get(key) == value:
                return
        time.sleep(0.05)
    raise AssertionError(f"Rust never persisted {workspace_id}.{key}={value!r}")


def wait_for_workspace_first(workspace_id: str, timeout: float = 4.0) -> None:
    """Reload restores the newest workspace; wait for that POST to land."""
    deadline = time.perf_counter() + timeout
    url = f"http://127.0.0.1:{RUST_PORT}/api/workspaces"
    while time.perf_counter() < deadline:
        try:
            payload = fetch_json(url)
        except Exception:
            time.sleep(0.05)
            continue
        items = payload.get("workspaces", [])
        if items and items[0].get("id") == workspace_id:
            return
        time.sleep(0.05)
    raise AssertionError(f"Rust never made {workspace_id} the newest workspace")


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


def wait_article_text(page: Page, needle: str, timeout: float = 6000.0) -> None:
    page.wait_for_function(
        "(needle) => (document.querySelector('article')?.innerText || '').includes(needle)",
        arg=needle,
        timeout=timeout,
        polling="raf",
    )


def wait_two_raf(page: Page) -> None:
    page.evaluate(TWO_RAF_JS)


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


def percentile_value(values: list[float], percentile: float) -> float:
    ordered = sorted(values)
    rank = (len(ordered) - 1) * (percentile / 100.0)
    lower = int(rank)
    upper = min(lower + 1, len(ordered) - 1)
    weight = rank - lower
    return ordered[lower] * (1.0 - weight) + ordered[upper] * weight


def run_raf_sweep(page: Page, label: str) -> tuple[list[float], list[float], list[str]]:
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
    tmp_profile = tempfile.mkdtemp(prefix=f"btc-bench-{os.getpid()}-", dir="/tmp")
    rust_proc: subprocess.Popen | None = None
    vite_proc: subprocess.Popen | None = None
    preview_proc: subprocess.Popen | None = None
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

        env_vite = os.environ.copy()
        env_vite["NODE_OPTIONS"] = "--max-old-space-size=1024"
        env_vite["FORMA_RUST_URL"] = f"http://127.0.0.1:{RUST_PORT}"
        vite_proc = subprocess.Popen(
            ["npx", "vite", "--host", "127.0.0.1", "--port", str(VITE_PORT), "--strictPort", "--bypass-lock"],
            cwd=str(ROOT),
            env=env_vite,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        wait_http(f"http://127.0.0.1:{VITE_PORT}/", timeout=20.0, proc=vite_proc)

        with sync_playwright() as p:
            context = p.chromium.launch_persistent_context(
                tmp_profile,
                executable_path=CHROME_PATH,
                headless=True,
                viewport={"width": 1440, "height": 900},
                args=["--no-first-run", "--disable-extensions"],
            )
            page = context.pages[0] if context.pages else context.new_page()
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on(
                "requestfailed",
                lambda req: failed_requests.append(f"{req.method} {req.url} ({req.failure})")
                if req.failure != "net::ERR_ABORTED"
                else None,
            )

            t_nav = time.perf_counter()
            page.goto(f"http://127.0.0.1:{VITE_PORT}/", wait_until="domcontentloaded")
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=10000)
            first_heading_ms = round((time.perf_counter() - t_nav) * 1000.0, 1)
            page.get_by_role("button", name="Open allocation breakdown").wait_for(timeout=10000)
            # Final streamed ActionButton proves the whole program committed and
            # is enabled only after streaming ends; no post-stream sleep needed.
            wait_button_enabled(page, "Copy this plan")
            settle_animations(page)

            header_status = page.locator("header [role='status']").inner_text().strip()
            assert "Rust SSE" in header_status, f"Expected Rust SSE status, got: {header_status}"

            # 1. Slider direct manipulation -> live recalculation + SVG ProjectionChart curve update
            before_text = page.locator("article").inner_text()
            assert "$1,248" in before_text, f"Expected initial $1,248 monthly savings in:\n{before_text}"
            chart_slider = page.get_by_role("slider", name="Projected balance vs contributions projection curve")
            chart_slider.wait_for(timeout=6000)
            initial_curve_d = chart_slider.locator("path").last.get_attribute("d") or ""
            assert len(initial_curve_d) > 20, "Expected ProjectionChart SVG curve path"

            slider = page.get_by_label("Savings rate")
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
            page.get_by_role("radio", name="Aggressive").click()
            wait_article_text(page, "8.5% annual yield", timeout=4000)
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

            # Screenshot 1: Light Wide 1440x900 (scroll cleanly to top so hero + chart + grid show)
            page.evaluate("window.scrollTo(0, 0)")
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "01-light-wide-savings.png"), full_page=False)

            # 2. Live mergeStatements in-place patch (updates KPIs + ProjectionChart comparison)
            page.get_by_role("button", name="Stress-test +2% yield").click()
            page.locator("article").get_by_text("Upside vs base", exact=True).wait_for(timeout=6000)
            page.locator("article").get_by_text("Stress-test (8.5% yield) vs 6.5% base", exact=True).wait_for(timeout=6000)
            page.get_by_text("Patched live · 1", exact=True).wait_for(timeout=6000)
            toast_box = page.get_by_test_id("forma-toast").bounding_box()
            assert toast_box and toast_box["y"] > 500, f"Toast should anchor cleanly above dock, got: {toast_box}"

            # 3. Open OpenUI Lang Inspector & verify 0 errors + clean non-overlapping canvas shift
            page.get_by_role("button", name="Open OpenUI Lang inspector").click()
            page.evaluate("window.scrollTo(0, 0)")
            # Wait for the drawer's x to be identical on two consecutive frames.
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
            main_box = page.locator("main").bounding_box()
            inspector_box = page.locator("#forma-inspector").bounding_box()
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

            # 4. Chained @ToAssistant screen (BudgetSplit) + Back navigation
            page.get_by_role("button", name="Open allocation breakdown").click()
            page.get_by_role("heading", name="Allocation Breakdown").wait_for(timeout=8000)
            wait_button_enabled(page, "Copy allocation")
            settle_animations(page)
            wait_article_text(page, "100% allocated", timeout=6000)
            alloc_text = page.locator("article").inner_text()
            assert "100% allocated" in alloc_text, f"BudgetSplit initial status missing:\n{alloc_text}"

            # 4b. BudgetSplit rAF stress: 20 consecutive native-input steps,
            # measured from value set + input dispatch to the next rAF callback.
            budget_frames, budget_work, budget_errors = run_raf_sweep(page, "Stocks")
            assert budget_errors == [], f"BudgetSplit rAF sweep reported JS errors: {budget_errors}"
            assert not console_errors, f"Console errors during BudgetSplit rAF sweep: {console_errors}"
            assert not page_errors, f"Page errors during BudgetSplit rAF sweep: {page_errors}"
            budget_stats = raf_metrics("budget", budget_frames, budget_work)

            stocks_slider = page.get_by_label("Stocks")
            stocks_slider.fill("75")
            stocks_slider.dispatch_event("input")
            stocks_slider.dispatch_event("change")
            wait_article_text(page, "Over by 15%", timeout=4000)
            assert "Over by 15%" in page.locator("article").inner_text(), "BudgetSplit live over-allocation failed"
            page.get_by_role("button", name="Reset split").click()
            wait_article_text(page, "100% allocated", timeout=4000)
            assert "100% allocated" in page.locator("article").inner_text(), "BudgetSplit reset split failed"
            page.evaluate("window.scrollTo(0, 0)")
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "07-light-wide-allocation.png"), full_page=False)
            page.get_by_role("button", name="Savings & Runway Simulator", exact=True).click()
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=8000)
            wait_article_text(page, "$2,080", timeout=6000)

            # 5. Laptop Decision Matrix (WeightedMatrix) + criterion weight slider + dark mode capture
            page.get_by_role("button", name="Decision Laptop").click()
            page.get_by_role("heading", name="Laptop & Gear Decision Matrix").wait_for(timeout=8000)
            # Header + ActionStrip both say "Copy shortlist"; two matches plus an
            # enabled button proves the final action line streamed and settled.
            page.wait_for_function(
                """() => {
                  const buttons = [...document.querySelectorAll('button')]
                    .filter((el) => (el.textContent || '').trim() === 'Copy shortlist');
                  return buttons.length >= 2 && buttons.some((el) => !el.disabled);
                }""",
                timeout=6000,
                polling="raf",
            )
            settle_animations(page)
            wait_article_text(page, "Leader: MacBook Air 14", timeout=6000)
            assert "Leader: MacBook Air 14" in page.locator("article").inner_text(), "Expected initial WeightedMatrix leader"

            # 5b. WeightedMatrix rAF stress on Battery weight (20 frames), then
            # the exact same leader-shift flow as before.
            matrix_frames, matrix_work, matrix_errors = run_raf_sweep(page, "Battery weight")
            assert matrix_errors == [], f"WeightedMatrix rAF sweep reported JS errors: {matrix_errors}"
            assert not console_errors, f"Console errors during WeightedMatrix rAF sweep: {console_errors}"
            assert not page_errors, f"Page errors during WeightedMatrix rAF sweep: {page_errors}"
            matrix_stats = raf_metrics("matrix", matrix_frames, matrix_work)

            bat_w = page.get_by_label("Battery weight")
            bat_w.fill("10")
            bat_w.dispatch_event("input")
            bat_w.dispatch_event("change")
            port_w = page.get_by_label("Portability weight")
            port_w.fill("100")
            port_w.dispatch_event("input")
            port_w.dispatch_event("change")
            wait_article_text(page, "Leader: ThinkPad X1 Carbon", timeout=4000)
            assert "Leader: ThinkPad X1 Carbon" in page.locator("article").inner_text(), "WeightedMatrix dynamic leader shift failed"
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
            page.get_by_role("radio", name="Portability").click()
            wait_article_text(page, "Portability fit score", timeout=4000)
            laptop_text = page.locator("article").inner_text()
            assert "Finalist\nThinkPad X1 Carbon" in laptop_text, f"MatrixCandidate human name failed:\n{laptop_text}"
            assert "Portability fit score" in laptop_text, f"Priority ChoiceBar live update failed:\n{laptop_text}"

            page.get_by_role("button", name="Switch to dark theme").click()
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(15, 16, 18)",
                timeout=4000,
                polling="raf",
            )
            dark_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
            assert dark_bg == "rgb(15, 16, 18)", f"Unexpected dark mode bg: {dark_bg}"
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "03-dark-wide-laptop.png"), full_page=False)

            # 6. Sprint Planner (TimelineBoard) + Phase filter + Checkbox toggle + Narrow 420x844 mobile/split check
            page.get_by_role("button", name="Planning Sprint").click()
            page.get_by_role("heading", name="Weekly Deep-Work Sprint Planner").wait_for(timeout=8000)
            wait_button_enabled(page, "Reset week")
            settle_animations(page)
            wait_article_text(page, "1 / 4 done", timeout=6000)
            assert "1 / 4 done" in page.locator("article").inner_text(), "TimelineBoard initial completion count missing"
            page.get_by_role("radio", name="Wed–Thu").click()
            page.get_by_role("checkbox", name="Block two 90-minute maker mornings").wait_for(
                state="detached", timeout=4000
            )
            assert page.get_by_role("checkbox", name="Block two 90-minute maker mornings").count() == 0, "TimelineBoard phase filter failed"
            page.get_by_role("radio", name="All").click()
            cb = page.get_by_role("checkbox", name="Batch meetings into two afternoons")
            cb.wait_for(state="visible", timeout=4000)
            before_checked = cb.get_attribute("aria-checked")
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
            after_checked = cb.get_attribute("aria-checked")
            assert before_checked != after_checked, f"Checkbox did not toggle ({before_checked} -> {after_checked})"

            overflow_wide = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            page.set_viewport_size({"width": 420, "height": 844})
            page.wait_for_function("() => window.innerWidth === 420", timeout=4000, polling="raf")
            overflow_narrow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            devtools_count = page.locator("[data-openui-devtools-auto-mount]").count()
            assert devtools_count == 0, f"Unexpected auto-mounted OpenUI devtools widget ({devtools_count})"
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "04-dark-narrow-sprint.png"), full_page=False)
            page.evaluate("window.scrollTo(0, 620)")
            page.wait_for_function("() => window.scrollY > 0", timeout=4000, polling="raf")
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "08-dark-narrow-timeline.png"), full_page=False)

            # 7. Living Workspace Switching (0ms $state restore) + Full Browser Reload Persistence from Rust
            page.set_viewport_size({"width": 1440, "height": 900})
            page.get_by_role("button", name="Switch to light theme").click()
            page.wait_for_function(
                "(expected) => getComputedStyle(document.body).backgroundColor === expected",
                arg="rgb(247, 247, 245)",
                timeout=4000,
                polling="raf",
            )
            savings_tab = page.get_by_role("tab", name="Savings & Runway Simulator")
            savings_tab.wait_for(timeout=6000)
            t_switch = time.perf_counter()
            savings_tab.click()
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=6000)
            wait_article_text(page, "$2,080", timeout=6000)
            wait_two_raf(page)
            workspace_switch_ms = round((time.perf_counter() - t_switch) * 1000.0, 1)
            restored_text = page.locator("article").inner_text()
            assert "$2,080" in restored_text, f"WorkspaceBar restore lost $state ($2,080):\n{restored_text}"
            assert "Upside vs base" in restored_text, f"WorkspaceBar restore lost live patch:\n{restored_text}"
            page.get_by_text("Patched live · 1", exact=True).wait_for(timeout=4000)
            # Persistence saves are debounced (220 ms); poll Rust instead of sleeping.
            wait_for_workspace_state("ws-savings", "$rate", 40)
            wait_for_workspace_first("ws-savings")
            page.evaluate("window.scrollTo(0, 0)")
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "05-light-wide-workspaces.png"), full_page=False)

            # Full page reload -> must hydrate exact Savings $state & patch directly from Rust GET /api/workspaces
            page.reload(wait_until="domcontentloaded")
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=8000)
            wait_article_text(page, "$2,080", timeout=8000)
            reloaded_text = page.locator("article").inner_text()
            assert "$2,080" in reloaded_text, f"Full reload lost persisted Rust $state ($2,080):\n{reloaded_text}"
            assert "Upside vs base" in reloaded_text, f"Full reload lost persisted live patch:\n{reloaded_text}"
            page.get_by_text("Patched live · 1", exact=True).wait_for(timeout=4000)

            # 8. WorkspaceBar tablist arrow-key navigation + active-tab guard
            active_tab = page.get_by_role("tab", name="Savings & Runway Simulator")
            active_tab.click()  # Active-tab guard: must keep surface & state intact without error
            assert active_tab.get_attribute("aria-selected") == "true"
            active_tab.focus()
            active_tab.press("ArrowRight")
            page.wait_for_function(
                """(title) => [...document.querySelectorAll('[role="tab"]')]
                  .some((el) => (el.textContent || '').includes(title)
                    && el.getAttribute('aria-selected') === 'true')""",
                arg="Weekly Deep-Work Sprint Planner",
                timeout=4000,
                polling="raf",
            )
            sprint_tab = page.get_by_role("tab", name="Weekly Deep-Work Sprint Planner")
            assert sprint_tab.get_attribute("aria-selected") == "true", "ArrowRight did not move to next workspace tab"
            sprint_tab.press("Home")
            page.wait_for_function(
                """(title) => [...document.querySelectorAll('[role="tab"]')]
                  .some((el) => (el.textContent || '').includes(title)
                    && el.getAttribute('aria-selected') === 'true')""",
                arg="Savings & Runway Simulator",
                timeout=4000,
                polling="raf",
            )
            assert active_tab.get_attribute("aria-selected") == "true", "Home did not return to first workspace tab"

            # 9. 1-click Instant <-> Live toggle + LiveBanner guidance + Switch to Instant
            page.get_by_role("button", name="Live", exact=True).click()
            page.get_by_text("Live mode needs THESYS_API_KEY", exact=False).wait_for(timeout=4000)
            page.evaluate("window.scrollTo(0, 0)")
            settle_animations(page)
            page.screenshot(path=str(ARTIFACTS / "06-light-live-banner.png"), full_page=False)
            page.get_by_role("button", name="Switch to Instant").click()
            page.wait_for_function(
                """() => [...document.querySelectorAll('button')]
                  .some((el) => (el.textContent || '').trim() === 'Instant'
                    && el.getAttribute('aria-pressed') === 'true')""",
                timeout=4000,
                polling="raf",
            )
            assert page.get_by_role("button", name="Instant", exact=True).get_attribute("aria-pressed") == "true"
            # Home just re-persisted Savings as newest; make sure production
            # preview will restore the same surface we benchmark.
            wait_for_workspace_first("ws-savings")

            dom_nodes = page.evaluate("document.querySelectorAll('*').length")
            context.close()

            # 10. Production preview: 3 cold isolated loads prove real split-chunk median speed.
            prod_first_heading_samples_ms: list[float] = []
            bundle_stats = bundle_metrics()
            if (ROOT / "dist" / "assets").is_dir() and int(bundle_stats["bundle_js_chunks"] or 0) > 0:
                preview_proc = subprocess.Popen(
                    ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PREVIEW_PORT), "--strictPort"],
                    cwd=str(ROOT),
                    env=env_vite,
                    start_new_session=True,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                wait_http(f"http://127.0.0.1:{PREVIEW_PORT}/", timeout=10.0, proc=preview_proc)
                prod_browser = p.chromium.launch(
                    executable_path=CHROME_PATH,
                    headless=True,
                    args=["--no-first-run", "--disable-extensions"],
                )
                for _ in range(PROD_COLD_RUNS):
                    prod_ctx = prod_browser.new_context(viewport={"width": 1440, "height": 900})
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
                    prod_page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=10000)
                    prod_first_heading_samples_ms.append(round((time.perf_counter() - t_prod) * 1000.0, 1))
                    prod_ctx.close()
                prod_first_heading_ms = round(percentile_value(prod_first_heading_samples_ms, 50), 1)
                prod_browser.close()
                prod_browser = None
        result = {
            "ok": len(console_errors) == 0 and len(page_errors) == 0 and len(failed_requests) == 0 and not overflow_wide and not overflow_narrow,
            "rust_engine": health_body,
            "rust_health_ms": health_ms,
            "rust_rss_mb": rust_rss_mb,
            "first_heading_ms": first_heading_ms,
            "prod_first_heading_ms": prod_first_heading_ms,
            "prod_first_heading_samples_ms": prod_first_heading_samples_ms,
            "header_status": header_status,
            "live_status_endpoint_ok": True,
            "cors_localhost_only_ok": True,
            "live_503_missing_key_ok": True,
            "live_toggle_banner_ok": True,
            "tablist_keyboard_nav_ok": True,
            "slider_reactive_ok": True,
            "slider_recalc_ms": slider_recalc_ms,
            "projection_chart_ok": True,
            "inspector_no_overlap_ok": True,
            "live_patch_ok": True,
            "chained_screen_ok": True,
            "option_row_click_ok": True,
            "weighted_matrix_ok": True,
            "budget_split_ok": True,
            "timeline_board_ok": True,
            "checkbox_toggle_ok": True,
            "inspector_zero_errors_ok": True,
            "toast_above_dock_ok": True,
            "workspace_switch_restore_ok": True,
            "workspace_switch_ms": workspace_switch_ms,
            "reload_persistence_ok": True,
            "dark_mode_bg": dark_bg,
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
            "screenshots": sorted(str(p.relative_to(ROOT)) for p in ARTIFACTS.glob("*.png")),
        }
        (ARTIFACTS / "report.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        return result
    finally:
        if prod_browser is not None:
            try:
                prod_browser.close()
            except Exception:
                pass
        kill_group(preview_proc)
        kill_group(vite_proc)
        kill_group(rust_proc)
        shutil.rmtree(tmp_profile, ignore_errors=True)


if __name__ == "__main__":
    report = run_verification()
    print(json.dumps(report, indent=2))
    sys.exit(0 if report["ok"] else 1)
