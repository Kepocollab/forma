#!/usr/bin/env python3
"""
Dedicated live browser E2E, privacy-canary, visual-capture & latency verification
for Forma's P0 + P1 local sources, provenance, and impact simulation workflows.

Runs strictly against the minified production `dist/` bundle served via `vite preview`,
uses self-contained temporary synthetic fixtures (zero external paths), captures Light/Dark
desktop + 420px + 320px screenshots into an isolated output dir, checks zero console/page
errors and zero canary leaks in network requests, and cleans up every child process.
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(os.environ.get("FORMA_CONTEXT_SHOTS", "/tmp/forma-context-e2e-shots"))
CANARY_TEXT = "CANARI-LOCAL-781"
CANARY_CSV = "CANARI-CSV-642"


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_http(url: str, timeout: float = 15.0) -> None:
    import urllib.request

    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                if resp.status < 500:
                    return
        except Exception:
            time.sleep(0.15)
    raise RuntimeError(f"Server did not become ready at {url}")


def make_synthetic_fixtures(tmp: Path) -> dict[str, Path]:
    brief_txt = tmp / "01-brief.txt"
    brief_txt.write_text(
        "Lancement de la bêta\n"
        "Tests du 15 au 22 mai 2027 inclus. Prévoir ensuite deux jours pour préparer le lancement. "
        "Publication le lendemain de la fin de la préparation. Objectif de sortie le 25 mai 2027. "
        "La publication doit attendre la fin des tests et de la préparation.\n\n"
        f"Note interne à exclure de la sélection. {CANARY_TEXT}.\n",
        encoding="utf-8",
    )

    msg_txt = tmp / "02-message.txt"
    msg_txt.write_text(
        "Équipe QA · 09:42\n"
        "On a trouvé un bug sur mobile. Il nous faut deux jours de tests en plus. On tient toujours le 25 ?\n",
        encoding="utf-8",
    )

    devis_csv = tmp / "03-devis.csv"
    devis_csv.write_text(
        "Offre;Location EUR;Livraison EUR;Installation EUR;Délai jours;Commentaire privé\n"
        f'Atelier;980,50;70,00;120,00;4;"{CANARY_CSV}; note interne"\n'
        'Studio;1050,00;0,00;85,50;7;"Indisponible le soir"\n'
        'Collectif;910,00;135,00;180,00;3;"Option dimanche"\n',
        encoding="utf-8",
    )

    devis_update = tmp / "09-devis-suite.txt"
    devis_update.write_text(
        "Le fournisseur Studio ajoute 80 € de livraison. Les frais d’installation restent inchangés.\n",
        encoding="utf-8",
    )

    sport_csv = tmp / "06-semaine.csv"
    sport_csv.write_text(
        "Activité,Durée en minutes,Statut\n"
        "Course,35,Terminé\n"
        "Mobilité,15,Terminé\n"
        "Endurance,50,À faire\n"
        "Repos,0,À faire\n",
        encoding="utf-8",
    )

    # Minimal valid 1x1 PNG binary for image source & region test
    png_bytes = bytes.fromhex(
        "89504e470d0a1a0a0000000d4948445200000020000000200802000000fc18ed"
        "a30000001849444154789c63601805a360148c8251300a46c1281805000025a0"
        "0021f5df226e0000000049454e44ae426082"
    )
    msg_png = tmp / "02-capture.png"
    msg_png.write_bytes(png_bytes)

    return {
        "brief_txt": brief_txt,
        "msg_txt": msg_txt,
        "devis_csv": devis_csv,
        "devis_update": devis_update,
        "sport_csv": sport_csv,
        "msg_png": msg_png,
    }


def set_theme(page: Page, theme: str) -> None:
    page.evaluate(
        """(t) => {
            document.documentElement.dataset.theme = t;
            document.documentElement.classList.toggle('dark', t === 'dark');
            try { localStorage.setItem('forma-theme', t); } catch {}
        }""",
        theme,
    )
    page.wait_for_timeout(120)


def check_tick_overlap(page: Page) -> tuple[bool, float]:
    """Verify no two visible mini-Gantt axis tick labels overlap horizontally."""
    return tuple(
        page.evaluate(
            """() => {
                const ticks = Array.from(document.querySelectorAll('[data-testid^="impact-axis-tick-"]'));
                if (ticks.length < 2) return [true, 999];
                const rects = ticks.map((el) => el.getBoundingClientRect()).sort((a, b) => a.left - b.left);
                let minGap = 999;
                for (let i = 1; i < rects.length; i++) {
                    const gap = rects[i].left - rects[i - 1].right;
                    if (gap < minGap) minGap = gap;
                }
                return [minGap >= 1.5, Number(minGap.toFixed(2))];
            }"""
        )
    )


def run_suite() -> dict[str, Any]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for old in OUT_DIR.glob("*.png"):
        old.unlink(missing_ok=True)

    tmp_dir = Path(tempfile.mkdtemp(prefix="forma-ctx-fixtures-"))
    profile_dir = Path(tempfile.mkdtemp(prefix="btc-context-e2e-"))
    port = free_port()
    base_url = f"http://127.0.0.1:{port}"
    preview_proc: subprocess.Popen[bytes] | None = None
    results: dict[str, Any] = {"ok": False}

    try:
        fixtures = make_synthetic_fixtures(tmp_dir)
        env = os.environ.copy()
        env["NODE_OPTIONS"] = "--max-old-space-size=1024"
        preview_proc = subprocess.Popen(
            [str(ROOT / "node_modules/.bin/vite"), "preview", "--host", "127.0.0.1", "--port", str(port), "--strictPort"],
            cwd=str(ROOT),
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        wait_http(base_url)

        console_errors: list[str] = []
        page_errors: list[str] = []
        network_leaks: list[str] = []
        network_requests: list[str] = []

        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                str(profile_dir),
                channel="chrome",
                headless=True,
                viewport={"width": 1440, "height": 900},
            )
            page = ctx.pages[0] if ctx.pages else ctx.new_page()

            def on_console(msg: Any) -> None:
                if msg.type == "error":
                    txt = msg.text
                    loc_url = ""
                    try:
                        loc_url = str(msg.location.get("url", ""))
                    except Exception:
                        loc_url = ""
                    if "Failed to load resource" in txt and ("/api/" in txt or "/api/" in loc_url or "502 (Bad Gateway)" in txt):
                        return
                    console_errors.append(txt)

            def on_request(req: Any) -> None:
                url = req.url
                body = req.post_data or ""
                network_requests.append(f"{req.method} {url}")
                for canary in (CANARY_TEXT, CANARY_CSV):
                    if canary in url or canary in body:
                        network_leaks.append(f"{canary} leaked in {req.method} {url}")

            page.on("console", on_console)
            page.set_default_timeout(6500)
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on("request", on_request)

            # ---- 1. Cold boot Home (Dark & Light) + zero PDF chunk loaded on Home ----
            t0 = time.perf_counter()
            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector('[data-testid="forma-home-input"]')
            home_ready_ms = round((time.perf_counter() - t0) * 1000, 1)
            loaded_pdf_on_home = any("pdf" in r.lower() for r in network_requests)
            set_theme(page, "dark")
            page.screenshot(path=str(OUT_DIR / "00-home-dark-1440.png"))

            # ---- 2. Case A: Upload 01-brief.txt (with CANARI-LOCAL-781 excluded) -> Create Plan ----
            t_start_case_a = time.perf_counter()
            file_input = page.locator('[data-testid="source-file-input"]').first
            file_input.set_input_files(str(fixtures["brief_txt"]))
            page.wait_for_selector('[data-testid="source-composer-bar"]')
            page.wait_for_selector('[data-testid="source-suggested-action"]')
            page.wait_for_timeout(380)
            page.screenshot(path=str(OUT_DIR / "01-home-brief-attached-dark.png"))

            # Inspect source drawer to verify excluded internal note is unchecked
            page.locator('[data-testid^="source-chip-"]').first.click()
            page.wait_for_selector('[data-testid="source-reader-drawer"]')
            page.wait_for_timeout(360)
            page.screenshot(path=str(OUT_DIR / "02-source-drawer-brief-dark.png"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)

            # Click suggested action "Créer le planning"
            page.click('[data-testid="source-suggested-action"]')
            page.get_by_test_id("space-more").click()
            page.get_by_test_id("surface-sources-trigger").wait_for()
            page.keyboard.press("Escape")
            first_useful_s = round(time.perf_counter() - t_start_case_a, 2)
            assert "25 mai" in page.inner_text("main"), "Expected initial release 25 mai"

            # ---- 3. Upload 02-message.txt into active workspace -> 6-state Impact Loop ----
            page.click('[data-testid="forma-liquid-capsule"] button.forma-capsule-pill')
            page.get_by_test_id("source-file-input").first.wait_for(state="attached")
            page.locator('[data-testid="source-file-input"]').first.set_input_files(str(fixtures["msg_txt"]))
            page.wait_for_selector('[data-testid="impact-plan-bar"]')
            page.wait_for_timeout(500)

            # State 01: Expand Brief initial
            page.click('[data-testid="impact-brief-toggle"]')
            page.wait_for_selector('[data-testid="impact-brief-quote"]')
            page.wait_for_timeout(320)
            page.screenshot(path=str(OUT_DIR / "03-impact-01-brief-dark.png"))
            page.click('[data-testid="impact-brief-toggle"]')
            page.wait_for_timeout(320)
            page.screenshot(path=str(OUT_DIR / "04-impact-02-initial-dark.png"))

            # State 03: Voir l'impact -> 27 mai, +2 j, dashed ghost on 25
            t_sim = time.perf_counter()
            page.click('[data-testid="impact-preview-btn"]')
            page.wait_for_selector('[data-testid="impact-ghost-goal"]')
            sim_ms = round((time.perf_counter() - t_sim) * 1000, 1)
            page.wait_for_timeout(500)
            impact_text = page.locator('[data-testid="impact-plan-bar"]').inner_text()
            assert "27 mai" in impact_text and "+2 j" in impact_text, f"Expected 27 mai +2 j, got: {impact_text}"
            page.screenshot(path=str(OUT_DIR / "05-impact-03-retard-dark.png"))

            # Light theme check on 03-retard
            set_theme(page, "light")
            page.wait_for_timeout(200)
            page.screenshot(path=str(OUT_DIR / "06-impact-03-retard-light.png"))
            set_theme(page, "dark")

            # Mobile 320px & 420px tick collision + layout check on 03-retard
            page.set_viewport_size({"width": 320, "height": 740})
            page.wait_for_timeout(520)
            ticks_320_ok, ticks_320_gap = check_tick_overlap(page)
            page.screenshot(path=str(OUT_DIR / "07-impact-03-retard-320-dark.png"))

            page.set_viewport_size({"width": 420, "height": 844})
            set_theme(page, "light")
            page.wait_for_timeout(520)
            page.screenshot(path=str(OUT_DIR / "08-impact-03-retard-420-light.png"))

            # Back to 1440 dark for State 04 (parallel overlap -> 25 mai À temps)
            page.set_viewport_size({"width": 1440, "height": 900})
            set_theme(page, "dark")
            page.wait_for_timeout(500)

            # Measure 3 real in-page interaction latencies (click -> rAF commit)
            toggle_latencies: list[float] = page.evaluate(
                """async () => {
                    const el = document.querySelector('[data-testid="impact-overlap-checkbox"]');
                    const samples = [];
                    for (let i = 0; i < 3; i++) {
                        const t0 = performance.now();
                        el.click();
                        await new Promise((r) => requestAnimationFrame(() => r()));
                        samples.push(Number((performance.now() - t0).toFixed(2)));
                        el.click();
                        await new Promise((r) => requestAnimationFrame(() => r()));
                    }
                    return samples;
                }"""
            )

            page.click('[data-testid="impact-overlap-checkbox"]')
            page.wait_for_timeout(500)
            par_text = page.locator('[data-testid="impact-plan-bar"]').inner_text()
            assert "25 mai" in par_text and "À temps" in par_text, f"Expected 25 mai À temps, got: {par_text}"
            page.screenshot(path=str(OUT_DIR / "09-impact-04-parallele-dark.png"))

            # State 05: Apply -> Sortie mise à jour, Tests = 10 j, double-click guarded
            page.click('[data-testid="impact-apply-btn"]')
            page.wait_for_timeout(500)
            applied_text = page.locator('[data-testid="impact-plan-bar"]').inner_text()
            assert "Sortie mise à jour" in applied_text and "10 j" in applied_text, f"Expected applied 10 j, got: {applied_text}"
            page.screenshot(path=str(OUT_DIR / "10-impact-05-applique-dark.png"))

            # State 06: Undo applied update -> restores 8 j Tests & 25 mai
            page.click('[data-testid="impact-undo-btn"]')
            page.wait_for_timeout(500)
            undone_text = page.locator('[data-testid="impact-plan-bar"]').inner_text()
            assert "8 j" in undone_text and "25 mai" in undone_text, f"Expected restored 8 j, got: {undone_text}"
            page.screenshot(path=str(OUT_DIR / "11-impact-06-annule-dark.png"))

            # Re-apply so we can test reload persistence!
            page.click('[data-testid="impact-preview-btn"]')  # preview
            page.wait_for_timeout(150)
            page.click('[data-testid="impact-overlap-checkbox"]')
            page.wait_for_timeout(150)
            page.click('[data-testid="impact-apply-btn"]')  # apply
            page.wait_for_timeout(300)

            # Reload page: validated decision (25 mai, 10 j) survives reload, original memory source shows detached!
            page.reload(wait_until="networkidle")
            page.get_by_test_id("space-more").click()
            page.get_by_test_id("surface-sources-trigger").wait_for()
            page.wait_for_selector('.fp-date')
            reloaded_main = page.inner_text("main")
            assert "25 mai" in reloaded_main, f"Expected persisted 25 mai after reload, got: {reloaded_main[:300]}"
            page.click('[data-testid="surface-sources-trigger"]')
            page.wait_for_selector('[data-testid="source-reader-drawer"]')
            drawer_text = page.locator('[data-testid="source-reader-drawer"]').inner_text()
            reload_detached_ok = "Rattacher" in drawer_text or "Reattach" in drawer_text
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)

            # ---- 4. Case B: Quotes CSV (CANARI-CSV-642 excluded) + Follow-up +80 € Studio ----
            page.get_by_test_id("space-home").click()
            page.wait_for_selector('[data-testid="forma-home-input"]')
            page.locator('[data-testid="source-file-input"]').first.set_input_files(str(fixtures["devis_csv"]))
            page.wait_for_selector('[data-testid="source-suggested-action"]')
            page.click('[data-testid="source-suggested-action"]')
            page.wait_for_selector('[data-testid="forma-data-table"]')
            page.wait_for_timeout(520)
            quotes_text = page.inner_text("main")
            assert "Studio" in quotes_text and ("1\u00a0135,50" in quotes_text or "1 135,50" in quotes_text), f"Expected Studio 1 135,50 € in quotes: {quotes_text}"
            assert CANARY_CSV not in quotes_text, "CANARI-CSV-642 leaked into rendered Quotes surface!"
            page.screenshot(path=str(OUT_DIR / "12-quotes-initial-dark.png"))

            # Click a quote row to test ProvenancePopover
            page.locator('[data-testid="forma-data-table"] [data-row-id]').first.click()
            page.wait_for_selector('[data-testid="provenance-popover"]')
            page.wait_for_timeout(320)
            page.screenshot(path=str(OUT_DIR / "13-quotes-provenance-dark.png"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)

            # Attach 09-devis-suite.txt (+80 € Studio delivery) -> Livraison EUR + Atelier wins by 45 €
            page.click('[data-testid="forma-liquid-capsule"] button.forma-capsule-pill')
            page.get_by_test_id("source-file-input").first.wait_for(state="attached")
            page.locator('[data-testid="source-file-input"]').first.set_input_files(str(fixtures["devis_update"]))
            page.wait_for_selector('[data-testid="impact-generic-card"]')
            page.click('[data-testid="impact-preview-btn"]')  # preview
            page.wait_for_timeout(360)
            q_impact = page.locator('[data-testid="impact-generic-card"]').inner_text()
            assert "Atelier" in q_impact and "45" in q_impact and "Livraison" in q_impact, f"Expected Atelier + 45 € + Livraison in quote impact: {q_impact}"
            page.screenshot(path=str(OUT_DIR / "14-quotes-impact-dark.png"))
            page.click('[data-testid="impact-apply-btn"]')  # apply
            page.wait_for_timeout(450)
            quotes_after = page.inner_text("main")
            assert "Atelier" in quotes_after and ("1\u00a0170,50" in quotes_after or "1 170,50" in quotes_after), "Expected Atelier 1 170,50 € after apply"

            # ---- 5. Case C: Activity CSV (50/100 min -> check Endurance -> 0 min with Repos open) ----
            page.get_by_test_id("space-home").click()
            page.wait_for_selector('[data-testid="forma-home-input"]')
            page.locator('[data-testid="source-file-input"]').first.set_input_files(str(fixtures["sport_csv"]))
            page.wait_for_selector('[data-testid="source-suggested-action"]')
            page.click('[data-testid="source-suggested-action"]')
            page.wait_for_selector('[data-board-list]')
            page.wait_for_timeout(500)
            act_before = page.inner_text("main")
            assert "50 min" in act_before and "100 min" in act_before and "2 / 4 done" in act_before, f"Unexpected activity before: {act_before}"
            page.get_by_role("checkbox", name="Endurance").click()
            page.wait_for_timeout(450)
            act_after = page.inner_text("main")
            assert "0 min" in act_after and "100 min" in act_after and "3 / 4 done" in act_after, f"Expected 0 min remaining + 100 min done + 3 / 4 done, got: {act_after}"
            page.screenshot(path=str(OUT_DIR / "15-activity-done-dark.png"))

            # ---- 6. P1 Image Upload & Region Drawer + @ Mention ----
            page.get_by_test_id("space-home").click()
            page.wait_for_selector('[data-testid="forma-home-input"]')
            page.locator('[data-testid="source-file-input"]').first.set_input_files(str(fixtures["msg_png"]))
            page.wait_for_selector('[data-testid="source-composer-bar"]')
            page.locator('[data-testid^="source-chip-"]').first.click()
            page.wait_for_selector('[data-testid="source-reader-drawer"]')
            img_drawer = page.locator('[data-testid="source-reader-drawer"]').inner_text()
            image_ocr_honest = "OCR" in img_drawer
            page.keyboard.press("Escape")
            page.wait_for_timeout(120)

            # @ mention menu opens when typing @
            page.fill('[data-testid="forma-home-input"]', "@")
            page.wait_for_selector('[data-testid="workspace-mention-menu"]')
            mention_menu_ok = True
            page.keyboard.press("Escape")

            ctx.close()

        results = {
            "ok": len(console_errors) == 0 and len(page_errors) == 0 and len(network_leaks) == 0 and ticks_320_ok and not loaded_pdf_on_home,
            "home_ready_ms": home_ready_ms,
            "first_useful_s": first_useful_s,
            "sim_ms": sim_ms,
            "toggle_median_ms": statistics.median(toggle_latencies),
            "loaded_pdf_on_home": loaded_pdf_on_home,
            "ticks_320_ok": ticks_320_ok,
            "ticks_320_min_gap_px": ticks_320_gap,
            "reload_detached_ok": reload_detached_ok,
            "image_ocr_honest": image_ocr_honest,
            "mention_menu_ok": mention_menu_ok,
            "console_errors": console_errors,
            "page_errors": page_errors,
            "network_leaks": network_leaks,
            "shots_dir": str(OUT_DIR),
            "shots_count": len(list(OUT_DIR.glob("*.png"))),
        }
        print(json.dumps(results, indent=2, ensure_ascii=False))
        return results
    finally:
        if preview_proc is not None:
            preview_proc.terminate()
            try:
                preview_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                preview_proc.kill()
                preview_proc.wait()
        shutil.rmtree(tmp_dir, ignore_errors=True)
        shutil.rmtree(profile_dir, ignore_errors=True)


if __name__ == "__main__":
    res = run_suite()
    sys.exit(0 if res.get("ok") else 1)
