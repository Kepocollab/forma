#!/usr/bin/env python3
"""Private synthetic browser journeys through real local source, projection and return controls."""
from __future__ import annotations

import json
import os
import re
import runpy
import statistics
import struct
import sys
import tempfile
import time
import traceback
import zlib
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PROOF = Path("/tmp/forma-persistent.MVkYxv").resolve()
OUT_DIR = Path(os.environ.get("FORMA_CONTEXT_SHOTS", PROOF / f"context-{time.time_ns()}")).resolve()
if PROOF not in OUT_DIR.parents:
    raise ValueError("Use a new private output folder inside the temporary Forma proof directory.")
VERIFY = runpy.run_path(str(ROOT / "scripts/verify-utility.py"))
CANARY_TEXT = "CANARI-LOCAL-781"
CANARY_CSV = "CANARI-CSV-642"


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

    sport_update = tmp / "06-semaine-v2.csv"
    sport_update.write_text(
        "Activité,Durée en minutes,Statut\n"
        "Endurance,50,À faire\n"
        "Course,35,Terminé\n"
        "Respiration,5,À faire\n"
        "Mobilité,15,Terminé\n"
        "Repos,0,À faire\n",
        encoding="utf-8",
    )

    # Real 32×32 data-only image, no OCR text or external dependency.
    def chunk(name, data):
        return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))
    rows = b"".join(b"\x00" + (b"\xDA\xD1\xC1" if row < 16 else b"\x74\x89\x8C") * 32 for row in range(32))
    msg_png = tmp / "02-capture.png"
    msg_png.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 32, 32, 8, 2, 0, 0, 0))
                        + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))

    return {
        "brief_txt": brief_txt,
        "msg_txt": msg_txt,
        "devis_csv": devis_csv,
        "devis_update": devis_update,
        "sport_csv": sport_csv,
        "sport_update": sport_update,
        "msg_png": msg_png,
    }



def stem(value: str) -> re.Pattern:
    return re.compile(re.escape(value), re.I)


def shot(p, filename):
    p.screenshot(path=str(OUT_DIR / f"{filename}.png"))


def close(p, locator):
    p.keyboard.press("Escape")
    expect(locator).to_have_count(0)


def set_theme(p, theme):
    root = p.locator("html")
    if root.get_attribute("data-theme") != theme:
        t = p.get_by_test_id
        t("space-more").click()
        t("space-settings").click()
        t("toggle-theme").click()
    expect(root).to_have_attribute("data-theme", theme)


def chooser(p, button, file):
    with p.expect_file_chooser() as event:
        button.click()
    event.value.set_files(str(file))


def add_file(p, file, *, home):
    t = p.get_by_test_id
    if not home:
        dock = t("forma-liquid-capsule")
        if dock.get_attribute("data-phase") != "expanded":
            dock.locator("button.forma-capsule-pill").click()
        expect(dock).to_have_attribute("data-phase", "expanded")
    t("source-attach-btn").click()
    chooser(p, t("source-attach-file"), file)
    if home:
        expect(t("source-composer-bar").locator('div[data-availability="ready"]').get_by_role("button",
            name=stem(file.name)).first).to_be_visible()
        expect(t("source-suggested-action")).to_have_count(0)


def inspect_chip(p, filename):
    p.get_by_test_id("source-composer-bar").locator("button.fc-source-chip-main", has_text=filename).click()
    drawer = p.get_by_test_id("source-reader-drawer")
    expect(drawer).to_be_visible()
    return drawer


def open_local(p, prompt):
    p.get_by_test_id("forma-home-input").fill(prompt)
    p.get_by_test_id("forma-home-send-orb").click()
    return p.get_by_test_id("space-title")


def workspace_snapshot(p):
    # Preview must not rewrite the saved program or data. Local source metadata is separate.
    expect(p.get_by_test_id("space-save-status")).to_have_attribute("data-status", "saved")
    raw = p.evaluate("localStorage.getItem('forma-workspaces-v1')")
    for canary in (CANARY_TEXT, CANARY_CSV):
        assert canary not in (raw or ""), "Excluded private content was written into a workspace program"
    return raw


def tick_spacing(p):
    gaps = p.get_by_test_id("impact-plan-timeline").locator('[data-testid^="impact-axis-tick-"]').evaluate_all(
        """nodes => {
            const boxes = nodes.map(el => el.getBoundingClientRect()).filter(r => r.width && r.height)
                .sort((a, b) => a.left - b.left);
            return boxes.slice(1).map((r, i) => +(r.left - boxes[i].right).toFixed(2));
        }"""
    )
    assert gaps, "No real ticks were measured"
    assert min(gaps) >= 1.5, f"Date labels collide: {gaps}"
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Page overflows horizontally"
    return min(gaps)


def timeline(p, bar, day, days):
    expect(bar.get_by_test_id("impact-hero-date")).to_have_text(f"{day} mai")
    expect(bar.get_by_test_id("impact-bar-tests")).to_have_text(f"{days} j")


def plan_flow(p, fixtures):
    t, outcome = p.get_by_test_id, {}
    t0 = time.perf_counter()
    add_file(p, fixtures["brief_txt"], home=True)
    shot(p, "01-brief-joint")
    drawer = inspect_chip(p, "01-brief.txt")
    private = drawer.locator('[data-testid^="reader-excerpt-"]', has_text=CANARY_TEXT)
    expect(private.get_by_role("checkbox")).not_to_be_checked()
    selected = drawer.locator('[data-testid^="reader-excerpt-"]', has_text="Tests du 15 au 22 mai")
    expect(selected.get_by_role("checkbox")).to_be_checked()
    expect(t("reader-retention-toggle")).not_to_be_checked()
    shot(p, "02-extrait-exclu")
    close(p, drawer)
    open_local(p, "Fais le planning du brief joint et montre la date de sortie.").wait_for()
    current_date = p.locator(".fp-date:visible")
    expect(current_date).to_have_text("25 mai")
    outcome["first_useful_ms"] = round((time.perf_counter() - t0) * 1000)
    baseline = workspace_snapshot(p)

    message = fixtures["msg_txt"]
    add_file(p, message, home=False)
    bar = t("impact-plan-bar")
    expect(bar).to_have_attribute("data-status", "ready")
    timeline(p, bar, 25, 8)
    t("impact-brief-toggle").click()
    brief = t("impact-brief-quote")
    expect(brief).to_contain_text("Tests du 15 au 22 mai")
    expect(brief).not_to_contain_text(CANARY_TEXT)
    shot(p, "03-brief-et-message")
    t("impact-brief-toggle").click()
    shot(p, "04-avant")
    t0 = time.perf_counter()
    t("impact-preview-btn").click()
    expect(bar).to_have_attribute("data-status", "preview")
    timeline(p, bar, 27, 10)
    expect(t("impact-hero-delta")).to_contain_text("+2 j")
    expect(t("impact-ghost-goal")).to_be_visible()
    outcome["preview_ms"] = round((time.perf_counter() - t0) * 1000)
    assert workspace_snapshot(p) == baseline, "A preview committed before approval"
    shot(p, "05-retard-dark")
    set_theme(p, "light")
    shot(p, "06-retard-light")
    set_theme(p, "dark")
    p.set_viewport_size({"width": 320, "height": 740})
    bar.scroll_into_view_if_needed()
    outcome["ticks_320_gap"] = tick_spacing(p)
    shot(p, "07-retard-320")
    p.set_viewport_size({"width": 420, "height": 844})
    set_theme(p, "light")
    outcome["ticks_420_gap"] = tick_spacing(p)
    shot(p, "08-retard-420")
    p.set_viewport_size({"width": 1440, "height": 900})
    set_theme(p, "dark")

    overlap = t("impact-overlap-checkbox")
    timings = []
    for _ in range(3):
        t0 = time.perf_counter()
        overlap.check()
        timeline(p, bar, 25, 10)
        expect(t("impact-hero-delta")).to_have_text("À temps")
        timings.append(round((time.perf_counter() - t0) * 1000, 2))
        overlap.uncheck()
        timeline(p, bar, 27, 10)
    outcome["toggle_median_ms"] = statistics.median(timings)
    overlap.check()
    timeline(p, bar, 25, 10)
    flag = t("impact-release-flag")
    flag.press("ArrowLeft")
    expect(t("impact-hero-date")).to_have_text("24 mai")
    expect(t("impact-hero-delta")).to_have_text("Impossible")
    expect(t("impact-apply-btn")).to_be_disabled()
    flag.press("ArrowRight")
    timeline(p, bar, 25, 10)
    assert workspace_snapshot(p) == baseline, "Moving the flag wrote the plan"
    shot(p, "09-chevauchement")
    t("impact-apply-btn").click()
    expect(t("impact-apply-btn")).to_have_count(0)
    timeline(p, bar, 25, 10)
    expect(bar).to_have_attribute("data-status", "applied")
    expect(bar).to_contain_text("Sortie mise à jour")
    saved = workspace_snapshot(p)
    assert json.loads(saved)[0]["state"]["$dTests"] == 10, "The applied duration was not saved exactly once"
    shot(p, "10-applique")

    t("impact-undo-btn").click()
    p.wait_for_function("""() => JSON.parse(localStorage.getItem("forma-workspaces-v1") ?? "[]")[0]?.state?.$dTests === 8""")
    expect(bar).to_have_attribute("data-status", "ready")
    timeline(p, bar, 25, 8)
    shot(p, "11-annule")
    # The in-tab undo restores the original proposal, now ready for an explicit rerun.
    t("impact-preview-btn").click()
    overlap.check()
    t("impact-apply-btn").click()
    expect(bar).to_have_attribute("data-status", "applied")
    expect(bar.get_by_test_id("impact-bar-tests")).to_have_text("10 j")
    workspace_snapshot(p)

    p.reload()
    expect(p.locator(".fp-date:visible")).to_have_text("25 mai")
    assert json.loads(workspace_snapshot(p))[0]["state"]["$dTests"] == 10
    t("space-more").click()
    t("surface-sources-trigger").click()
    drawer = t("source-reader-drawer")
    expect(drawer.get_by_test_id("reader-detached-state")).to_be_visible()
    chooser(p, drawer.get_by_test_id("reader-reattach-btn"), message)
    expect(p.get_by_text("Ce n’est pas la source d’origine.", exact=False)).to_be_visible()
    expect(drawer.get_by_test_id("reader-detached-state")).to_be_visible()
    chooser(p, drawer.get_by_test_id("reader-reattach-btn"), fixtures["brief_txt"])
    expect(drawer.get_by_test_id("reader-detached-state")).to_have_count(0)
    # Returning restored the source file, not permission to reuse any passage.
    expect(drawer.locator('[data-testid^="reader-excerpt-"]', has_text=CANARY_TEXT).get_by_role("checkbox")).not_to_be_checked()
    shot(p, "12-source-rattachee")
    close(p, drawer)
    assert json.loads(workspace_snapshot(p))[0]["state"]["$dTests"] == 10
    return outcome


def quote_flow(p, fixtures):
    t = p.get_by_test_id
    add_file(p, fixtures["devis_csv"], home=True)
    drawer = inspect_chip(p, "03-devis.csv")
    expect(drawer.get_by_test_id("reader-csv-col-5").get_by_role("checkbox")).not_to_be_checked()
    expect(drawer.get_by_test_id("reader-csv-col-2").get_by_role("checkbox")).to_be_checked()
    close(p, drawer)
    open_local(p, "Compare les devis joints sur le coût total, livraison et installation comprises.").wait_for()
    table = t("forma-data-table")
    verdict = p.locator(".fq-verdict")
    expect(verdict).to_contain_text("Studio")
    expect(verdict).to_contain_text(re.compile(r"1\s*135,50"))
    expect(table).not_to_contain_text(CANARY_CSV)
    before = workspace_snapshot(p)
    shot(p, "13-devis-avant")

    table.get_by_role("button", name="Studio · Total", exact=True).click()
    popover = t("provenance-popover")
    expect(popover).to_be_visible()
    expect(popover).not_to_contain_text(CANARY_CSV)
    shot(p, "14-provenance-devis")
    close(p, popover)

    add_file(p, fixtures["devis_update"], home=False)
    proposal = t("impact-generic-card")
    expect(proposal).to_have_attribute("data-status", "ready")
    t("impact-preview-btn").click()
    expect(t("impact-quote-winner")).to_contain_text("Atelier")
    expect(t("impact-quote-gap")).to_contain_text("45")
    expect(proposal).to_contain_text("Livraison")
    expect(verdict).to_contain_text("Atelier")
    assert workspace_snapshot(p) == before, "An offer was changed before approval"
    shot(p, "15-comparer-avant-dappliquer")
    # Deliver a second visit before explicitly applying the locally persisted quote proposal.
    p.reload()
    expect(verdict).to_contain_text("Studio")
    expect(proposal).to_have_attribute("data-status", "ready")
    t("impact-preview-btn").click()
    expect(t("impact-quote-gap")).to_contain_text("45")
    t("impact-apply-btn").click()
    expect(proposal).to_have_attribute("data-status", "applied")
    expect(verdict).to_contain_text("Atelier")
    expect(verdict).to_contain_text(re.compile(r"1\s*170,50"))
    workspace_snapshot(p)
    p.reload()
    expect(verdict).to_contain_text("Atelier")
    expect(verdict).to_contain_text(re.compile(r"1\s*170,50"))
    expect(t("impact-apply-btn")).to_have_count(0)
    expect(p.locator("main")).not_to_contain_text(CANARY_CSV)
    shot(p, "16-devis-retour")
    return {"waited_before_apply": True}


def activity_flow(p, fixtures):
    t = p.get_by_test_id
    add_file(p, fixtures["sport_csv"], home=True)
    title = open_local(p, "Suis les séances du fichier joint, le temps fait et le temps restant.")
    expect(title).to_be_visible()
    name = title.locator("span").inner_text()
    main = p.locator("main")
    expect(main).to_contain_text(re.compile(r"50\s*/\s*100\s*min"))
    expect(main).to_contain_text(re.compile(r"2\s*/\s*4"))
    expect(main.get_by_role("status").filter(has_text="2 sur 4 terminés")).to_be_visible()
    activity = p.get_by_role("checkbox", name="Endurance", exact=True)
    rest = p.get_by_role("checkbox", name="Repos", exact=True)
    expect(activity).not_to_be_checked()
    activity.press("Space")
    expect(activity).to_be_checked()
    expect(rest).not_to_be_checked()
    expect(main).to_contain_text(re.compile(r"100\s*/\s*100\s*min"))
    expect(main).to_contain_text(re.compile(r"3\s*/\s*4"))
    expect(main.get_by_role("status").filter(has_text="3 sur 4 terminés")).to_be_visible()
    expect(main).to_contain_text("0 min")
    workspace_snapshot(p)
    t("space-home").click()
    card = p.locator(".fs-card", has_text=name)
    card.click()
    expect(activity).to_be_checked()
    expect(rest).not_to_be_checked()
    p.reload()
    expect(activity).to_be_checked()
    expect(rest).not_to_be_checked()
    shot(p, "17-seances-reouvertes")
    # Change the real goal and add a personal entry before receiving the next file.
    goal = p.get_by_role("slider", name="Objectif", exact=True)
    for _ in range(4):
        goal.press("ArrowRight")
    expect(goal).to_have_attribute("aria-valuetext", "120 min")
    p.get_by_role("button", name="Renommer Endurance", exact=True).click()
    renamed = p.get_by_role("textbox", name="Renommer Endurance", exact=True)
    renamed.fill("Endurance maison")
    renamed.press("Enter")
    personal = p.get_by_role("checkbox", name="Endurance maison", exact=True)
    expect(personal).to_be_checked()
    p.get_by_role("button", name="+ Ajouter", exact=True).click()
    custom = p.get_by_role("textbox", name="Nom de la nouvelle tâche", exact=True)
    custom.fill("Mon ajout personnel")
    custom.press("Enter")
    own_added = p.get_by_role("checkbox", name="Mon ajout personnel", exact=True)
    expect(own_added).not_to_be_checked()
    own_added.press("Space")
    expect(own_added).to_be_checked()
    workspace_snapshot(p)
    p.reload()
    expect(own_added).to_be_checked()
    expect(personal).to_be_checked()
    expect(goal).to_have_attribute("aria-valuetext", "120 min")

    add_file(p, fixtures["sport_update"], home=False)
    prop = t("impact-generic-card")
    expect(prop).to_have_attribute("data-kind", "activity")
    expect(prop).to_have_attribute("data-status", "ready")
    expect(prop).to_contain_text("+1 ajouté")
    before = workspace_snapshot(p)
    t("impact-preview-btn").click()
    expect(prop).to_have_attribute("data-status", "preview")
    expect(p.get_by_role("checkbox", name="Respiration", exact=True)).not_to_be_checked()
    expect(personal).to_be_checked()
    expect(own_added).to_be_checked()
    expect(goal).to_have_attribute("aria-valuetext", "120 min")
    assert workspace_snapshot(p) == before, "Import preview erased personal activity progress"
    shot(p, "17b-actualisation-avant-validation")
    t("impact-apply-btn").click()
    expect(prop).to_have_attribute("data-status", "applied")
    workspace_snapshot(p)
    p.reload()
    expect(goal).to_have_attribute("aria-valuetext", "120 min")
    expect(personal).to_be_checked()
    expect(own_added).to_be_checked()
    expect(p.get_by_role("checkbox", name="Respiration", exact=True)).not_to_be_checked()
    shot(p, "17c-actualisation-conservee")
    t("space-home").click()

    add_file(p, fixtures["msg_png"], home=True)
    drawer = inspect_chip(p, "02-capture.png")
    expect(drawer.get_by_text(re.compile("OCR.*indisponible"))).to_be_visible()
    text = drawer.get_by_test_id("reader-image-text")
    expect(text).to_have_value("")
    canvas = drawer.get_by_test_id("reader-image-canvas").locator("img")
    expect(canvas).to_be_visible()
    drawer.get_by_role("button", name="Haut", exact=True).click()
    expect(drawer.get_by_test_id("reader-image-region")).to_have_attribute("style", re.compile(r"top:\s*5%"))
    text.fill("Troisième séance confirmée à la main")
    drawer.get_by_test_id("reader-image-confirm").click()
    close(p, drawer)
    drawer = inspect_chip(p, "02-capture.png")
    expect(drawer.get_by_test_id("reader-image-text")).to_have_value("Troisième séance confirmée à la main")
    shot(p, "18-region-et-confirmation")
    close(p, drawer)

    t("forma-home-input").fill("@")
    mention = t("workspace-mention-menu")
    option = mention.get_by_role("option", name=stem(name))
    expect(option).to_be_visible()
    chips = t("source-composer-bar").locator(".fc-workspace-fact-chip .fc-source-chip-main")
    expect(chips).to_have_count(0)
    option.click()
    expect(t("workspace-facts-join")).to_be_disabled()
    expect(t("workspace-facts").locator("input:checked")).to_have_count(0)
    expect(chips).to_have_count(0)
    p.keyboard.press("Escape")
    expect(mention).to_have_count(0)
    expect(chips).to_have_count(0)
    t("forma-home-input").fill("")
    t("forma-home-input").fill("@")
    option.click()
    t("workspace-fact").filter(has_text=stem(name)).first.locator("input").check()
    t("workspace-facts-join").click()
    expect(mention).to_have_count(0)
    expect(chips).to_have_count(1)
    expect(chips.first).to_contain_text(name)
    expect(t("forma-home-input")).to_have_value("")
    and_own_image = t("source-composer-bar").get_by_role("button", name=stem("02-capture.png")).first
    expect(and_own_image).to_be_visible()
    shot(p, "19-mention-explicite")
    return {"reopened": True, "refresh_kept_choices": True, "image_manual_region": True, "mention_explicit": True}


def choose_offline(p):
    t = p.get_by_test_id
    trigger = t("space-more")
    trigger.click()
    mode = t("forma-offline-setting")
    expect(mode).to_have_text(re.compile("Travailler hors ligne|Reprendre avec l’IA"))
    if "Travailler hors ligne" in mode.inner_text():
        mode.click()
    else:
        p.keyboard.press("Escape")
    expect(t("forma-home-canvas")).to_contain_text("Hors ligne")


def run_suite() -> dict[str, Any]:
    assert (VERIFY["DIST"] / "index.html").is_file(), "Set FORMA_UTILITY_DIST to the compiled Forma directory"
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if any(OUT_DIR.iterdir()):
        raise ValueError("Choose an empty private proof folder; previous evidence will not be overwritten.")
    with tempfile.TemporaryDirectory(prefix="fixtures-", dir=OUT_DIR) as tmp, VERIFY["serve_build"]() as origin, sync_playwright() as api:
        fixtures = make_synthetic_fixtures(Path(tmp))
        browser = api.chromium.launch(channel="chrome", headless=True,
            args=["--disable-sync", "--disable-background-networking"])
        results = {}
        try:
            for name, scenario in [("brief", plan_flow), ("devis", quote_flow), ("seances", activity_flow)]:
                ctx = browser.new_context(viewport={"width": 1440, "height": 900}, color_scheme="dark",
                    locale="fr-FR", timezone_id="Europe/Paris", service_workers="block")
                requests, leaks, blocked, failed = [], [], [], []
                def route(r):
                    req = r.request
                    uri = urlparse(req.url)
                    path = uri.path.lstrip("/") or "index.html"
                    if req.method != "GET" or not req.url.startswith(origin):
                        blocked.append(f"{req.method} {path}")
                        return r.abort()
                    if req.post_data or any(c in req.url for c in (CANARY_TEXT, CANARY_CSV)):
                        return r.abort()
                    if path in VERIFY["ASSETS"]:
                        return r.continue_()
                    if path == "api/live/status":
                        return r.fulfill(json={"available": False, "statelessProxy": True, "provider": "none"})
                    if path == "api/workspaces":
                        return r.fulfill(status=404, json={})
                    blocked.append(f"Unexpected local path: {path}")
                    return r.abort()

                def on_request(req):
                    requests.append(req.url)
                    if any(c in (req.url + (req.post_data or "")) for c in (CANARY_TEXT, CANARY_CSV)):
                        leaks.append(f"Excluded content in {req.method} {urlparse(req.url).path}")

                def on_console(msg):
                    if msg.type != "error":
                        return
                    if "Failed to load resource" in msg.text and msg.location.get("url", "").rstrip("/").endswith("/api/workspaces"):
                        return
                    failed.append(msg.text)

                ctx.route("**/*", route)
                p = ctx.new_page()
                p.set_default_timeout(5500)
                p.on("console", on_console)
                p.on("pageerror", lambda err: failed.append(str(err)))
                p.on("request", on_request)
                try:
                    t0 = time.perf_counter()
                    p.goto(origin)
                    expect(p.get_by_test_id("forma-home-input")).to_be_visible()
                    metrics = {"home_ready_ms": round((time.perf_counter() - t0) * 1000)}
                    assert not any("pdf" in urlparse(url).path.lower() for url in requests), "PDF code loaded on cold Home"
                    choose_offline(p)
                    if name == "brief":
                        shot(p, "00-accueil")
                    metrics.update(scenario(p, fixtures))
                    assert not (leaks or blocked or failed), (leaks, blocked, failed)
                    results[name] = {"ok": True, **metrics, "network": len(requests)}
                except Exception as exc:
                    results[name] = {"ok": False, "error": str(exc), "leaks": leaks, "blocked": blocked, "console": failed,
                        "where": [f"{f.name}:{f.lineno}" for f in traceback.extract_tb(exc.__traceback__) if f.filename == __file__]}
                    try:
                        shot(p, f"{name}-failure")
                        (OUT_DIR / f"{name}-failure.txt").write_text(p.locator("body").inner_text(), encoding="utf-8")
                    except Exception:
                        pass
                finally:
                    ctx.close()
        finally:
            browser.close()
    return {"ok": all(case["ok"] for case in results.values()), "cases": results, "shots_dir": str(OUT_DIR)}


if __name__ == "__main__":
    results = run_suite()
    print(json.dumps(results, indent=2, ensure_ascii=False))
    sys.exit(0 if results["ok"] else 1)
