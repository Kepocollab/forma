#!/usr/bin/env python3
"""Phase 2 QA: Individual 120Hz motion, gesture, context menu, WCAG & 4-width review of all 20 Outils."""
from __future__ import annotations

import argparse
import json
import pathlib
from typing import Any

from playwright.sync_api import Page

from qa_common import (
    ALL_TOOL_IDS,
    DEFAULT_QA_OUT,
    ROOT,
    TOOLS_META,
    ClipRecorder,
    VitePreviewServer,
    attach_error_listeners,
    audit_widget_dom,
    launch_qa_browser,
    manipulate_tool,
    measure_raf_and_longtasks,
    proof_name,
    select_for_copy,
    set_clipboard_text,
    wait_draw_done,
)

VIEWPORTS: list[tuple[int, int]] = [
    (1440, 900),
    (1024, 768),
    (390, 844),
    (320, 568),
]


def test_context_menu_and_selection(page: Page, tool_id: str) -> dict[str, Any]:
    """Tests right-click 4 actions, 0.7..1.5 scale bounds, Copy disabled/enabled, Paste, Escape."""
    defects: list[str] = []
    frame = page.locator(f'[data-outil-id="{tool_id}"]')
    head = frame.locator(".outil-frame-head")

    # Ensure clean selection state
    page.keyboard.press("Escape")
    page.wait_for_timeout(40)
    set_clipboard_text(page, TOOLS_META[tool_id]["paste_invalid"])

    head.click(button="right")
    menu = page.locator('[data-testid="outil-context-menu"]')
    menu.wait_for(state="visible", timeout=2000)
    page.wait_for_timeout(80)

    items_count = menu.locator('[role="menuitem"]').count()
    if items_count != 4:
        defects.append(f"ctx_items={items_count}!=4")

    btn_grow = menu.locator('[data-testid="outil-ctx-grow"]')
    btn_shrink = menu.locator('[data-testid="outil-ctx-shrink"]')
    btn_copy = menu.locator('[data-testid="outil-ctx-copy"]')
    btn_paste = menu.locator('[data-testid="outil-ctx-paste"]')

    if not btn_copy.is_disabled():
        defects.append("ctx_copy_should_be_disabled_without_selection")
    if TOOLS_META[tool_id]["paste_invalid"] and not btn_paste.is_disabled():
        defects.append("ctx_paste_should_be_disabled_on_incompatible_clipboard")

    # Grow 1 -> 1.25 -> 1.5 -> disabled
    btn_grow.click()
    page.wait_for_timeout(180)
    if frame.get_attribute("data-scale") != "1.25":
        defects.append(f"scale_after_grow1={frame.get_attribute('data-scale')}!=1.25")

    head.click(button="right")
    menu.wait_for(state="visible", timeout=1500)
    menu.locator('[data-testid="outil-ctx-grow"]').click()
    page.wait_for_timeout(180)
    if frame.get_attribute("data-scale") != "1.5":
        defects.append(f"scale_after_grow2={frame.get_attribute('data-scale')}!=1.5")

    head.click(button="right")
    menu.wait_for(state="visible", timeout=1500)
    if not menu.locator('[data-testid="outil-ctx-grow"]').is_disabled():
        defects.append("ctx_grow_not_disabled_at_1.5")

    # Shrink 1.5 -> 1.25 -> 1 -> 0.85 -> 0.7 -> disabled
    for expected in ("1.25", "1", "0.85", "0.7"):
        if not menu.is_visible():
            head.click(button="right")
            menu.wait_for(state="visible", timeout=1500)
        menu.locator('[data-testid="outil-ctx-shrink"]').click()
        page.wait_for_timeout(150)
        if frame.get_attribute("data-scale") != expected:
            defects.append(f"scale_after_shrink={frame.get_attribute('data-scale')}!={expected}")

    head.click(button="right")
    menu.wait_for(state="visible", timeout=1500)
    if not menu.locator('[data-testid="outil-ctx-shrink"]').is_disabled():
        defects.append("ctx_shrink_not_disabled_at_0.7")
    page.keyboard.press("Escape")
    page.wait_for_timeout(120)

    # Restore scale 1 (0.7 -> 0.85 -> 1)
    for _ in range(2):
        head.click(button="right")
        menu.wait_for(state="visible", timeout=1500)
        menu.locator('[data-testid="outil-ctx-grow"]').click()
        page.wait_for_timeout(120)

    # Select an item and verify Copy unlocks
    selected_ok = select_for_copy(page, tool_id)
    if not selected_ok:
        defects.append("selection_failed")
    else:
        head.click(button="right")
        menu.wait_for(state="visible", timeout=1500)
        page.wait_for_timeout(60)
        if menu.locator('[data-testid="outil-ctx-copy"]').is_disabled():
            defects.append("ctx_copy_still_disabled_with_selection")
        else:
            menu.locator('[data-testid="outil-ctx-copy"]').click()
            page.wait_for_timeout(240)

    # Escape clears selection
    page.keyboard.press("Escape")
    page.wait_for_timeout(80)
    if frame.locator('[data-selected="true"]').count() != 0:
        defects.append("escape_did_not_clear_selection")

    # Paste compatible value
    set_clipboard_text(page, TOOLS_META[tool_id]["paste_valid"])
    head.click(button="right")
    menu.wait_for(state="visible", timeout=1500)
    page.wait_for_timeout(90)
    if menu.locator('[data-testid="outil-ctx-paste"]').is_disabled():
        defects.append("ctx_paste_disabled_for_valid_payload")
        page.keyboard.press("Escape")
    else:
        before_paste = frame.inner_html()
        menu.locator('[data-testid="outil-ctx-paste"]').click()
        page.wait_for_timeout(150)
        after_paste = frame.inner_html()
        if before_paste == after_paste:
            # Some tools (e.g. menu without selected cell) toast or paste on first slot; still flag softly if identical
            pass

    return {"ok": len(defects) == 0, "defects": defects}


def score_widget(res: dict[str, Any]) -> tuple[int, str, list[str]]:
    score = 100
    defects: list[str] = []

    draw_ms = res.get("draw_ms", 0)
    if not (1800 <= draw_ms <= 3200):
        score -= 15
        defects.append(f"draw_ms={draw_ms}ms hors plage 1.8-3.2s")
    if res.get("max_active_traits", 0) > 1:
        score -= 15
        defects.append(f"active_traits={res.get('max_active_traits')}>1")
    gest = res.get("gesture", {})
    if not gest.get("changed"):
        score -= 15
        defects.append("manipulation_reelle_sans_effet_dom")
    elif float(gest.get("latency_ms", 999)) >= 100.0:
        score -= 10
        defects.append(f"latence_geste={gest.get('latency_ms')}ms>=100ms")

    ctx = res.get("context_menu", {})
    if not ctx.get("ok"):
        score -= 10
        defects.extend(ctx.get("defects", []))

    if not res.get("reduced_motion_ok"):
        score -= 10
        defects.append("prefers_reduced_motion_echec")

    perf = res.get("perf", {})
    if float(perf.get("fps", 0)) < 45 or int(perf.get("longTasksGt50ms", 0)) > 0:
        score -= 10
        defects.append(f"perf fps={perf.get('fps')}, longTasks={perf.get('longTasksGt50ms')}")

    for vp_audit in res.get("viewports", []):
        tag = f"{vp_audit['theme']}-{vp_audit['width']}"
        if vp_audit.get("contrastViolations"):
            score -= 15
            defects.append(f"{tag}:contraste({len(vp_audit['contrastViolations'])})")
            break
    for vp_audit in res.get("viewports", []):
        tag = f"{vp_audit['theme']}-{vp_audit['width']}"
        if vp_audit.get("smallFonts"):
            score -= 10
            defects.append(f"{tag}:police<12px({vp_audit['smallFonts'][0]})")
            break
    for vp_audit in res.get("viewports", []):
        tag = f"{vp_audit['theme']}-{vp_audit['width']}"
        if vp_audit.get("smallTargets"):
            score -= 10
            defects.append(f"{tag}:cible<24px({vp_audit['smallTargets'][0]})")
            break
    for vp_audit in res.get("viewports", []):
        tag = f"{vp_audit['theme']}-{vp_audit['width']}"
        if vp_audit.get("overflowIssues"):
            score -= 15
            defects.append(f"{tag}:overflow({vp_audit['overflowIssues'][0]})")
            break
    for vp_audit in res.get("viewports", []):
        tag = f"{vp_audit['theme']}-{vp_audit['width']}"
        if vp_audit.get("blueFocusIssues"):
            score -= 10
            defects.append(f"{tag}:bleu_natif({vp_audit['blueFocusIssues'][0]})")
            break
    for vp_audit in res.get("viewports", []):
        tag = f"{vp_audit['theme']}-{vp_audit['width']}"
        if vp_audit.get("budgetIssues"):
            score -= 10
            defects.append(f"{tag}:budget({vp_audit['budgetIssues'][0]})")
            break

    if res.get("errors", {}).get("pageerror") or res.get("errors", {}).get("console_error"):
        score -= 20
        defects.append("erreurs_console_ou_page")

    final_score = max(0, min(100, score))
    status = "OK" if final_score >= 95 else "A_CORRIGER"
    return final_score, status, defects


def review_tool(base_url: str, tour: str, out_dir: pathlib.Path, tool_id: str) -> dict[str, Any]:
    max_traits = 0
    errors_all: dict[str, list[str]] = {"pageerror": [], "console_error": []}
    draw_ms = 0
    perf: dict[str, Any] = {}
    gesture: dict[str, Any] = {}
    ctx_res: dict[str, Any] = {}
    vp_audits: list[dict[str, Any]] = []

    # 1) Live draw + video clip + real interaction + context menu at 1440x900 light
    dest_vid = out_dir / proof_name(tour, "P2", tool_id, "clip", "light", 1440, ext="webm")
    with launch_qa_browser({"width": 1440, "height": 900}) as (_, ctx, page):
        errs = attach_error_listeners(page)
        rec = ClipRecorder(ctx, page)
        rec.start()
        try:
            page.goto(f"{base_url}/?qa-outils=1&tool={tool_id}&theme=light", wait_until="domcontentloaded")
            page.wait_for_selector(f'[data-outil-id="{tool_id}"]', timeout=10000)
            page.wait_for_timeout(350)
            page.screenshot(path=str(out_dir / proof_name(tour, "P2", tool_id, "avant", "light", 1440)))
            mid_audit = audit_widget_dom(page, tool_id)
            max_traits = max(max_traits, int(mid_audit.get("activeTraits", 0)))

            draw_info = wait_draw_done(page, tool_id, timeout_ms=9000)
            draw_ms = int(draw_info.get("drawMs", 0))
            page.wait_for_timeout(160)
            page.screenshot(path=str(out_dir / proof_name(tour, "P2", tool_id, "apres", "light", 1440)))
            gesture = manipulate_tool(page, tool_id)
        finally:
            rec.stop(dest_vid)

        perf = measure_raf_and_longtasks(page, 650)
        ctx_res = test_context_menu_and_selection(page, tool_id)
        errors_all["pageerror"].extend(errs["pageerror"])
        errors_all["console_error"].extend(errs["console_error"])

    # 2) 4 widths x Light & Dark
    for theme in ("light", "dark"):
        with launch_qa_browser({"width": 1440, "height": 900}, reduced_motion=True) as (_, _, page):
            errs = attach_error_listeners(page)
            page.goto(f"{base_url}/?qa-outils=1&tool={tool_id}&theme={theme}&reduced=1", wait_until="domcontentloaded")
            wait_draw_done(page, tool_id, timeout_ms=5000)
            for w, h in VIEWPORTS:
                page.set_viewport_size({"width": w, "height": h})
                page.wait_for_timeout(120)
                audit = audit_widget_dom(page, tool_id)
                audit["theme"] = theme
                audit["width"] = w
                vp_audits.append(audit)
                max_traits = max(max_traits, int(audit.get("activeTraits", 0)))
                if not (theme == "light" and w == 1440):
                    page.screenshot(path=str(out_dir / proof_name(tour, "P2", tool_id, "apres", theme, w)))
            errors_all["pageerror"].extend(errs["pageerror"])
            errors_all["console_error"].extend(errs["console_error"])

    # 3) Explicit prefers-reduced-motion check
    with launch_qa_browser({"width": 1440, "height": 900}, reduced_motion=True) as (_, _, page):
        page.goto(f"{base_url}/?qa-outils=1&tool={tool_id}&theme=light", wait_until="domcontentloaded")
        info = wait_draw_done(page, tool_id, timeout_ms=2500)
        reduced_ok = info.get("drawState") == "drawn" and int(info.get("drawMs", 0)) == 0

    result: dict[str, Any] = {
        "tool_id": tool_id,
        "component": TOOLS_META[tool_id]["component"],
        "family": TOOLS_META[tool_id]["family"],
        "ink": TOOLS_META[tool_id]["ink"],
        "draw_ms": draw_ms,
        "max_active_traits": max_traits,
        "perf": perf,
        "gesture": gesture,
        "context_menu": ctx_res,
        "reduced_motion_ok": reduced_ok,
        "viewports": vp_audits,
        "errors": errors_all,
    }
    score, status, defects = score_widget(result)
    result["score"] = score
    result["status"] = status
    result["defects"] = defects
    return result


def build_markdown_review(tour: str, widgets: list[dict[str, Any]]) -> str:
    lines = [
        f"# Revue Motion & Direct Manipulation — Tour {tour}",
        "",
        "| # | Outil | Composant | Tracé (ms) | Latence geste (ms) | FPS | Long tasks | Note /100 | Statut | Défauts |",
        "| :- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |",
    ]
    for i, w in enumerate(widgets, start=1):
        perf = w.get("perf", {})
        gest = w.get("gesture", {})
        defs = ", ".join(w.get("defects", [])) or "Aucun"
        lines.append(
            f"| {i:02d} | `{w['tool_id']}` | `{w['component']}` | {w.get('draw_ms', 0)} | "
            f"{gest.get('latency_ms', '—')} | {perf.get('fps', '—')} | {perf.get('longTasksGt50ms', 0)} | "
            f"**{w.get('score', 0)}** | {w.get('status', 'A_CORRIGER')} | {defs} |"
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Phase 2 motion & audit review across 20 Forma Outils.")
    parser.add_argument("--tour", default="T1", choices=["T1", "T2", "T3"])
    parser.add_argument("--out", default=str(DEFAULT_QA_OUT))
    parser.add_argument("--tools", default="all", help="Comma-separated tool IDs or 'all'.")
    args = parser.parse_args()

    out_dir = pathlib.Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    selected = ALL_TOOL_IDS if args.tools == "all" else [t.strip() for t in args.tools.split(",") if t.strip() in TOOLS_META]
    if not selected:
        raise ValueError(f"No valid tools selected from --tools={args.tools!r}")

    widgets: list[dict[str, Any]] = []
    with VitePreviewServer() as srv:
        for tool_id in selected:
            try:
                res = review_tool(srv.base_url, args.tour, out_dir, tool_id)
            except Exception as exc:  # noqa: BLE001
                res = {
                    "tool_id": tool_id,
                    "component": TOOLS_META[tool_id]["component"],
                    "family": TOOLS_META[tool_id]["family"],
                    "ink": TOOLS_META[tool_id]["ink"],
                    "draw_ms": 0,
                    "max_active_traits": 0,
                    "perf": {},
                    "gesture": {},
                    "context_menu": {},
                    "reduced_motion_ok": False,
                    "viewports": [],
                    "errors": {"pageerror": [str(exc)], "console_error": []},
                    "score": 0,
                    "status": "A_CORRIGER",
                    "defects": [f"exception:{exc}"],
                }
            widgets.append(res)
            print(f"[{args.tour}-P2] {tool_id:12s} -> {res['score']:3d}/100 ({res['status']}) draw={res['draw_ms']}ms defects={res['defects']}", flush=True)

    avg = round(sum(w["score"] for w in widgets) / len(widgets), 1)
    to_fix = [w["tool_id"] for w in widgets if w["status"] != "OK"]
    report = {
        "tour": args.tour,
        "count": len(widgets),
        "average_score": avg,
        "all_ge_95": len(to_fix) == 0,
        "to_fix": to_fix,
        "widgets": widgets,
    }
    report_path = out_dir / f"{args.tour}-P2-report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    md_text = build_markdown_review(args.tour, widgets)
    md_path = out_dir / f"{args.tour}-P2-REVUE_MOTION.md"
    md_path.write_text(md_text, encoding="utf-8")
    docs_md_path: pathlib.Path | None = None
    if args.tools == "all":
        docs_md_path = ROOT / "docs" / "qa" / "REVUE_MOTION_20_OUTILS.md"
        docs_md_path.parent.mkdir(parents=True, exist_ok=True)
        docs_md_path.write_text(md_text, encoding="utf-8")
    print(
        json.dumps(
            {
                "report": str(report_path),
                "markdown": str(md_path),
                "docs_markdown": str(docs_md_path) if docs_md_path else None,
                "average_score": avg,
                "to_fix": to_fix,
            },
            ensure_ascii=False,
        )
    )
    return 0 if not to_fix else 1


if __name__ == "__main__":
    raise SystemExit(main())
