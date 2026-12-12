#!/usr/bin/env python3
"""Replays the launch-plan scenario through the real UI and captures the 32 reference scenes.

Everything goes through the product: the French prompt in the home field, one natural-language
Refine for the initial statuses, a real pointer drag in the Kanban, keyboard steps on the towers
and the view menu. For each surface width (1024 dark/light, 388 light, 320 dark) it writes
  <out>/scenes/<combo>/<NN-name>.png   the scene alone (input of the brief's comparer.py)
  <out>/full/<combo>/<NN-name>.png     the whole window, to check the integration
  <out>/report.json                    dates, statuses and geometry deltas vs. mesures.json

Usage: python3 scripts/verify-plan-scenes.py --url http://127.0.0.1:5179 --brief <brief folder>
The brief folder (references, mesures.json) stays outside the repository and is only read.
"""
from __future__ import annotations

import argparse
import json
import math
import pathlib
import sys

from playwright.sync_api import Page, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PROMPT = ("Planifie mon lancement à partir du 1er mai 2027. Cadrage 2 jours, prototype 5 jours puis tests 3 jours. "
          "Après le cadrage, prépare aussi un film de 6 jours en parallèle. Lance seulement après les tests et le film.")
STATUS_REFINE = "Le cadrage est terminé, le prototype et le film sont en cours"
COMBOS = [("1024-dark", 1024, "dark", 900), ("1024-light", 1024, "light", 900),
          ("388-light", 388, "light", 844), ("320-dark", 320, "dark", 800)]
PARTS = {"head": ".fp-head", "date": ".fp-date", "switch": ".fp-switch", "scene": ".fp-scene", "node": ".fp-node",
         "tower": ".fp-tower", "cubes": ".fp-cubes", "lane": ".fp-lane", "ticket": ".fp-ticket",
         "bottom": ".fp-bottom", "title": ".fp-title", "duration": ".fp-duration"}
STRICT = {"node", "tower", "lane", "ticket", "scene"}


def wait_idle(page: Page, settle_ms: int = 650) -> None:
    page.wait_for_function("() => !document.querySelector('.fp-pending') && ![...document.querySelectorAll('button')].some(b => b.textContent?.trim() === 'Stop')", timeout=30000)
    page.wait_for_timeout(settle_ms)


def fit_surface(page: Page, target: int, height: int) -> None:
    width = page.viewport_size["width"] if page.viewport_size else 1280
    for _ in range(8):
        actual = page.evaluate("() => document.querySelector('.fp')?.getBoundingClientRect().width ?? 0")
        if abs(actual - target) < 0.01:
            return
        width = int(round(width + (target - actual)))
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(250)
    raise RuntimeError(f"surface width {actual} never reached {target}")


def refine(page: Page, text: str) -> None:
    field = page.locator('input[placeholder^="Refine this screen"]')
    if not field.is_visible():
        page.get_by_role("button", name="Refine").first.click()
    field.fill(text)
    field.press("Enter")
    wait_idle(page)


CURRENT = {"Diagramme": ".fp-graph:not(.fp-time)", "Planning": ".fp-graph.fp-time", "Blocs": ".fp-blocks", "Kanban": ".fp-board"}


def choose_view(page: Page, label: str) -> None:
    if page.locator(CURRENT[label]).count() > 0:
        return
    switch = page.locator(".fp-switch button", has_text=label)
    if switch.count() > 0:
        if switch.first.get_attribute("aria-pressed") != "true":
            switch.first.click()
    else:
        page.locator(".fp-view-trigger").click()
        page.get_by_role("menuitemradio", name=label).click()
    page.wait_for_timeout(900)


def drag_ticket(page: Page, name: str, lane_index: int) -> None:
    ticket = page.locator(".fp-ticket", has_text=name).first.bounding_box()
    lane = page.locator(".fp-lane").nth(lane_index).bounding_box()
    assert ticket and lane
    x0, y0 = ticket["x"] + ticket["width"] / 2, ticket["y"] + ticket["height"] / 2
    x1, y1 = lane["x"] + lane["width"] / 2, lane["y"] + lane["height"] - 24
    page.mouse.move(x0, y0)
    page.mouse.down()
    for step in range(1, 25):
        page.mouse.move(x0 + (x1 - x0) * step / 24, y0 + (y1 - y0) * step / 24)
        page.wait_for_timeout(16)
    page.mouse.up()
    page.wait_for_timeout(700)


def step_tower(page: Page, name: str, delta: int) -> None:
    tower = page.locator(".fp-tower", has_text=name).first
    tower.click()
    for _ in range(abs(delta)):
        tower.press("ArrowUp" if delta > 0 else "ArrowDown")
    page.wait_for_timeout(300)


def facts(page: Page) -> dict:
    return page.evaluate("""() => ({
      date: document.querySelector('.fp-date')?.textContent ?? '',
      delta: document.querySelector('.fp-delta')?.textContent ?? '',
      head: document.querySelector('.fp-head')?.textContent ?? '',
      bottom: document.querySelector('.fp-bottom')?.textContent ?? '',
      scene: [...document.querySelectorAll('.fp-node, .fp-tower, .fp-lane')].map(n => n.getAttribute('aria-label') || n.textContent).join(' | '),
    })""")


def geometry(page: Page, bar: float) -> dict:
    return page.evaluate("""([parts, bar]) => {
      const root = document.querySelector('.fp').getBoundingClientRect();
      const out = {};
      for (const [key, selector] of Object.entries(parts)) {
        const list = [...document.querySelectorAll('.fp ' + selector)].filter(el => el.getClientRects().length > 0);
        if (list.length) out[key] = list.map(el => { const r = el.getBoundingClientRect();
          return [r.x - root.x, r.y - root.y + bar, r.width, r.height].map(v => Math.round(v * 100) / 100); });
      }
      return out;
    }""", [PARTS, bar])


def compare(mine: dict, ref: dict) -> dict:
    rows = {}
    for part, items in ref["parts"].items():
        if part not in mine:
            continue
        deltas = [max(abs(a - b) for a, b in zip(m, r["xywh"])) for m, r in zip(mine[part], items)]
        rows[part] = {"max_px": round(max(deltas), 2) if deltas else None, "count": [len(mine[part]), len(items)],
                      "within_2px": bool(deltas) and max(deltas) <= 2 and len(mine[part]) == len(items)}
    return rows


def capture(page: Page, out: pathlib.Path, combo: str, name: str, mesures: dict, report: dict) -> None:
    page.mouse.move(1, 1)  # rest state: no hover left over a card after the last click
    page.wait_for_timeout(250)
    box = page.locator(".fp-scene").first.bounding_box()
    assert box
    left, top = math.floor(box["x"]), math.floor(box["y"])
    clip = {"x": left, "y": top, "width": math.ceil(box["x"] + box["width"]) - left, "height": math.ceil(box["y"] + box["height"]) - top}
    for folder in ("scenes", "full"):
        (out / folder / combo).mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(out / "scenes" / combo / f"{name}.png"), clip=clip)
    page.screenshot(path=str(out / "full" / combo / f"{name}.png"))
    ref = mesures.get(f"references/{combo}/{name}.png")
    bar = ref["parts"]["bar"][0]["xywh"][3] if ref else 0
    mine = geometry(page, bar)
    report.setdefault(combo, {})[name] = {"facts": facts(page), "clip": clip,
                                          "geometry": compare(mine, ref) if ref else None}


def clear_server_workspaces(page: Page, base: str) -> None:
    """Each combination starts from an empty test store (local mirror is per context already)."""
    response = page.request.get(f"{base}/api/workspaces")
    if response.ok:
        for item in response.json().get("workspaces", []):
            page.request.delete(f"{base}/api/workspaces/{item['id']}")


def run_combo(page: Page, out: pathlib.Path, combo: str, target: int, height: int, mesures: dict, report: dict) -> None:
    page.get_by_role("textbox", name="Ask Forma").fill(PROMPT)
    page.get_by_role("textbox", name="Ask Forma").press("Enter")
    page.wait_for_selector(".fp-node", timeout=30000)
    wait_idle(page)
    fit_surface(page, target, height)
    refine(page, STATUS_REFINE)
    shots = [("01-diagramme", "Diagramme"), ("02-planning", "Planning"), ("03-blocs", "Blocs"), ("04-kanban", "Kanban")]
    for name, view in shots:
        choose_view(page, view)
        capture(page, out, combo, name, mesures, report)
    drag_ticket(page, "Prototype", 2)
    choose_view(page, "Blocs")
    for task, delta in (("Cadrage", 6), ("Prototype", 3), ("Tests", 5), ("Film", -3)):
        step_tower(page, task, delta)
    # Keyboard selection, as a keyboard user would finish: Shift+Tab from Film to Tests, then Enter.
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    for name, view in (("05-blocs-25", "Blocs"), ("06-kanban-25", "Kanban"), ("07-diagramme-25", "Diagramme"), ("08-planning-25", "Planning")):
        choose_view(page, view)
        capture(page, out, combo, name, mesures, report)


def main() -> int:
    cli = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    cli.add_argument("--url", default="http://127.0.0.1:5179")
    cli.add_argument("--brief", type=pathlib.Path, required=True, help="folder holding mesures.json (read only)")
    cli.add_argument("--out", type=pathlib.Path, default=ROOT / ".btc-artifacts" / "plan-scenes")
    cli.add_argument("--only", default="", help="comma-separated combos, e.g. 1024-dark")
    args = cli.parse_args()
    mesures = json.loads((args.brief / "mesures.json").read_text())
    report: dict = {}
    wanted = {item for item in args.only.split(",") if item}
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME_PATH, headless=True, args=["--no-first-run", "--disable-extensions"])
        try:
            for combo, target, theme, height in COMBOS:
                if wanted and combo not in wanted:
                    continue
                context = browser.new_context(viewport={"width": target + 140 if target > 600 else target + 32, "height": height},
                                              device_scale_factor=1, reduced_motion="reduce", locale="fr-FR")
                context.add_init_script(f"localStorage.setItem('forma-theme', '{theme}')")
                page = context.new_page()
                clear_server_workspaces(page, args.url)
                page.goto(args.url)
                try:
                    run_combo(page, args.out, combo, target, height, mesures, report)
                finally:
                    context.close()
        finally:
            browser.close()
    (args.out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps({combo: {name: {"date": row["facts"]["date"], "delta": row["facts"]["delta"],
                                     "geometry": {k: v["max_px"] for k, v in (row["geometry"] or {}).items()}}
                              for name, row in states.items()} for combo, states in report.items()}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
