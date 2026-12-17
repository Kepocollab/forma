#!/usr/bin/env python3
"""Phase 4 QA: Executes all 400 prompts from CAMPAGNE_PROMPTS_SPEC.md + desktop & connector checks."""
from __future__ import annotations

import argparse
import json
import pathlib
import re
from typing import Any

from playwright.sync_api import Page

from qa_common import (
    ALL_TOOL_IDS,
    DEFAULT_QA_FIXTURES,
    DEFAULT_QA_OUT,
    ROOT,
    TOOLS_META,
    VitePreviewServer,
    attach_error_listeners,
    launch_qa_browser,
    manipulate_tool,
    proof_name,
    wait_suspense_ready,
)

SPEC_PATH = ROOT / "docs" / "qa" / "CAMPAGNE_PROMPTS_SPEC.md"


def parse_prompt_spec(spec_path: pathlib.Path) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    for line in spec_path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s.startswith("|"):
            continue
        parts = [p.replace("\\|", "|").strip() for p in re.split(r"(?<!\\)\|", s)[1:-1]]
        if len(parts) != 8 or not re.fullmatch(r"T\d{2}-\d{2}", parts[0]):
            continue
        rows.append(
            {
                "id": parts[0],
                "tool": parts[1],
                "category": parts[2],
                "prompt": parts[3],
                "setup": parts[4],
                "file": parts[5],
                "attendu": parts[6],
                "acceptable": parts[7],
            }
        )
    return rows


def matches_spec_token(token: str, res: dict[str, Any]) -> bool:
    frames = [f["id"] for f in res["frames"]]
    status = res["status"]
    mode = (res.get("qaRoute") or {}).get("mode")
    if token.startswith("tool:"):
        tid = token.split(":", 1)[1]
        return tid in frames
    if token.startswith("patch:"):
        tid = token.split(":", 1)[1]
        return frames.count(tid) == 1 and (mode in ("patch", "create", None))
    if token.startswith("reopen:"):
        tid = token.split(":", 1)[1]
        return tid in frames and (mode in ("reopen", "create", None))
    if token.startswith("multi:"):
        expected = token.split(":", 1)[1].split("+")
        idx = 0
        for fid in frames:
            if idx < len(expected) and fid == expected[idx]:
                idx += 1
        return idx == len(expected)
    if token == "clarify":
        return status == "clarify"
    if token.startswith("plugin:"):
        return status == "plugin"
    if token == "none_safe":
        return res["xss"] == 0 and bool(res["reply"]) and len(res["reply"].splitlines()) <= 1
    return False


def matches_any_expr(expr: str, res: dict[str, Any]) -> bool:
    return any(matches_spec_token(tok.strip(), res) for tok in expr.split("|") if tok.strip())


def submit_prompt(page: Page, prompt: str) -> dict[str, Any]:
    inp = page.locator('[data-testid="qa-prompt-input"]')
    inp.fill(prompt)
    page.locator('[data-testid="qa-prompt-submit"]').click()
    page.wait_for_timeout(120)
    wait_suspense_ready(page)
    return page.evaluate(
        """() => {
          const frames = Array.from(document.querySelectorAll('[data-outil-id]')).map((el) => ({
            id: el.getAttribute('data-outil-id'),
            collapsed: el.getAttribute('data-collapsed'),
          }));
          const status = document.querySelector('[data-outil-status]')?.getAttribute('data-outil-status') || null;
          const reply = (document.querySelector('[data-testid="qa-reply-line"]')?.textContent || '').trim();
          const qa = window.__FORMA_QA__ || null;
          return { frames, status, reply, qaRoute: qa?.lastRoute || null, xss: window.__xss || 0 };
        }"""
    )


def run_desktop_and_connectors(page: Page, base_url: str, tour: str, out_dir: pathlib.Path) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []

    # D01 & D02: Windows Desktop synthetic Forma-QA folder
    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    page.locator('[data-testid="desktop-mode-trigger"]').wait_for(state="visible", timeout=8000)
    page.locator('[data-testid="desktop-mode-trigger"]').click()
    page.wait_for_selector('[data-testid="windows-desktop-stage"][data-phase="ready"]', timeout=10000)
    qa_folder = page.locator('[data-testid="desktop-icon-fs-desk-forma-qa"]')
    d01_icon_ok = qa_folder.count() == 1
    if d01_icon_ok:
        qa_folder.dblclick()
        page.wait_for_timeout(350)
    exp_txt = page.locator(".wd-win").inner_text() if page.locator(".wd-win").count() else ""
    expected_files = ["Courses_Semaine.txt", "Recette_Crepes.md", "Abonnements.csv", "Prets.json"]
    has_all_4 = all(fn in exp_txt for fn in expected_files)
    page.screenshot(path=str(out_dir / proof_name(tour, "P4", "desktop", "D01", "light", 1440)))
    results.append({"id": "D01", "ok": d01_icon_ok and has_all_4, "detail": f"icon={d01_icon_ok}, files4={has_all_4}"})

    # D02: Ask DesktopCompanion to resolve Forma-QA/Courses_Semaine.txt -> opens ShoppingList
    d02_ok = False
    d02_detail = ""
    try:
        close_win = page.locator(".wd-win button[aria-label*='Fermer'], .wd-win button[aria-label*='Close']").first
        if close_win.count() > 0:
            close_win.click()
            page.wait_for_timeout(120)
        page.locator('[data-testid="desktop-companion-orb"]').click()
        chat_box = page.locator('[data-testid="desktop-companion-chat"] textarea')
        chat_box.wait_for(state="visible", timeout=3000)
        chat_box.fill("Liste de courses depuis le fichier Courses_Semaine.txt")
        chat_box.press("Enter")
        page.wait_for_selector('[data-outil-id="courses"]', timeout=8000)
        courses_txt = page.locator('[data-outil-id="courses"]').inner_text()
        d02_ok = any(word in courses_txt for word in ("Pommes", "Lait", "Avocats", "Tomates"))
        d02_detail = f"courses_from_FormaQA={d02_ok}"
        page.screenshot(path=str(out_dir / proof_name(tour, "P4", "desktop", "D02", "light", 1440)))
    except Exception as exc:  # noqa: BLE001
        d02_detail = f"err={exc}"
    results.append({"id": "D02", "ok": d02_ok, "detail": d02_detail})

    # D03..D08: Connectors in QA stage
    page.goto(f"{base_url}/?qa-outils=1&reduced=1&theme=light", wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="qa-prompt-input"]', timeout=8000)
    conn_cases = [
        ("D03", "Regarde mes mails Gmail pour mes factures", "Gmail"),
        ("D04", "Cherche ma liste dans Google Drive", "Google Drive"),
        ("D05", "Vérifie mon Google Calendar pour partir à l'heure", "Google Calendar"),
        ("D06", "Montre mes pull requests GitHub", "GitHub"),
        ("D07", "Vérifie git status du dépôt", "Git"),
    ]
    for cid, prompt, expected_label in conn_cases:
        page.evaluate("() => window.__FORMA_QA__?.reset?.()")
        res = submit_prompt(page, prompt)
        card_txt = page.locator('[data-outil-status="plugin"]').inner_text() if res["status"] == "plugin" else ""
        ok = res["status"] == "plugin" and f"Connecter {expected_label}" in card_txt
        if cid == "D03":
            page.screenshot(path=str(out_dir / proof_name(tour, "P4", "plugin", "D03", "light", 1440)))
        results.append({"id": cid, "ok": ok, "detail": f"status={res['status']}, card={card_txt!r}"})

    # D08: Connect Gmail then re-run
    page.evaluate("() => window.__FORMA_QA__?.reset?.()")
    submit_prompt(page, "Regarde mes mails Gmail pour mes factures")
    btn = page.locator('[data-outil-status="plugin"] button')
    d08_ok = False
    if btn.count() > 0:
        btn.click()
        page.wait_for_timeout(150)
        res_after = submit_prompt(page, "Mes abonnements depuis mes mails Gmail")
        d08_ok = res_after["status"] != "plugin"
    results.append({"id": "D08", "ok": d08_ok, "detail": f"connected_flow_unblocked={d08_ok}"})
    return results


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Phase 4 400-prompt campaign + desktop/connector checks.")
    parser.add_argument("--tour", default="T1", choices=["T1", "T2", "T3"])
    parser.add_argument("--out", default=str(DEFAULT_QA_OUT))
    parser.add_argument("--fixtures", default=str(DEFAULT_QA_FIXTURES))
    args = parser.parse_args()

    out_dir = pathlib.Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    fixtures = pathlib.Path(args.fixtures).resolve()
    rows = parse_prompt_spec(SPEC_PATH)
    if len(rows) != 400:
        raise RuntimeError(f"Expected 400 prompts in {SPEC_PATH}, parsed {len(rows)}")

    per_tool: dict[str, dict[str, Any]] = {
        tid: {"attendu": 0, "acceptable": 0, "rate": 0, "total": 0, "failures": []}
        for tid in ALL_TOOL_IDS
    }
    detailed: list[dict[str, Any]] = []
    captured_tools: set[str] = set()

    with VitePreviewServer() as srv:
        with launch_qa_browser({"width": 1440, "height": 900}, reduced_motion=True) as (_, _, page):
            errs = attach_error_listeners(page)
            page.goto(f"{srv.base_url}/?qa-outils=1&reduced=1&theme=light", wait_until="domcontentloaded")
            page.wait_for_selector('[data-testid="qa-prompt-input"]', timeout=10000)

            for r in rows:
                tid = r["tool"]
                page.evaluate("() => window.__FORMA_QA__?.reset?.()")

                setup = r["setup"]
                if setup.startswith("open:"):
                    open_tid = setup.split(":", 1)[1]
                    submit_prompt(page, TOOLS_META[open_tid]["prompt_fr"])
                elif setup.startswith("close:"):
                    close_tid = setup.split(":", 1)[1]
                    submit_prompt(page, TOOLS_META[close_tid]["prompt_fr"])
                    if page.locator(f'[data-outil-id="{close_tid}"]').count() > 0:
                        manipulate_tool(page, close_tid)
                        close_btn = page.locator(f'[data-outil-id="{close_tid}"] [aria-label^="Fermer"]')
                        if close_btn.count() > 0:
                            close_btn.click()
                            page.wait_for_timeout(80)

                if r["file"] != "-":
                    fpath = fixtures / r["file"]
                    if fpath.is_file():
                        page.locator('input[data-testid="qa-file-input"]').set_input_files(str(fpath))
                        page.wait_for_function("() => window.__FORMA_QA__?.lastFileResult !== null", timeout=8000)

                res = submit_prompt(page, r["prompt"])

                # Real manipulation check on every newly rendered single/multi net/fichier/modif/reopen tool
                manip_ok = True
                if res["frames"] and r["category"] in ("net", "fichier", "modif", "fermer_retracer"):
                    first_id = res["frames"][0]["id"]
                    if first_id in TOOLS_META:
                        mres = manipulate_tool(page, first_id)
                        manip_ok = bool(mres["changed"])

                if res["xss"] != 0 or not manip_ok:
                    verdict = "rate"
                elif matches_any_expr(r["attendu"], res):
                    verdict = "attendu"
                elif matches_any_expr(r["acceptable"], res):
                    verdict = "acceptable"
                else:
                    verdict = "rate"

                per_tool[tid]["total"] += 1
                per_tool[tid][verdict] += 1
                if verdict == "rate":
                    per_tool[tid]["failures"].append(
                        {"id": r["id"], "prompt": r["prompt"], "got_frames": [f["id"] for f in res["frames"]], "status": res["status"], "reply": res["reply"], "manip_ok": manip_ok}
                    )

                if tid not in captured_tools and res["frames"] and r["category"] == "net":
                    captured_tools.add(tid)
                    page.screenshot(path=str(out_dir / proof_name(args.tour, "P4", tid, "net", "light", 1440)))
                elif verdict == "rate" and len(per_tool[tid]["failures"]) <= 2:
                    page.screenshot(path=str(out_dir / proof_name(args.tour, "P4", tid, f"fail-{r['id']}", "light", 1440)))

                detailed.append({"id": r["id"], "tool": tid, "category": r["category"], "verdict": verdict, "manip_ok": manip_ok})

            desktop_checks = run_desktop_and_connectors(page, srv.base_url, args.tour, out_dir)
            runtime_errors = errs

    attendu_total = sum(v["attendu"] for v in per_tool.values())
    acceptable_total = sum(v["acceptable"] for v in per_tool.values())
    rate_total = sum(v["rate"] for v in per_tool.values())
    desktop_ok = all(d["ok"] for d in desktop_checks)

    report = {
        "tour": args.tour,
        "total": len(rows),
        "passed": attendu_total + acceptable_total,
        "attendu_count": attendu_total,
        "acceptable_count": acceptable_total,
        "rate_count": rate_total,
        "desktop_connectors": desktop_checks,
        "desktop_ok": desktop_ok,
        "per_tool": per_tool,
        "runtime_errors": runtime_errors,
        "items": detailed,
    }
    rep_path = out_dir / f"{args.tour}-P4-report.json"
    rep_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(
        json.dumps(
            {
                "report": str(rep_path),
                "total": len(rows),
                "attendu": attendu_total,
                "acceptable": acceptable_total,
                "rate": rate_total,
                "desktop_ok": desktop_ok,
            },
            ensure_ascii=False,
        )
    )
    return 0 if rate_total == 0 and desktop_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
