#!/usr/bin/env python3
"""Exercise the compiled app with synthetic files in disposable Chrome contexts."""
import json
import mimetypes
import os
import re
import sys
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

OUT = Path(os.environ.get("FORMA_UTILITY_SHOTS", ".btc-artifacts/utility"))
DIST = Path(os.environ.get("FORMA_UTILITY_DIST", Path(__file__).resolve().parents[1] / "dist"))
ASSETS = {f.relative_to(DIST).as_posix(): f.read_bytes() for f in DIST.rglob("*") if f.is_file()}
URL = ""


class CompiledApp(BaseHTTPRequestHandler):
    """Keep bundled JS off Playwright's JSON pipe. Only serve exact files in the static build."""
    def do_GET(self):
        path = urlparse(self.path).path.lstrip("/") or "index.html"
        if path not in ASSETS:
            return self.send_error(404)
        body = ASSETS[path]
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(path)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass


@contextmanager
def serve_build():
    with ThreadingHTTPServer(("127.0.0.1", 0), CompiledApp) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


PRINT = """Prestataire;Impression EUR;Livraison EUR;Délai jours
Nova;210;20;6
Atlas;245;0;3
Orbe;216;15;4"""
MAIL = """Nova : 210 € pour 300 affiches, 20 € de livraison. Délai de 6 jours.

Atlas : 245 € pour le même tirage, livraison incluse. Délai de 3 jours.

Orbe : 216 € pour le même tirage, 15 € de livraison. Délai de 4 jours."""
STUDIO = ("Je dois poster ma démo à 18 h. Il est 15 h. Montage 90 min, sous-titres 30 min, export 25 min, "
          "publication 10 min. Je suis en réunion de 16 h à 16 h 30. Est-ce que ça passe ?")
QUESTION = "Je dois recevoir 300 affiches {}. Qui est le moins cher, livraison comprise ?"
FOLLOW = "Orbe vient de confirmer cinq jours de délai au lieu de quatre."
EXPENSES = """Date;Libellé;Montant EUR;Catégorie
01/11/2026;Crèmerie;-40,50;Courses
11/11/2026;Métro;-20;Transport
12/11/2026;Remboursement Métro;5;Transport
15/11/2026;Salaire;1200;Revenu"""
DECEMBER = """Date;Libellé;Montant EUR;Catégorie
01/12/2026;Crèmerie;-44,50;Courses
04/12/2026;Métro;-25;Transport"""
ORBE, ATLAS, NONE = ("Orbe", "231", "4 j"), ("Atlas", "245", "3 j"), ("Aucun",)
CASES = {
    "offres": (QUESTION.format("en 4 jours maximum"), PRINT, ORBE),
    "offres2": (QUESTION.format("en 3 jours maximum"), PRINT, ATLAS),
    "mails": ("Trouve la meilleure offre pour 300 affiches à recevoir sous 4 jours maximum, livraison comprise.", MAIL, ORBE),
    "sous4": (QUESTION.format("sous 4 jours"), PRINT, ORBE),
    "moins4": (QUESTION.format("en moins de 4 jours"), PRINT, ATLAS),
    "sous3": (QUESTION.format("sous 3 jours"), PRINT, ATLAS),
    "sous2": (QUESTION.format("sous 2 jours"), PRINT, NONE),
    "studio": (STUDIO, "", ("5 min de retard", "18:05", "155 min", "150 min")),
    "monteur": ("Compare Nova vs Atlas for video editing", "", ("Nova", "Atlas", "export")),
    "inverse": ("Compare Atlas vs Nova for video editing", "", ("Atlas", "Nova", "export")),
}
RESULT = {}


def file(text, name="imprimeurs"):
    kind = ";" in text
    return dict(name=name + (".csv" if kind else ".txt"), mimeType="text/csv" if kind else "text/plain", buffer=text.encode())


def clean(value):
    return " ".join(value.split())


def check_text(node, expected):
    for value in expected:
        expect(node).to_contain_text(value)
    return clean(node.inner_text())


def shot(p, name, mobile=False):
    if mobile:
        p.set_viewport_size(dict(width=320, height=760))
        p.evaluate("document.documentElement.dataset.theme='light';document.documentElement.classList.remove('dark')")
    p.wait_for_timeout(380)
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), "horizontal overflow"
    p.screenshot(path=OUT / (name + ".png"))


def submit(p, question, attachment="", suggested=False):
    t = p.get_by_test_id
    if attachment:
        t("source-attach-btn").first.click()
        with p.expect_file_chooser() as picker:
            t("source-attach-file").click()
        picker.value.set_files(file(attachment, "depenses" if "Libellé" in attachment else "imprimeurs"))
        expect(t("forma-home-canvas")).to_have_attribute("data-has-sources", "true")
    t("forma-home-input").fill(question)
    start = time.monotonic()
    if suggested:
        # Historical flag kept for callers: the attached-file action no longer appears as an unsolicited suggestion.
        expect(t("source-suggested-action")).to_have_count(0)
    t("forma-home-input").press("Enter")
    return start


LIVE_ACTION = re.compile(r"Travailler hors ligne|Work offline")
OFFLINE_ACTION = re.compile(r"Reprendre avec l’IA|Resume with AI|Revenir en ligne|Go back online")
MODE_ACTION = re.compile(f"{LIVE_ACTION.pattern}|{OFFLINE_ACTION.pattern}")


def settings(p):
    t = p.get_by_test_id
    t("space-more").click()
    if not t("forma-home-canvas").is_visible():
        t("space-settings").click()
    return t


def mode_control(p):
    return settings(p)("forma-offline-setting")


def assert_mode(p, *, live):
    expect(mode_control(p)).to_have_text(LIVE_ACTION if live else OFFLINE_ACTION)
    p.keyboard.press("Escape")


def choose_mode(p, *, live):
    toggle = mode_control(p)
    expect(toggle).to_have_text(MODE_ACTION)
    if bool(LIVE_ACTION.search(toggle.inner_text())) == live:
        p.keyboard.press("Escape")
    else:
        toggle.click()
        assert_mode(p, live=live)


def connect_dialog(p, lang="fr"):
    settings(p)("forma-connection-settings").click()
    dialog = p.get_by_role("dialog", name="Connexion IA" if lang == "fr" else "Connect live OpenUI")
    expect(dialog).to_be_visible()
    return dialog


def original(p, name):
    q, data, expected = CASES[name]
    start = submit(p, q, data)
    if name in ("monteur", "inverse"):
        node = p.get_by_test_id("forma-evidence-grid")
        expect(node).to_have_attribute("data-evidence-status", "missing")
        expect(node).not_to_contain_text("/100")
    elif name == "studio":
        node = p.get_by_test_id("forma-day-planner")
    else:
        node = p.locator(".fq-verdict")
    value = check_text(node, expected)
    elapsed = round(1000 * (time.monotonic() - start))
    if name == "sous2":
        expect(p.locator("[data-selected=true].fq-row")).to_have_count(0)
    if name == "moins4":
        expect(p.get_by_test_id("quote-rule")).to_have_value("strict")
    shot(p, name)
    if name in ("monteur", "studio", "offres"):
        shot(p, name + "-320", True)
    return dict(result=value[:175], elapsed_ms=elapsed)


def deadline(p):
    t = p.get_by_test_id
    submit(p, *CASES["offres"][:2], suggested=True)
    check_text(p.locator(".fq-verdict"), ORBE)
    check_text(t("quote-tradeoff"), ("Atlas", "14 €"))
    t("quote-faster").click()
    check_text(p.locator(".fq-verdict"), ATLAS)
    check_text(t("quote-tradeoff"), ("+14 €", "Orbe"))
    t("quote-trial-cancel").click()
    check_text(p.locator(".fq-verdict"), ORBE)
    scale = t("quote-scale")
    expect(scale).to_be_visible()
    dx = p.evaluate("""() => {
        const axis = document.querySelector('.fq-scale'), dot = document.querySelector('.fq-row[data-selected=true] .fq-track span');
        const box = axis.getBoundingClientRect(), point = dot.getBoundingClientRect();
        return Math.abs(box.left + parseFloat(getComputedStyle(axis, '::before').left) - point.left - point.width/2);
    }""")
    assert dx < 1, f"Deadline misses the offer by {dx}px"
    scale.press("ArrowLeft")
    check_text(p.locator(".fq-verdict"), ATLAS)
    expect(t("quote-days")).to_have_value("3")
    scale.press("ArrowRight")
    check_text(p.locator(".fq-verdict"), ORBE)
    pos = scale.bounding_box()
    p.mouse.click(pos["x"] + pos["width"] - 4, pos["y"] + pos["height"] / 2)
    check_text(p.locator(".fq-verdict"), ("Nova", "230", "6 j"))
    t("quote-days").fill("4")
    t("quote-days").press("Enter")
    check_text(p.locator(".fq-verdict"), ORBE)
    t("quote-budget").fill("230")
    check_text(p.locator(".fq-verdict"), NONE)
    t("quote-budget").fill("")
    check_text(p.locator(".fq-verdict"), ORBE)
    t("quote-faster").click()
    t("quote-trial-apply").click()
    p.reload()
    check_text(p.locator(".fq-verdict"), ATLAS)
    expect(t("quote-days")).to_have_value("3")
    return "Deadline, cost ceiling, trial, cancel, accept, reload"


def french_chrome(p):
    submit(p, STUDIO)
    check_text(p.get_by_test_id("forma-day-planner"), ("18:05",))
    expect(p.get_by_test_id("space-more")).to_have_attribute("aria-label", "Actions de l’espace")
    expect(p.get_by_test_id("space-title")).to_contain_text("Planning")
    expect(p.get_by_test_id("space-header").locator("button:visible")).to_have_count(4)
    expect(p.get_by_role("tablist")).to_have_count(0)
    return "French schedule and controls"


def copy_check(p, label, expected):
    p.get_by_role("button", name=label, exact=True).click()
    p.wait_for_function("s=>navigator.clipboard.readText().then(x=>x.includes(s))", arg=expected[0])
    content = clean(p.evaluate("navigator.clipboard.readText()"))
    for value in expected:
        assert value in content, content
    return content


def new_info(p):
    t = p.get_by_test_id
    t("quote-add-update").click()
    t("paste-excerpt-textarea").fill(FOLLOW)
    t("paste-excerpt-submit").click()


def add_offer(p):
    t = p.get_by_test_id
    submit(p, *CASES["offres"][:2])
    check_text(p.locator(".fq-verdict"), ORBE)
    t("quote-add-offer").click()
    dialog = p.get_by_role("dialog")
    field = dialog.get_by_role("textbox")
    expect(field).to_have_count(4)
    for i, value in enumerate(["Orbe", "209,90", "12", "3"]):
        field.nth(i).fill(value)
    dialog.get_by_role("button", name="Ajouter", exact=True).click()
    expect(dialog.get_by_role("alert")).to_be_visible()
    field.first.fill("Atelier Sud")
    dialog.get_by_role("button", name="Ajouter", exact=True).click()
    check_text(p.locator(".fq-verdict"), ("Atelier Sud", "221,90", "3 j"))
    expect(p.locator(".fq-row")).to_have_count(4)
    t("forma-toast-undo").click()
    check_text(p.locator(".fq-verdict"), ORBE)
    p.keyboard.press("Control+Shift+z")
    p.reload()
    check_text(p.locator(".fq-verdict"), ("Atelier Sud", "221,90", "3 j"))
    t("quote-draft").click()
    assert "221,90" in t("quote-reply-text").input_value()
    return "New quote, duplicate rejected, corrected total, undo/redo, reply after reload"


def pending(p):
    t = p.get_by_test_id
    submit(p, *CASES["offres"][:2])
    check_text(p.locator(".fq-verdict"), ORBE)
    new_info(p)
    t("impact-preview-btn").click()
    check_text(p.locator(".fq-verdict"), ATLAS)
    p.reload()
    check_text(p.locator(".fq-verdict"), ORBE)
    t("impact-preview-btn").wait_for()
    check_text(t("impact-message-card"), ("Orbe", "5 j"))
    stored = p.evaluate("""() => new Promise((ok,no) => {
        const open = indexedDB.open('forma-context-db');
        open.onsuccess = () => {
          const req = open.result.transaction('contexts').objectStore('contexts').getAll();
          req.onsuccess = () => ok(JSON.stringify(req.result)); req.onerror=no;
        }; open.onerror=no;
    })""")
    assert FOLLOW not in stored and '"csvRows"' not in stored
    t("impact-preview-btn").click()
    check_text(t("impact-generic-card"), ("Atlas", "+14"))
    t("impact-apply-btn").click()
    t("impact-undo-btn").wait_for()
    p.keyboard.press("Control+z")
    check_text(p.locator(".fq-verdict"), ORBE)
    p.keyboard.press("Control+Shift+z")
    check_text(p.locator(".fq-verdict"), ATLAS)
    p.reload()
    check_text(p.locator(".fq-verdict"), ATLAS)
    expect(t("impact-preview-btn")).to_have_count(0)
    t("space-more").click()
    t("space-fork").click()
    check_text(t("space-title"), ("Plan B",))
    t("space-more").click()
    expect(t("surface-sources-trigger")).to_be_visible()
    p.keyboard.press("Escape")
    t("quote-add-update").click()
    t("paste-excerpt-textarea").fill("Atlas confirme six jours de délai.")
    t("paste-excerpt-submit").click()
    t("impact-preview-btn").wait_for()
    p.get_by_role("button", name="Ignorer le message").click()
    # The dismissal writes through IndexedDB asynchronously; wait for that write to land
    # so the reload below cannot abort the transaction and resurrect the proposal.
    for _ in range(30):
        stored = p.evaluate("""() => new Promise((ok,no) => {
            const open = indexedDB.open('forma-context-db');
            open.onsuccess = () => {
              const req = open.result.transaction('contexts').objectStore('contexts').getAll();
              req.onsuccess = () => ok(JSON.stringify(req.result)); req.onerror=no;
            }; open.onerror=no;
        })""")
        if all(not r.get("pending") for r in json.loads(stored)):
            break
        p.wait_for_timeout(100)
    p.reload(wait_until="domcontentloaded")
    check_text(p.locator(".fq-verdict"), ATLAS)
    expect(t("impact-preview-btn")).to_have_count(0)
    return "Reload before consent, no raw message retained, undo/redo, separate copy, dismiss"


def storage_failure(p):
    t = p.get_by_test_id
    p.evaluate("""() => {
        const setter = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
          if (k === 'forma-workspaces-v1') throw new DOMException('Full','QuotaExceededError');
          setter.call(this,k,v);
        };
    }""")
    submit(p, STUDIO)
    check_text(p.get_by_test_id("forma-day-planner"), ("18:05",))
    alert = t("space-header").get_by_role("alert")
    check_text(alert, ("Non enregistré",))
    alert.click()
    with p.expect_download() as save:
        t("save-backup").click()
    assert b"Montage" in save.value.path().read_bytes()
    expect(t("space-save-status")).to_have_count(0)
    return "Storage refused, no saved label, export remains available"


def follow(p):
    t = p.get_by_test_id
    submit(p, *CASES["offres"][:2])
    check_text(p.locator(".fq-verdict"), ORBE)
    p.get_by_role("button", name="Orbe · Total").click()
    check_text(t("provenance-popover"), ("216", "15"))
    p.keyboard.press("Escape")
    t("quote-draft").click()
    text = t("quote-reply-text")
    draft = text.input_value()
    assert all(x in clean(draft) for x in ["300 affiches", "quatre jours", "231 €", "livraison comprise"]), draft
    message = draft + " Merci de préciser le créneau."
    text.fill(message)
    copy_check(p, "Copier le texte", ["Merci de préciser", clean(draft)])
    shot(p, "draft")
    p.keyboard.press("Escape")
    p.reload()
    t("quote-draft").click()
    expect(text).to_have_value(message)
    p.keyboard.press("Escape")
    new_info(p)
    t("impact-preview-btn").wait_for()
    check_text(p.locator(".fq-verdict"), ORBE)
    t("impact-preview-btn").click()
    check_text(p.locator(".fq-verdict"), ATLAS)
    check_text(t("impact-generic-card"), ("Orbe", "Atlas", "+14"))
    shot(p, "follow-preview")
    t("impact-revert-btn").click()
    check_text(p.locator(".fq-verdict"), ORBE)
    t("impact-preview-btn").click()
    t("impact-apply-btn").click()
    t("impact-undo-btn").wait_for()
    check_text(p.locator(".fq-verdict"), ATLAS)
    t("impact-undo-btn").click()
    check_text(p.locator(".fq-verdict"), ORBE)
    t("impact-preview-btn").click()
    t("impact-apply-btn").click()
    check_text(t("quote-draft"), ("Revoir",))
    t("quote-draft").click()
    expect(text).to_have_value(message)
    expect(p.get_by_role("button", name="Copier le texte")).to_be_disabled()
    p.get_by_role("button", name="Actualiser pour Atlas").click()
    assert "245" in text.input_value()
    p.get_by_role("button", name="Restaurer mon texte").click()
    expect(text).to_have_value(message)
    p.keyboard.press("Escape")
    p.reload()
    check_text(p.locator(".fq-verdict"), ATLAS)
    new_info(p)
    expect(p.locator("body")).to_contain_text("Déjà pris en compte")
    expect(t("impact-preview-btn")).to_have_count(0)
    summary = copy_check(p, "Copier le comparatif", ["Atlas", "245 €", "3 j"])
    assert "préciser le créneau" not in summary
    p.get_by_role("button", name="Orbe · Réception").click()
    check_text(t("provenance-popover"), ("5 j",))
    shot(p, "provenance")
    return "Original costs, editable draft, preview, discard, apply, undo, update draft, restore, reload, duplicate"


def correct(p):
    t = p.get_by_test_id
    submit(p, *CASES["offres"][:2])
    check_text(p.locator(".fq-verdict"), ORBE)
    t("quote-days").fill("5")
    t("quote-days").press("Enter")
    new_info(p)
    t("impact-preview-btn").click()
    t("impact-revert-btn").click()
    expect(t("quote-days")).to_have_value("5")
    p.get_by_role("button", name="Corriger Orbe").click()
    p.locator("dialog input").first.fill("240")
    p.get_by_role("button", name="Enregistrer").click()
    check_text(p.locator(".fq-verdict"), ATLAS)
    check_text(t("impact-generic-card"), ("changé",))
    p.reload()
    check_text(p.locator(".fq-verdict"), ATLAS)
    copy_check(p, "Copier le comparatif", ["Atlas", "245 €"])
    p.get_by_role("button", name="Orbe · Total").click()
    check_text(t("provenance-popover"), ("240", "15"))
    return "Unsaved deadline survives preview, manual correction retained"


def calendar(p):
    t = p.get_by_test_id
    submit(p, STUDIO)
    t("day-trim").click()
    check_text(t("forma-day-planner"), ("Juste à temps", "18:00"))
    t("day-restore").click()
    check_text(t("forma-day-planner"), ("5 min de retard", "18:05"))
    t("day-trim").click()
    p.get_by_label("Date du planning").fill("2027-01-21")
    p.reload()
    check_text(t("forma-day-planner"), ("Juste à temps", "18:00"))
    expect(p.get_by_label("Date du planning")).to_have_value("2027-01-21")
    with p.expect_download() as download:
        t("day-calendar").click()
    ics = Path(download.value.path()).read_text()
    assert ics.count("BEGIN:VEVENT") == 5, ics
    slots = re.findall(r"DTSTART:20270121T(\d{6})\s+DTEND:20270121T(\d{6})", ics)
    assert slots == [("150000", "160000"), ("163000", "165500"), ("165500", "172500"),
                     ("172500", "175000"), ("175000", "180000")], slots
    (OUT / "journee.ics").write_bytes(download.value.path().read_bytes())
    shot(p, "calendar")
    return "5 private calendar fragments, no overlap, 18:00 finish"


def ledger(p):
    t = p.get_by_test_id
    submit(p, "Mon budget est de 100 € par mois", EXPENSES)
    check_text(t("ledger-net"), ("55,50",))
    check_text(t("forma-ledger"), ("44,50",))
    shot(p, "ledger")
    p.locator('[data-category="groceries"]').click()
    p.locator(".fl-repeat input").check()
    p.locator(".fl-entry select").first.select_option("dining")
    p.reload()
    check_text(p.locator('[data-category="dining"]'), ("40,50",))
    with p.expect_file_chooser() as picker:
        p.get_by_role("button", name="Ajouter un relevé").click()
    picker.value.set_files(file(DECEMBER, "decembre"))
    t("impact-apply-btn").wait_for()
    check_text(t("ledger-net"), ("69,50",))
    t("impact-apply-btn").click()
    t("impact-undo-btn").wait_for()
    check_text(p.locator('[data-category="dining"]'), ("44,50",))
    shot(p, "december")
    p.reload()
    check_text(t("ledger-net"), ("69,50",))
    check_text(t("forma-ledger"), ("+14", "30,50"))
    check_text(p.locator('[data-category="dining"]'), ("44,50",))
    p.get_by_label("Mois", exact=True).select_option("2026-11")
    check_text(t("ledger-net"), ("55,50",))
    shot(p, "ledger-320", True)
    return "November 55.50, December 69.50 (+14) with corrected category, 30.50 left"


def evidence(p):
    t = p.get_by_test_id
    submit(p, CASES["monteur"][0])
    grid = t("forma-evidence-grid")
    expect(grid).to_have_attribute("data-evidence-status", "missing")
    p.get_by_label("Nova · Export time").fill("12")
    expect(grid).to_have_attribute("data-evidence-status", "missing")
    p.get_by_label("Atlas · Export time").fill("10")
    expect(grid).to_have_attribute("data-evidence-status", "winner")
    copy_check(p, "Copy summary", ["Atlas", "10", "12"])
    p.reload()
    expect(grid).to_have_attribute("data-evidence-status", "winner")
    shot(p, "evidence")
    p.get_by_label("Atlas · Export time").fill("12")
    expect(grid).to_have_attribute("data-evidence-status", "tie")
    return "Two inputs needed for a winner, reload and tie"


def delete_open_space(p):
    t = p.get_by_test_id
    for target in ("space-more", "space-settings", "space-delete", "space-confirm"):
        t(target).click()


def manual_views(p):
    t = p.get_by_test_id
    start(p, "project")
    p.locator('.fp-project input[name=start]').fill("2026-12-12")
    p.get_by_label("Nom du projet").fill("Sortie du film")
    p.locator('.fp-project-form input[name=task]').fill("Montage")
    p.locator('.fp-project-form input[name=days]').fill("3")
    p.locator(".fp-project-form .fp-project-cta[type=submit]").click()
    p.get_by_role("button", name="Ajouter une tâche").click()
    p.locator('.fp-project-form input[name=task]').fill("Étalonnage")
    p.locator('.fp-project-form input[name=days]').fill("2")
    p.locator(".fp-project-parents input").first.check()
    p.locator(".fp-project-form .fp-project-cta[type=submit]").click()
    view = p.locator(".fp-view-trigger")
    view.wait_for()
    expect(p.locator(".fp-switch")).to_have_count(0)
    check_text(view, ("Planning",))
    shot(p, "manual-schedule")
    shot(p, "manual-schedule-320", True)
    project = p.locator(".fp-project")
    for lang, key in [("Blocs", "blocks"), ("Carte mentale", "mindmap"), ("Kanban", "kanban"),
                      ("Calendrier", "calendar"), ("Diagramme", "diagram"), ("Planning", "planning")]:
        view.click()
        expect(p.get_by_role("menuitemradio")).to_have_count(6)
        p.wait_for_timeout(175)
        bounds = p.locator(".fp-view-menu").bounding_box()
        assert bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= 321, (lang, bounds)
        p.get_by_role("menuitemradio", name=lang, exact=True).click()
        expect(p.locator(".fp[data-view]")).to_have_attribute("data-view", key)
        check_text(project, ("Montage", "Étalonnage"))
        shot(p, "manual-" + key + "-320")
        if key == "mindmap":
            root = p.locator(".fp-mind-root")
            check_text(root, ("Sortie du film",))
            base = root.bounding_box()
            children = p.locator(".fp-mind-branch").all()
            assert len(children) == 2
            for child in children:
                b = child.bounding_box()
                assert b["y"] > base["y"] + base["height"] and b["x"] + b["width"] < 320, b
        if key == "calendar":
            cells = p.locator(".fp-cal-task").all()
            assert len(cells) == 3
            assert cells[1].inner_text().strip().startswith("Mo"), cells[1].inner_text()
            cells[1].click()
            check_text(p.locator(".fp-bottom"), ("Montage", "3 jours"))
    p.set_viewport_size(dict(width=1280, height=800))
    p.locator(".forma-capsule-pill").click()
    t("space-update").fill("Ajoute un jour au montage")
    t("space-update").press("Enter")
    t("impact-preview-btn").click()
    t("impact-apply-btn").click()
    check_text(p.locator(".fp-bottom"), ("Montage", "4 jours"))
    shot(p, "manual-confirmed")
    p.reload()
    check_text(p.locator(".fp-bottom"), ("4 jours",))
    return "One visible view menu, six views at 320px, two real tasks, local duration change survives reload"


def form_backup(p):
    t = p.get_by_test_id
    start(p, "ledger")
    t("ledger-manual-amount").fill("32,10")
    t("ledger-manual-category").select_option("dining")
    t("space-more").click()
    t("space-export").click()
    with p.expect_download() as save:
        t("save-backup").click()
    data = save.value.path().read_bytes()
    assert b"32,10" in data and b"dining" in data
    t("ledger-manual-amount").fill("12")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("ledger-net"), ("12",))
    t("space-home").click()
    t("space-more").click()
    with p.expect_file_chooser() as picker:
        t("restore-backup").click()
    picker.value.set_files(dict(name="depense.forma", mimeType="application/json", buffer=data))
    expect(t("ledger-manual-amount")).to_have_value("32,10")
    expect(t("ledger-manual-category")).to_have_value("dining")
    expect(t("ledger-net")).not_to_contain_text("32,10")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("ledger-net"), ("32,10",))
    t("space-home").click()
    expect(p.locator(".fs-card")).to_have_count(2)
    check_text(p.locator(".fs-collection"), ("32,10", "12"))
    return "Private backup preserves a pending expense independently of the original and never counts it before approval"


def drafts(p):
    t = p.get_by_test_id
    start(p, "ledger")
    t("ledger-manual-amount").fill("32,10")
    t("ledger-manual-category").select_option("dining")
    check_text(t("space-header"), ("Brouillon",))
    t("space-home").click()
    start(p, "project")
    title = p.locator('.fp-project-form input[name=title]')
    task = p.locator('.fp-project-form input[name=task]')
    title.fill("Lancement du film")
    task.fill("Storyboard")
    p.locator('.fp-project-form input[name=days]').fill("4")
    p.reload()
    expect(title).to_have_value("Lancement du film")
    expect(task).to_have_value("Storyboard")
    t("space-home").click()
    p.get_by_role("button", name="Ouvrir Mes comptes du mois").click()
    expect(t("ledger-manual-amount")).to_have_value("32,10")
    expect(t("ledger-manual-category")).to_have_value("dining")
    expect(t("ledger-net")).not_to_contain_text("32,10")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("ledger-net"), ("32,10",))
    check_text(t("space-header"), ("Enregistré ici",))
    p.reload()
    expect(t("ledger-manual-amount")).to_have_value("")
    t("space-home").click()
    p.locator(".fs-card").filter(has_text="projet").first.click()
    expect(task).to_have_value("Storyboard")
    p.locator(".fp-project-form .fp-project-cta[type=submit]").click()
    check_text(t("space-title"), ("Lancement du film",))
    p.get_by_role("button", name="Ajouter une tâche").click()
    task.fill("Montage")
    p.reload()
    expect(task).to_have_value("Montage")
    p.locator(".fp-project-form").get_by_role("button", name="Annuler").click()
    p.reload()
    expect(task).to_have_count(0)
    t("space-home").click()
    start(p, "quotes")
    t("quote-name-0").fill("Imprimerie du Nord")
    t("quote-amount-0").fill("25")
    t("manual-quotes").get_by_role("button", name="Fermer").click()
    p.reload()
    start(p, "quotes")
    expect(t("quote-name-0")).to_have_value("Imprimerie du Nord")
    expect(t("quote-amount-0")).to_have_value("25")
    return "Incomplete expense, project, new task and quotes survive in this tab, no premature totals or ghost edits after cancel"


def concurrent_edits(p):
    t = p.get_by_test_id
    start(p, "ledger")
    t("ledger-manual-amount").wait_for()
    peer = p.context.new_page()
    peer.set_default_timeout(3700)
    # A suspended background page can receive another tab's storage event late.
    peer.add_init_script("window.addEventListener('storage', e => e.stopImmediatePropagation())")
    peer.goto(URL)
    peer.get_by_role("button", name="Ouvrir Mes comptes du mois").click()
    other = peer.get_by_test_id
    other("ledger-manual-amount").wait_for()
    t("ledger-manual-amount").fill("24,50")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("ledger-net"), ("24,50",))
    expect(t("space-save-status")).to_have_attribute("data-status", "saved")
    other("ledger-manual-amount").fill("3,60")
    peer.get_by_role("button", name="Ajouter la dépense").click()
    check_text(other("ledger-net"), ("3,60",))
    expect(other("space-save-status")).to_have_attribute("data-status", "saved")
    peer.goto(URL)
    expect(peer.locator(".fs-card")).to_have_count(2)
    check_text(peer.locator(".fs-collection"), ("24,50", "3,60"))
    check_text(t("ledger-net"), ("24,50",))
    return "Concurrent edits with late events keep both copies and never silently replace the first entry"


def retry_private(p):
    t = p.get_by_test_id
    requests = []
    def gateway(route):
        requests.append(route.request.post_data_json)
        if len(requests) == 1:
            return route.fulfill(status=503, json={"error": {"type": "network_error", "message": "Test offline"}})
        program = 'root = Surface([head, metric])\nhead = SurfaceHeader("Atelier retrouvé")\nmetric = MetricTile("Total", "12")\n'
        delta = json.dumps({"delta": program})
        return route.fulfill(content_type="text/event-stream", body="event: delta\ndata: " + delta + '\n\nevent: done\ndata: {"ok":true}\n\n')

    p.route(URL + "api/live", gateway)
    choose_mode(p, live=True)
    submit(p, "Fais une synthèse visuelle", "Contenu autorisé pour cet essai seulement CANARI-VOLATIL.")
    t("consent-approve-btn").click()
    retry = t("retry-generation")
    retry.wait_for()
    assert len(requests) == 1
    assert "CANARI-VOLATIL" not in (p.evaluate("localStorage.getItem('forma-workspaces-v1')") or "")
    retry.click()
    check_text(t("remote-consent-modal"), ("CANARI-VOLATIL",))
    assert len(requests) == 1
    t("consent-approve-btn").click()
    p.get_by_role("heading", name="Atelier retrouvé").wait_for()
    assert len(requests) == 2 and requests[0]["prompt"] == requests[1]["prompt"]
    assert "CANARI-VOLATIL" not in (p.evaluate("localStorage.getItem('forma-workspaces-v1')") or "")
    t("space-home").click()
    expect(p.locator(".fs-card")).to_have_count(1)
    return "Failed approved generation resumes in place only after showing the exact text again. No raw text in storage"


def tabs(p):
    t = p.get_by_test_id
    start(p, "ledger")
    t("ledger-manual-amount").wait_for()
    peer = p.context.new_page()
    peer.set_default_timeout(3700)
    peer.goto(URL)
    card = peer.get_by_role("button", name="Ouvrir Mes comptes du mois")
    card.wait_for()
    t("ledger-manual-amount").fill("24,50")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("ledger-net"), ("24,50",))
    expect(t("space-save-status")).to_have_attribute("data-status", "saved")
    check_text(card, ("24,50",))
    card.click()
    other = peer.get_by_test_id
    check_text(other("ledger-net"), ("24,50",))
    other("ledger-manual-amount").fill("3,60")
    peer.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("ledger-net"), ("28,10",))
    p.reload()
    check_text(t("ledger-net"), ("28,10",))
    other("space-home").click()
    delete_open_space(p)
    expect(card).to_have_count(0)
    peer.reload()
    expect(card).to_have_count(0)
    expect(other("show-examples")).to_have_count(0)
    expect(other("start-ledger")).not_to_be_visible()
    other("open-blank-tools").press("Enter")
    expect(other("start-ledger")).to_be_visible()
    return "Two tabs, no stale overwrite, second expense visible in each, deletion survives both refreshes"


def delete_denied(p):
    t = p.get_by_test_id
    submit(p, QUESTION.format("en 4 jours maximum"), PRINT)
    check_text(p.locator(".fq-verdict"), ORBE)
    expect(t("space-save-status")).to_have_attribute("data-status", "saved")
    p.evaluate("""() => {
        const setter = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
            if (k === 'forma-workspaces-v1') throw new DOMException('Locked','QuotaExceededError');
            return setter.call(this,k,v);
        };
    }""")
    delete_open_space(p)
    check_text(p.locator(".fq-verdict"), ORBE)
    check_text(p.locator("body"), ("Suppression impossible",))
    p.reload()
    check_text(p.locator(".fq-verdict"), ORBE)
    t("space-more").click()
    t("surface-sources-trigger").wait_for()
    return "Storage refused a deletion, workspace and source references preserved"


def late_file(p):
    t = p.get_by_test_id
    start(p, "ledger")
    t("ledger-manual-amount").wait_for()
    p.evaluate("""() => {
        const reader = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = async function() {
            await new Promise(resolve => { window.releaseRead = resolve; });
            return reader.call(this);
        };
    }""")
    with p.expect_file_chooser() as picker:
        p.get_by_role("button", name="Ajouter un relevé").click()
    picker.value.set_files(file(EXPENSES, "novembre"))
    p.wait_for_function("() => !!window.releaseRead")
    t("space-home").click()
    start(p, "day")
    t("day-add-name").fill("Relire 25 min")
    t("day-add-name").press("Enter")
    p.evaluate("window.releaseRead()")
    p.wait_for_timeout(350)
    expect(t("impact-apply-btn")).to_have_count(0)
    t("space-home").click()
    p.get_by_role("button", name="Ouvrir Mes comptes du mois").click()
    t("impact-apply-btn").wait_for()
    check_text(t("ledger-net"), ("55,50",))
    t("impact-apply-btn").click()
    t("space-home").click()
    p.get_by_role("button", name="Ouvrir Ma journée").click()
    p.get_by_role("checkbox", name="Terminer Relire").wait_for()
    t("space-more").click()
    expect(t("surface-sources-trigger")).to_have_count(0)
    return "Delayed bank file continues against the original ledger, restores only there and leaves the day untouched"


def background(p):
    t = p.get_by_test_id
    queue = []
    p.route(URL + "api/live", lambda route: queue.append(route))
    choose_mode(p, live=True)
    submit(p, "Une synthèse de mon atelier de dessin")
    t("space-home").wait_for()
    for _ in range(25):
        if queue:
            break
        p.wait_for_timeout(40)
    assert len(queue) == 1, len(queue)
    t("space-home").click()
    start(p, "day")
    t("day-add-name").fill("Dessiner 45 min")
    t("day-add-name").press("Enter")
    checkbox = p.get_by_role("checkbox", name="Terminer Dessiner")
    checkbox.check()
    program = 'root = Surface([head, metric])\nhead = SurfaceHeader("Atelier terminé")\nmetric = MetricTile("Études", "12")\n'
    delta = json.dumps({"delta": program})
    queue[0].fulfill(content_type="text/event-stream", body="event: delta\ndata: " + delta + '\n\nevent: done\ndata: {"ok":true}\n\n')
    p.wait_for_timeout(500)
    expect(checkbox).to_be_checked()
    check_text(t("space-title"), ("Ma journée",))
    t("space-home").click()
    done = p.get_by_role("button", name="Ouvrir Atelier terminé")
    done.wait_for()
    p.reload()
    done.click()
    check_text(p.locator("article"), ("Études", "12"))
    t("space-home").click()
    p.get_by_role("button", name="Ouvrir Ma journée").click()
    expect(checkbox).to_be_checked()
    return "Leave an in-flight AI space, finish and save it in background, preserve active task and both after reload"


def next_day(p):
    t = p.get_by_test_id
    # Change wall time only. Playwright Clock also replaces performance navigation
    # entries, making a tab refresh indistinguishable from a new visit.
    p.add_init_script("""{
        const OriginalDate = window.Date;
        const origin = OriginalDate.now();
        const base = OriginalDate.parse(sessionStorage.getItem('test-date') || '2026-12-31T17:30:00+01:00');
        window.Date = class extends OriginalDate {
            constructor(...args) { super(...(args.length ? args : [window.Date.now()])); }
            static now() { return base + OriginalDate.now() - origin; }
        };
    }""")
    p.goto(URL)
    t("forma-home-input").wait_for()
    start(p, "day")
    t("day-add-name").fill("Dessiner 45 min")
    t("day-add-name").press("Enter")
    checkbox = p.get_by_role("checkbox", name="Terminer Dessiner")
    checkbox.check()
    t("space-home").click()
    start(p, "ledger")
    t("ledger-budget").fill("100")
    t("ledger-budget").press("Enter")
    t("ledger-manual-amount").fill("12,90")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("ledger-net"), ("12,90",))
    t("space-home").click()
    check_text(p.locator(".fs-collection"), ("Aujourd’hui", "87,10"))
    p.evaluate("sessionStorage.setItem('test-date', '2027-01-01T08:30:00+01:00')")
    p.goto(URL)
    check_text(p.locator(".fs-collection"), ("Hier", "87,10"))
    p.get_by_role("button", name="Ouvrir Ma journée").click()
    expect(checkbox).to_be_checked()
    t("day-reuse").click()
    expect(p.get_by_label("Date du planning")).to_have_value("2027-01-01")
    expect(checkbox).not_to_be_checked()
    p.get_by_label("Date du planning").fill("2026-12-31")
    expect(checkbox).to_be_checked()
    t("day-reuse").click()
    t("space-home").click()
    p.get_by_role("button", name="Ouvrir Mes comptes du mois").click()
    p.get_by_role("button", name="Mois suivant").click()
    expect(t("ledger-manual-date")).to_have_value("2027-01-01")
    t("ledger-manual-amount").fill("25")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("forma-ledger"), ("75", "25"))
    p.reload()
    check_text(t("ledger-net"), ("25",))
    p.get_by_role("button", name="Mois précédent").click()
    check_text(t("ledger-net"), ("12,90",))
    return "31 Dec → 1 Jan in Paris, checkmarks per date, correct budget and isolated expenses across the year"


def mixed(p):
    t = p.get_by_test_id
    submit(p, "Mon budget est de 100 € par mois", EXPENSES)
    check_text(t("ledger-net"), ("55,50",))
    t("ledger-start-manual").click()
    t("ledger-manual-date").fill("2026-11-11")
    t("ledger-manual-amount").fill("20")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("forma-ledger"), ("Même dépense", "20"))
    p.reload()
    p.get_by_role("button", name="Une seule dépense").click()
    check_text(t("ledger-net"), ("55,50",))
    t("ledger-manual-date").fill("2026-11-12")
    t("ledger-manual-amount").fill("7,80")
    p.get_by_role("button", name="Ajouter la dépense").click()
    p.reload()
    check_text(t("ledger-net"), ("63,30",))
    check_text(t("forma-ledger"), ("36,70",))
    shot(p, "ledger-mixed")
    shot(p, "ledger-mixed-320", True)
    return "Start from a statement, flag duplicates, reconcile after reload, add cash without losing monthly budget"


def tidy(p):
    t = p.get_by_test_id
    for tool in ("day", "project", "ledger"):
        for _ in range(2):
            start(p, tool)
            t("space-title").wait_for()
            t("space-home").click()
            t("forma-home-input").wait_for()
    expect(p.locator(".fs-card")).to_have_count(3)
    p.get_by_role("button", name="Ouvrir Ma journée").click()
    t("day-add-name").fill("Lire 25 min")
    t("day-add-name").press("Enter")
    p.get_by_role("checkbox", name="Terminer Lire").wait_for()
    t("space-home").click()
    start(p, "day")
    t("day-add-name").wait_for()
    expect(p.get_by_role("checkbox", name="Terminer Lire")).to_have_count(0)
    t("space-home").click()
    expect(p.locator(".fs-card")).to_have_count(4)
    # The sample picker was deliberately retired. Verify it stays absent rather than
    # creating an obsolete example through internal state to force the old fifth card.
    expect(t("show-examples")).to_have_count(0)
    expect(t("forma-home-starter-income")).to_have_count(0)
    saved_day = p.locator(".fs-card").filter(has_text="Ma journée").filter(has_text="Fin ")
    saved_day.click()
    expect(p.get_by_role("checkbox", name="Terminer Lire")).to_be_visible()
    t("space-home").click()
    p.reload()
    expect(p.locator(".fs-card")).to_have_count(4)
    check_text(p.locator(".fs-card").first, ("Ma journée", "Fin "))
    return "Identical blanks reused, second day distinct, edited space returns first; removed sample picker stays absent"


def consent(p):
    t = p.get_by_test_id
    requests = []

    def proxy(route):
        requests.append(route.request.post_data_json)
        program = 'root = Surface([head, metric])\nhead = SurfaceHeader("Validation du partage")\nmetric = MetricTile("Total", "12")\n'
        delta = json.dumps({"delta": program})
        route.fulfill(content_type="text/event-stream", body="event: delta\ndata: " + delta + '\n\nevent: done\ndata: {"ok":true}\n\n')

    p.route(URL + "api/live", proxy)
    choose_mode(p, live=False)
    check_text(t("forma-home-canvas"), ("Hors ligne",))
    submit(p, "Rent vs buy")
    check_text(t("space-title"), ("Rent vs Buy Home Simulator",))
    p.get_by_role("heading", name="Illustrative comparison").wait_for()
    rent = p.get_by_role("slider", name="Monthly rent", exact=True)
    expect(rent).to_have_value("2400")
    expect(rent).to_have_attribute("aria-valuetext", re.compile(r"\$"))
    p.locator(".forma-capsule-pill").click()
    t("space-update").fill("Switch all amounts to euros")
    t("space-update").press("Enter")
    # An unlabeled dollar-to-euro switch no longer masquerades as a conversion.
    recovery = t("run-recovery")
    check_text(recovery, ("The previous version is still shown.",))
    expect(rent).to_have_value("2400")
    expect(rent).to_have_attribute("aria-valuetext", re.compile(r"\$"))
    assert not requests
    recovery.get_by_role("button", name="Keep this version", exact=True).click()
    p.locator(".forma-capsule-pill").click()
    t("space-update").fill("Relabel all amounts in euros without converting")
    t("space-update").press("Enter")
    expect(rent).to_have_value("2400")
    expect(rent).to_have_attribute("aria-valuetext", re.compile("€"))
    assert not requests
    t("space-home").click()
    for attempt in range(2):
        choose_mode(p, live=True)
        goal = "Fais une synthèse visuelle"
        submit(p, goal, "" if attempt else "Information privée, référence interne CANARI-HORS-ENVOI.")
        modal = t("remote-consent-modal")
        check_text(modal, (goal, "CANARI-HORS-ENVOI"))
        assert not requests
        if not attempt:
            t("consent-refuse-btn").click()
            expect(modal).to_have_count(0)
            expect(t("forma-home-input")).to_have_value(goal)
            expect(t("forma-home-canvas")).to_have_attribute("data-has-sources", "true")
            assert not requests
            # Refusing this exact source is not a global settings change.
            assert_mode(p, live=True)
            continue
        modal.locator("label").filter(has_text="CANARI-HORS-ENVOI").click()
        t("consent-approve-btn").click()
        p.get_by_role("heading", name="Validation du partage").wait_for()
        assert len(requests) == 1 and requests[0]["prompt"] == goal
        assert "CANARI-HORS-ENVOI" not in str(requests)
        assert not requests[0].get("currentCode")
    return "Configured mock, no automatic AI calls, refuse, uncheck excerpt, send only approved text"


def privacy(p):
    t = p.get_by_test_id
    submit(p, "Peux-tu utiliser ces informations ?", "Conserver cette note confidentielle pour la prochaine réunion.")
    t("source-issue").wait_for()
    expect(t("forma-home-canvas")).to_have_attribute("data-has-sources", "true")
    expect(t("forma-home-input")).to_have_value("Peux-tu utiliser ces informations ?")
    return "Unsupported input remains editable and attached"


def start(p, kind):
    t = p.get_by_test_id
    if not t("start-" + kind).is_visible():
        t("open-blank-tools").click()
    t("start-" + kind).click()


def do_daily(p):
    t = p.get_by_test_id
    shot(p, "home-empty")
    start(p, "day")
    t("day-add-name").wait_for()
    shot(p, "day-empty")
    t("day-add-name").fill("Lire 45 min")
    t("day-add-name").press("Enter")
    checkbox = p.get_by_role("checkbox", name="Terminer Lire")
    checkbox.check()
    t("day-add-name").fill("Appeler 15 min")
    t("day-add-task").click()
    p.reload()
    expect(checkbox).to_be_checked()
    shot(p, "day-ready")
    t("day-reuse").click()
    expect(checkbox).not_to_be_checked()
    t("space-home").click()
    t("forma-home-input").wait_for()
    shot(p, "home-one")
    start(p, "ledger")
    t("ledger-manual-amount").wait_for()
    shot(p, "spend-empty")
    t("ledger-budget").fill("250")
    t("ledger-budget").press("Enter")
    t("ledger-manual-amount").fill("12,90")
    t("ledger-manual-category").select_option("dining")
    p.get_by_role("button", name="Ajouter la dépense").click()
    check_text(t("ledger-net"), ("12,90",))
    shot(p, "spend-ready")
    t("space-home").click()
    check_text(p.locator(".fs-collection"), ("12,90", "237,10"))
    start(p, "project")
    p.locator('.fp-project-form input[name=task]').wait_for()
    shot(p, "project-empty")
    p.locator('.fp-project-form input[name=title]').fill("Sortie du film")
    p.locator('.fp-project-form input[name=task]').fill("Montage")
    p.locator('.fp-project-form input[name=days]').fill("3")
    p.locator(".fp-project-form .fp-project-cta[type=submit]").click()
    check_text(t("space-title"), ("Sortie du film",))
    p.get_by_role("button", name="Ajouter une tâche").click()
    p.locator('.fp-project-form input[name=task]').fill("Étalonnage")
    p.locator('.fp-project-form input[name=days]').fill("2")
    p.locator(".fp-project-parents input").first.check()
    p.locator(".fp-project-form .fp-project-cta[type=submit]").click()
    p.reload()
    check_text(p.locator(".fp-project"), ("Montage", "Étalonnage"))
    shot(p, "project-ready")
    t("space-home").click()
    start(p, "quotes")
    t("manual-quotes").wait_for()
    shot(p, "quote-manual")
    for i, row in enumerate([("Bureau Nord", "410", "3"), ("Presse Est", "295", "5")]):
        for key, value in zip(["name", "amount", "days"], row):
            t(f"quote-{key}-{i}").fill(value)
    p.get_by_label("Jours maximum").fill("4")
    t("manual-quotes").get_by_role("button", name="Comparer").click()
    check_text(p.locator(".fq-verdict"), ("Bureau Nord", "410", "3 j"))
    shot(p, "quote-ready")
    t("space-title").click()
    expect(p.get_by_role("tab")).to_have_count(4)
    shot(p, "switch")
    p.get_by_label("Nom de l’espace").fill("Tirage affiches")
    p.get_by_label("Nom de l’espace").press("Enter")
    check_text(t("space-title"), ("Tirage affiches",))
    t("space-more").click()
    shot(p, "menu")
    p.keyboard.press("Escape")
    t("space-home").click()
    p.reload()
    check_text(p.locator(".fs-collection"), ("Bureau Nord", "12,90", "Sortie du film", "Ma journée", "Tirage affiches"))
    expect(p.locator(".fs-card")).to_have_count(4)
    shot(p, "home")
    p.goto(URL)
    expect(p.locator(".fs-card")).to_have_count(4)
    p.get_by_test_id("space-more").click()
    p.get_by_test_id("toggle-theme").click()
    shot(p, "home-light")
    shot(p, "home-320", True)
    p.get_by_role("button", name="Ouvrir Tirage affiches").click()
    check_text(p.locator(".fq-verdict"), ("Bureau Nord", "410"))
    shot(p, "quote-320", True)
    # The verdict can be correct while the real comparison lives behind a
    # clipped header. Both offers must be readable without a nested scroll.
    rows = p.locator(".fq-row")
    expect(rows).to_have_count(2)
    for row in rows.all():
        assert row.evaluate("""element => {
          const box=element.getBoundingClientRect();
          const x=box.left+box.width/2;
          return box.height>0 && [box.top+3, box.bottom-3].every(y =>
            element.contains(document.elementFromPoint(x,y)));
        }"""), "Clipped quote: " + clean(row.inner_text())
    return "Four manual tools, real values on home, rename, two dates, two tasks, budget and four saved spaces"


def backup(p):
    t = p.get_by_test_id
    submit(p, *CASES["offres"][:2])
    t("quote-draft").click()
    t("quote-reply-text").fill("Rendez-vous au local après livraison.")
    p.keyboard.press("Escape")
    t("space-more").click()
    t("space-export").click()
    expect(p.get_by_role("menuitem", name=re.compile("lien de partage|Télécharger .openui"))).to_have_count(0)
    p.get_by_role("menuitem", name="Copier en Markdown").click()
    p.wait_for_function("() => navigator.clipboard.readText().then(x=>x.includes('Orbe'))")
    md = p.evaluate("navigator.clipboard.readText()")
    assert all(v not in md for v in ("Rendez-vous", "$quote", "sourceId", ".csv", "quoteBook")), md
    t("space-more").click()
    t("space-export").click()
    with p.expect_download() as save:
        t("save-backup").click()
    data = save.value.path().read_bytes()
    assert b"Rendez-vous" in data and b"rawText" not in data and b"csvRows" not in data
    t("space-home").click()
    t("space-more").click()
    with p.expect_file_chooser() as picker:
        t("restore-backup").click()
    picker.value.set_files(dict(name="copie.forma", mimeType="application/json", buffer=data))
    check_text(p.locator(".fq-verdict"), ORBE)
    t("quote-draft").click()
    expect(t("quote-reply-text")).to_have_value("Rendez-vous au local après livraison.")
    p.keyboard.press("Escape")
    t("space-home").click()
    expect(p.locator(".fs-card")).to_have_count(2)
    return "Markdown excludes draft, private backup restores a separate working copy"


def clarity(p):
    t = p.get_by_test_id
    submit(p, "Fais une aquarelle")
    expect(t("source-issue")).to_be_visible()
    expect(t("forma-home-input")).to_have_value("Fais une aquarelle")
    submit(p, "Planifie ma journée")
    t("day-add-name").wait_for()
    check_text(t("space-save-status"), ("Enregistré ici",))
    pill = p.locator(".forma-capsule-pill")
    expect(pill).to_have_accessible_name("Ajuster ma journée")
    pill.click()
    field = t("space-update")
    expect(field).to_be_focused()
    expect(p.get_by_role("button", name="Affiner", exact=True)).to_have_count(0)
    field.fill("Une consigne trop vague")
    field.press("Enter")
    expect(field).to_have_value("Une consigne trop vague")
    field.fill("Début à 10h30")
    field.press("Enter")
    t("impact-apply-btn").wait_for()
    expect(pill).to_be_visible()
    t("impact-apply-btn").click()
    t("space-home").click()
    submit(p, "Mes comptes du mois")
    t("ledger-manual-amount").wait_for()
    expect(pill).to_have_accessible_name("Mettre à jour")
    t("space-home").click()
    submit(p, "Mon projet")
    check_text(t("space-save-status"), ("Enregistré ici",))
    t("space-home").click()
    submit(p, "Comparer des devis")
    quote_form = t("manual-quotes")
    expect(quote_form).to_be_visible()
    expect(t("forma-home-input")).to_have_count(0)
    quote_form.get_by_role("button", name="Fermer").click()
    expect(t("forma-home-input")).to_have_value("")
    return "Unknown input retained, local edit without mode switch, four short prompts"


def small(p):
    t = p.get_by_test_id
    shot(p, "empty-320", True)
    assert t("forma-home-input").evaluate("el => el.scrollHeight <= el.clientHeight + 1"), "clipped hint"
    for kind, field in [("day", "day-add-name"), ("project", "space-title"), ("ledger", "ledger-manual-amount"), ("quotes", "manual-quotes")]:
        start(p, kind)
        t(field).wait_for()
        shot(p, "empty-" + kind + "-320", True)
        if kind != "quotes":
            t("space-home").click()
    return "Four manual starts at 320px"


def ai_settings(p):
    t = p.get_by_test_id
    expect(p.locator("html")).to_have_attribute("lang", "fr")
    entry = t("forma-home-input")
    entry.fill("Je veux classer mes notes de réunion")
    p.set_viewport_size(dict(width=320, height=610))
    choose_mode(p, live=False)
    dialog = connect_dialog(p)
    check_text(dialog, ("Clé API", "mémoire", "fournisseur"))
    expect(dialog.locator("code:visible")).to_have_count(0)
    assert dialog.evaluate("el=>el.scrollWidth <= el.clientWidth + 1"), "settings wider than panel"
    shot(p, "ai-settings-320")
    dialog.get_by_role("button", name="Annuler").click()
    expect(entry).to_have_value("Je veux classer mes notes de réunion")
    assert_mode(p, live=False)
    settings(p)("toggle-language").click()
    expect(p.locator("html")).to_have_attribute("lang", "en")
    assert_mode(p, live=False)
    en = connect_dialog(p, "en")
    check_text(en, ("API key", "memory"))
    en.get_by_role("button", name="Cancel").click()
    expect(entry).to_have_value("Je veux classer mes notes de réunion")
    return "French and English AI connection, close with prompt preserved, no outgoing writes"


def ai_available(p):
    # Fresh sessions are AI-first; the optional choice is still available from settings.
    assert_mode(p, live=True)
    dialog = connect_dialog(p)
    expect(dialog.locator("input:visible")).to_have_count(0)
    check_text(dialog, ("OpenUI Gateway", "Tu choisis les extraits"))
    expect(dialog.get_by_text("Déconnecter ma clé")).to_have_count(0)
    dialog.get_by_role("button", name="Sur cet appareil").click()
    expect(dialog).to_have_count(0)
    assert_mode(p, live=False)
    dialog = connect_dialog(p)
    expect(dialog.locator("input:visible")).to_have_count(0)
    check_text(dialog, ("OpenUI Gateway", "Sur cet appareil"))
    shot(p, "ai-available")
    dialog.get_by_role("button", name="Utiliser l’IA").click()
    expect(dialog).to_have_count(0)
    assert_mode(p, live=True)
    return "Available model needs no key; offline and AI choices are reversible and send nothing"


EXTRAS = {
    "ai-settings": ai_settings,
    "ai-available": ai_available,
    "manual-views": manual_views,
    "form-backup": form_backup,
    "drafts": drafts,
    "concurrent": concurrent_edits,
    "retry-private": retry_private,
    "tabs": tabs,
    "delete-denied": delete_denied,
    "late-file": late_file,
    "background": background,
    "next-day": next_day,
    "mixed": mixed,
    "tidy": tidy,
    "consent": consent,
    "add-offer": add_offer,
    "pending": pending,
    "storage": storage_failure,
    "clarity": clarity,
    "daily": do_daily,
    "backup": backup,
    "small": small,
    "deadline": deadline,
    "chrome": french_chrome,
    "follow": follow,
    "correct": correct,
    "calendar": calendar,
    "ledger": ledger,
    "evidence": evidence,
    "privacy": privacy,
}


def run(browser, name):
    context = browser.new_context(viewport=dict(width=1280, height=800), color_scheme="dark", timezone_id="Europe/Paris",
                                  locale="fr-FR", service_workers="block", permissions=["clipboard-read", "clipboard-write"])
    errors, writes = [], []

    def static(route):
        req = route.request
        u = urlparse(req.url)
        path = u.path.lstrip("/") or "index.html"
        if req.method != "GET" or not req.url.startswith(URL):
            writes.append(req.method + " " + path)
            return route.abort()
        if path in ASSETS:
            return route.continue_()
        if path == "api/live/status":
            return route.fulfill(json={"available": name in ("consent", "background", "retry-private", "ai-available"), "statelessProxy": True,
                                       "provider": "openui-gateway" if name in ("consent", "background", "retry-private", "ai-available") else "none",
                                       "model": "demo", "models": ["demo"]})
        return route.fulfill(status=404, json={})

    context.route("**/*", static)
    p = context.new_page()
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(3700)
    try:
        before = time.monotonic()
        p.goto(URL)
        p.get_by_test_id("forma-home-input").wait_for()
        ready_ms = round((time.monotonic() - before) * 1000)
        if name not in ("ai-settings", "ai-available", "consent", "background", "retry-private"):
            choose_mode(p, live=False)
        result = original(p, name) if name in CASES else EXTRAS[name](p)
        assert not errors, errors
        assert not writes, writes
        RESULT[name] = dict(ok=True, details=result, writes=writes, home_ms=ready_ms)
        print("PASS", name, str(result)[:135], flush=True)
    except Exception as exc:
        import traceback
        RESULT[name] = dict(ok=False, details=str(exc)[:360], writes=writes, errors=errors,
                            location=[f"{l.name} {l.lineno}" for l in traceback.extract_tb(exc.__traceback__) if l.filename == __file__])
        print("FAIL", name, RESULT[name], flush=True)
        p.screenshot(path=OUT / (name + "-failure.png"))
        (OUT / (name + "-failure.txt")).write_text(p.locator("body").inner_text())
    finally:
        context.close()


if __name__ == "__main__":
    assert "index.html" in ASSETS, "Run npm run build first"
    OUT.mkdir(exist_ok=True, parents=True)
    expect.set_options(timeout=3300)
    with serve_build() as URL, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-background-networking", "--disable-sync"])
        try:
            for test in sys.argv[1:] or [*CASES, *EXTRAS]:
                run(browser, test)
        finally:
            browser.close()
    report = {"build": sorted(k for k in ASSETS if k.startswith("assets/index-")), "results": RESULT}
    (OUT / "utility.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(sum(r["ok"] for r in RESULT.values()), "/", len(RESULT), "passed")
    sys.exit(0 if all(r["ok"] for r in RESULT.values()) else 1)
