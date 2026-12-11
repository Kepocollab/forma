#!/usr/bin/env python3
"""Live end-to-end browser verification & benchmark gate for Forma (Burn The Chat)."""
from __future__ import annotations

import json
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
ARTIFACTS = ROOT / ".btc-artifacts" / "verify-live"
RUST_PORT = 14319
VITE_PORT = 15178
CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


def wait_http(url: str, timeout: float = 20.0) -> float:
    t0 = time.perf_counter()
    deadline = t0 + timeout
    last_err = None
    while time.perf_counter() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return (time.perf_counter() - t0) * 1000.0
        except Exception as exc:
            last_err = exc
        time.sleep(0.15)
    raise RuntimeError(f"Timeout waiting for {url}: {last_err}")


def read_rss_mb(pid: int) -> float:
    out = subprocess.check_output(["ps", "-o", "rss=", "-p", str(pid)], text=True).strip()
    return round(int(out) / 1024.0, 2) if out else 0.0


def kill_group(proc: subprocess.Popen | None) -> None:
    if proc is None:
        return
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    try:
        proc.wait(timeout=3)
    except Exception:
        pass


def run_verification() -> dict:
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    tmp_profile = tempfile.mkdtemp(prefix=f"btc-bench-{os.getpid()}-", dir="/tmp")
    rust_proc = None
    vite_proc = None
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
        wait_http(f"http://127.0.0.1:{RUST_PORT}/api/health", timeout=10.0)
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
            ["npx", "vite", "--host", "127.0.0.1", "--port", str(VITE_PORT), "--strictPort"],
            cwd=str(ROOT),
            env=env_vite,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        wait_http(f"http://127.0.0.1:{VITE_PORT}/", timeout=20.0)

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
            page.wait_for_timeout(450)

            header_status = page.locator("header [role='status']").inner_text().strip()
            assert "Rust SSE" in header_status, f"Expected Rust SSE status, got: {header_status}"

            # 1. Slider direct manipulation -> 0ms live recalculation + SVG ProjectionChart curve update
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
            page.wait_for_timeout(120)
            slider_recalc_ms = round((time.perf_counter() - t_slide) * 1000.0, 1)
            after_slide_text = page.locator("article").inner_text()
            assert "$2,080" in after_slide_text, f"Slider reactive update failed! Got:\n{after_slide_text}"
            updated_curve_d = chart_slider.locator("path").last.get_attribute("d") or ""
            assert updated_curve_d != initial_curve_d, "ProjectionChart SVG curve did not update on slider change"

            # 1b. ChoiceBar direct manipulation -> 0ms yield & balance recalculation
            page.get_by_role("radio", name="Aggressive").click()
            page.wait_for_timeout(120)
            after_risk_text = page.locator("article").inner_text()
            assert "8.5% annual yield" in after_risk_text, f"ChoiceBar reactive yield failed:\n{after_risk_text}"
            aggressive_curve_d = chart_slider.locator("path").last.get_attribute("d") or ""
            assert aggressive_curve_d != updated_curve_d, "ProjectionChart SVG curve did not update on ChoiceBar change"

            # 1c. Keyboard scrub on ProjectionChart -> inspects earlier point cleanly
            chart_slider.focus()
            chart_slider.press("ArrowLeft")
            chart_slider.press("ArrowLeft")
            page.wait_for_timeout(80)
            scrub_valuetext = chart_slider.get_attribute("aria-valuetext") or ""
            assert "Point " in scrub_valuetext, f"ProjectionChart keyboard scrub failed: {scrub_valuetext}"
            chart_slider.press("Escape")
            page.get_by_role("radio", name="Balanced").click()
            page.wait_for_timeout(100)

            # Screenshot 1: Light Wide 1440x900 (scroll cleanly to top so hero + chart + grid show)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(120)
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
            page.wait_for_timeout(420)
            inspector_text = page.locator("#forma-inspector").inner_text()
            assert "0 errors" in inspector_text, f"Expected 0 errors in inspector:\n{inspector_text}"
            assert "root = Surface" in inspector_text, "Expected real OpenUI Lang in inspector"
            main_box = page.locator("main").bounding_box()
            inspector_box = page.locator("#forma-inspector").bounding_box()
            assert main_box and inspector_box, "Missing main or inspector bounding boxes"
            assert main_box["x"] >= 0 and main_box["x"] + main_box["width"] <= inspector_box["x"] + 1, (
                f"Inspector overlaps <main>: main={main_box}, inspector={inspector_box}"
            )
            page.screenshot(path=str(ARTIFACTS / "02-light-inspector.png"), full_page=False)
            page.get_by_role("button", name="Close inspector").click()
            page.wait_for_timeout(380)

            # 4. Chained @ToAssistant screen (BudgetSplit) + Back navigation
            page.get_by_role("button", name="Open allocation breakdown").click()
            page.get_by_role("heading", name="Allocation Breakdown").wait_for(timeout=8000)
            page.wait_for_timeout(300)
            alloc_text = page.locator("article").inner_text()
            assert "100% allocated" in alloc_text, f"BudgetSplit initial status missing:\n{alloc_text}"
            stocks_slider = page.get_by_label("Stocks")
            stocks_slider.fill("75")
            stocks_slider.dispatch_event("input")
            stocks_slider.dispatch_event("change")
            page.wait_for_timeout(120)
            assert "Over by 15%" in page.locator("article").inner_text(), "BudgetSplit live over-allocation failed"
            page.get_by_role("button", name="Reset split").click()
            page.wait_for_timeout(100)
            assert "100% allocated" in page.locator("article").inner_text(), "BudgetSplit reset split failed"
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(120)
            page.screenshot(path=str(ARTIFACTS / "07-light-wide-allocation.png"), full_page=False)
            page.get_by_role("button", name="Savings & Runway Simulator", exact=True).click()
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=8000)

            # 5. Laptop Decision Matrix (WeightedMatrix) + criterion weight slider + dark mode capture
            page.get_by_role("button", name="Decision Laptop").click()
            page.get_by_role("heading", name="Laptop & Gear Decision Matrix").wait_for(timeout=8000)
            page.wait_for_timeout(450)
            assert "Leader: MacBook Air 14" in page.locator("article").inner_text(), "Expected initial WeightedMatrix leader"
            bat_w = page.get_by_label("Battery weight")
            bat_w.fill("10")
            bat_w.dispatch_event("input")
            bat_w.dispatch_event("change")
            port_w = page.get_by_label("Portability weight")
            port_w.fill("100")
            port_w.dispatch_event("input")
            port_w.dispatch_event("change")
            page.wait_for_timeout(140)
            assert "Leader: ThinkPad X1 Carbon" in page.locator("article").inner_text(), "WeightedMatrix dynamic leader shift failed"
            page.locator("[role='radio']", has_text="ThinkPad X1 Carbon").click()
            page.wait_for_timeout(150)
            page.get_by_role("radio", name="Portability").click()
            page.wait_for_timeout(150)
            laptop_text = page.locator("article").inner_text()
            assert "Finalist\nThinkPad X1 Carbon" in laptop_text, f"MatrixCandidate human name failed:\n{laptop_text}"
            assert "Portability fit score" in laptop_text, f"Priority ChoiceBar live update failed:\n{laptop_text}"

            page.get_by_role("button", name="Switch to dark theme").click()
            page.wait_for_timeout(250)
            dark_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
            assert dark_bg == "rgb(15, 16, 18)", f"Unexpected dark mode bg: {dark_bg}"
            page.screenshot(path=str(ARTIFACTS / "03-dark-wide-laptop.png"), full_page=False)

            # 6. Sprint Planner (TimelineBoard) + Phase filter + Checkbox toggle + Narrow 420x844 mobile/split check
            page.get_by_role("button", name="Planning Sprint").click()
            page.get_by_role("heading", name="Weekly Deep-Work Sprint Planner").wait_for(timeout=8000)
            page.wait_for_timeout(450)
            assert "1 / 4 done" in page.locator("article").inner_text(), "TimelineBoard initial completion count missing"
            page.get_by_role("radio", name="Wed–Thu").click()
            page.wait_for_timeout(120)
            assert page.get_by_role("checkbox", name="Block two 90-minute maker mornings").count() == 0, "TimelineBoard phase filter failed"
            page.get_by_role("radio", name="All").click()
            page.wait_for_timeout(120)
            cb = page.get_by_role("checkbox", name="Batch meetings into two afternoons")
            before_checked = cb.get_attribute("aria-checked")
            cb.click()
            page.wait_for_timeout(120)
            after_checked = cb.get_attribute("aria-checked")
            assert before_checked != after_checked, f"Checkbox did not toggle ({before_checked} -> {after_checked})"

            overflow_wide = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            page.set_viewport_size({"width": 420, "height": 844})
            page.wait_for_timeout(250)
            overflow_narrow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            devtools_count = page.locator("[data-openui-devtools-auto-mount]").count()
            assert devtools_count == 0, f"Unexpected auto-mounted OpenUI devtools widget ({devtools_count})"
            page.screenshot(path=str(ARTIFACTS / "04-dark-narrow-sprint.png"), full_page=False)
            page.evaluate("window.scrollTo(0, 620)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(ARTIFACTS / "08-dark-narrow-timeline.png"), full_page=False)

            # 7. Living Workspace Switching (0ms $state restore) + Full Browser Reload Persistence from Rust
            page.set_viewport_size({"width": 1440, "height": 900})
            page.get_by_role("button", name="Switch to light theme").click()
            page.wait_for_timeout(200)
            savings_tab = page.get_by_role("tab", name="Savings & Runway Simulator")
            savings_tab.wait_for(timeout=6000)
            t_switch = time.perf_counter()
            savings_tab.click()
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=6000)
            page.wait_for_timeout(160)
            workspace_switch_ms = round((time.perf_counter() - t_switch) * 1000.0, 1)
            restored_text = page.locator("article").inner_text()
            assert "$2,080" in restored_text, f"WorkspaceBar restore lost $state ($2,080):\n{restored_text}"
            assert "Upside vs base" in restored_text, f"WorkspaceBar restore lost live patch:\n{restored_text}"
            page.get_by_text("Patched live · 1", exact=True).wait_for(timeout=4000)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(ARTIFACTS / "05-light-wide-workspaces.png"), full_page=False)

            # Full page reload -> must hydrate exact Savings $state & patch directly from Rust GET /api/workspaces
            page.wait_for_timeout(320)
            page.reload(wait_until="domcontentloaded")
            page.get_by_role("heading", name="Savings & Runway Simulator").wait_for(timeout=8000)
            page.wait_for_timeout(260)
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
            page.wait_for_timeout(150)
            sprint_tab = page.get_by_role("tab", name="Weekly Deep-Work Sprint Planner")
            assert sprint_tab.get_attribute("aria-selected") == "true", "ArrowRight did not move to next workspace tab"
            sprint_tab.press("Home")
            page.wait_for_timeout(150)
            assert active_tab.get_attribute("aria-selected") == "true", "Home did not return to first workspace tab"

            # 9. 1-click Instant <-> Live toggle + LiveBanner guidance + Switch to Instant
            page.get_by_role("button", name="Live", exact=True).click()
            page.get_by_text("Live mode needs THESYS_API_KEY", exact=False).wait_for(timeout=4000)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(ARTIFACTS / "06-light-live-banner.png"), full_page=False)
            page.get_by_role("button", name="Switch to Instant").click()
            page.wait_for_timeout(150)
            assert page.get_by_role("button", name="Instant", exact=True).get_attribute("aria-pressed") == "true"

            dom_nodes = page.evaluate("document.querySelectorAll('*').length")
            context.close()

        result = {
            "ok": len(console_errors) == 0 and len(page_errors) == 0 and len(failed_requests) == 0 and not overflow_wide and not overflow_narrow,
            "rust_engine": health_body,
            "rust_health_ms": health_ms,
            "rust_rss_mb": rust_rss_mb,
            "first_heading_ms": first_heading_ms,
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
            "console_errors": console_errors,
            "page_errors": page_errors,
            "failed_requests": failed_requests,
            "screenshots": sorted(str(p.relative_to(ROOT)) for p in ARTIFACTS.glob("*.png")),
        }
        (ARTIFACTS / "report.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        return result
    finally:
        kill_group(vite_proc)
        kill_group(rust_proc)
        shutil.rmtree(tmp_profile, ignore_errors=True)


if __name__ == "__main__":
    report = run_verification()
    print(json.dumps(report, indent=2))
    sys.exit(0 if report["ok"] else 1)
