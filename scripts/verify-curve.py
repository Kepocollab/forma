#!/usr/bin/env python3
"""Continuous curve reading (brief state 10) in the real product.

Imports the brief's control set as a .openui file through Settings, then sweeps the curve
with real pointer moves (fractional CSS coordinates), keyboard (Home, arrows, End, Escape) and a
resize. For every position it checks that the marker centre stays within 1 CSS px of the drawn
path, counts the distinct marker positions between two monthly samples and reads the tooltip.
Writes .btc-artifacts/curve/report.json and screenshots (month 18.0, light and dark).

Usage: python3 scripts/verify-curve.py --url http://127.0.0.1:5179
"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys
import tempfile

from playwright.sync_api import Page, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / ".btc-artifacts" / "curve"
CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
RATE = 0.07 / 12


def series(monthly: float) -> list[int]:
    return [round(monthly * (((1 + RATE) ** month - 1) / RATE)) for month in range(37)]


PROGRAM = "\n".join([
    "root = Surface([head, chart])",
    'head = SurfaceHeader("Freelance vs salary", "36 months")',
    f'chart = ProjectionChart("3-year wealth", {series(3618)}, "36 months", null, {series(2375)}, "$", "Freelance", "Salary")',
])

MEASURE = """(svg) => {
  const marker = svg.querySelector('[data-chart-marker]');
  if (!marker) return null;
  const path = [...svg.querySelectorAll('path')].at(-1);
  const cx = Number(marker.getAttribute('cx')), cy = Number(marker.getAttribute('cy'));
  let lo = 0, hi = path.getTotalLength();
  for (let i = 0; i < 40; i += 1) { const mid = (lo + hi) / 2; if (path.getPointAtLength(mid).x < cx) lo = mid; else hi = mid; }
  const onPath = path.getPointAtLength((lo + hi) / 2);
  const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
  const tip = document.querySelector('[data-chart-readout]');
  return { cx, cy, gapPx: Math.abs(onPath.y - cy) * scale, scale, tip: tip ? tip.textContent : null,
           value: svg.getAttribute('aria-valuetext') };
}"""


def sweep(page: Page, svg_selector: str, x0: float, x1: float, y: float, steps: int) -> list[dict]:
    svg = page.locator(svg_selector)
    rows = []
    for step in range(steps + 1):
        page.mouse.move(x0 + (x1 - x0) * step / steps, y)
        rows.append(svg.evaluate(MEASURE))
    return [row for row in rows if row]


def main() -> int:
    cli = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    cli.add_argument("--url", default="http://127.0.0.1:5179")
    cli.add_argument("--out", type=pathlib.Path, default=OUT)
    args = cli.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    report: dict = {}
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        program = pathlib.Path(tmp) / "suivi-continu.openui"
        program.write_text(PROGRAM)
        browser = p.chromium.launch(executable_path=CHROME_PATH, headless=True, args=["--no-first-run", "--disable-extensions"])
        try:
            for theme in ("dark", "light"):
                context = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
                context.add_init_script(f"localStorage.setItem('forma-theme', '{theme}')")
                page = context.new_page()
                page.route("**/api/live/status", lambda r: r.fulfill(json={"available":False, "statelessProxy":True}))
                page.goto(args.url)
                page.get_by_test_id("show-examples").click()
                # The sample is localized. Verify its role and actual label before using it.
                income = page.get_by_test_id("forma-home-starter-income")
                income.wait_for(state="visible", timeout=6000)
                label = income.inner_text().strip()
                assert label in {"Simulate income", "Simuler mes revenus"}, label
                page.get_by_role("button", name=label, exact=True).click()
                page.wait_for_selector("article", timeout=20000)
                page.wait_for_timeout(1500)
                page.get_by_test_id("space-more").click()
                page.get_by_test_id("space-settings").click()
                with page.expect_file_chooser() as picker:
                    page.get_by_test_id("restore-backup").click()
                picker.value.set_files(str(program))
                selector = "svg[role='slider'][aria-label='3-year wealth projection curve']"
                page.wait_for_selector(selector, timeout=10000)
                page.wait_for_timeout(900)
                box = page.locator(selector).bounding_box()
                assert box
                scale = box["width"] / 600
                left, right = box["x"] + 58 * scale, box["x"] + 588 * scale
                month = (right - left) / 36
                y = box["y"] + box["height"] / 2
                full = sweep(page, selector, left - 6, right + 6, y, 240)
                between = sweep(page, selector, left + 18 * month, left + 19 * month, y, 100)
                back = sweep(page, selector, right, left, y, 120)
                rows = full + between + back
                page.locator(selector).focus()
                page.keyboard.press("Home")
                for _ in range(18):
                    page.keyboard.press("ArrowRight")
                page.wait_for_timeout(200)
                at18 = page.locator(selector).evaluate(MEASURE)
                page.locator("article").first.screenshot(path=str(args.out / f"10-suivi-continu-{theme}.png"))
                page.keyboard.press("End")
                end = page.locator(selector).evaluate(MEASURE)
                page.keyboard.press("Escape")
                page.set_viewport_size({"width": 900, "height": 900})
                page.wait_for_timeout(400)
                box2 = page.locator(selector).bounding_box()
                assert box2
                resized = sweep(page, selector, box2["x"] + 58 * box2["width"] / 600, box2["x"] + 588 * box2["width"] / 600, box2["y"] + box2["height"] / 2, 120)
                page.mouse.move(2, 2)
                page.wait_for_timeout(200)
                after_leave = page.locator("[data-chart-marker]").count()
                report[theme] = {
                    "positions_total": len({round(r["cx"], 4) for r in rows}),
                    "positions_between_month_18_and_19": len({round(r["cx"], 4) for r in between}),
                    "max_marker_gap_px": round(max(r["gapPx"] for r in rows + resized), 4),
                    "max_marker_gap_px_after_resize": round(max(r["gapPx"] for r in resized), 4),
                    "tooltip_month_18": at18["tip"] if at18 else None,
                    "valuetext_month_18": at18["value"] if at18 else None,
                    "valuetext_end": end["value"] if end else None,
                    "marker_after_leave": after_leave,
                }
                context.close()
        finally:
            browser.close()
    (args.out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False, indent=2))
    ok = all(r["positions_between_month_18_and_19"] >= 75 and r["max_marker_gap_px"] <= 1 and r["marker_after_leave"] == 0 for r in report.values())
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
