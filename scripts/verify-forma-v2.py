#!/usr/bin/env python3
"""Exercise the actual Forma UI with synthetic data, loopback only, in Chrome."""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import tempfile
from threading import Thread
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


class Listener(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


@contextmanager
def serve():
    dist = Path(os.environ["FORMA_V2_DIST"]).resolve()
    assert (dist / "index.html").is_file()
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Listener, directory=str(dist))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


PROMPT = ("On est huit, deux tables de quatre. Participants : Inès, Sami, Léa, Tao, Maé, Lou, Nino et Zoé. "
          "Inès et Sami veulent être ensemble. Léa et Nino doivent être séparés. Aide-moi à placer les gens.")
SHOT_DIR = os.environ.get("FORMA_V2_SHOTS")


def shot(page, name):
    if SHOT_DIR:
        page.screenshot(path=str(Path(SHOT_DIR) / (name + ".png")), animations="disabled")


def create(page, request):
    field = page.get_by_test_id("forma-home-input")
    expect(field).to_be_visible()
    field.fill(request)
    page.evaluate("window.__start = performance.now()")
    field.press("Enter")


def home(page, url, theme):
    page.goto(url)
    page.evaluate("theme => { localStorage.setItem('forma-theme',theme) }", theme)
    page.reload()


def assert_frame(page):
    state = page.evaluate("""
      () => {
        const doc=document.documentElement;
        const main=document.querySelector('main');
        const viewport=document.querySelector('.forma-arrive-stage');
        return {width: doc.clientWidth, scroll: doc.scrollWidth,
          x: window.scrollX, inner: main?.scrollLeft || 0, stageX: viewport?.scrollLeft || 0,
          stageOverflow: viewport ? viewport.scrollWidth - viewport.clientWidth : 0,
          missing: main ? Math.max(0, -main.getBoundingClientRect().left) : 0};
      }
    """)
    assert state["scroll"] <= state["width"] + 1 and state["stageOverflow"] <= 1, state
    assert not (state["x"] or state["inner"] or state["stageX"] or state["missing"]), state
    return state


def edit(page, name, request):
    page.get_by_role("button", name=name, exact=True).click()
    field = page.get_by_test_id("space-update")
    expect(field).to_be_focused()
    field.fill(request)
    field.press("Enter")


def assignment(page, url, results):
    home(page, url, "dark")
    heading = page.get_by_role("heading", level=1)
    expect(heading).to_have_text("Quel outil veux-tu créer ?")
    expect(page.get_by_test_id("show-examples")).to_be_visible()
    assert_frame(page)
    shot(page, "01-accueil-sombre")
    create(page, PROMPT)
    suggest = page.get_by_test_id("assignment-suggest")
    expect(suggest).to_be_enabled()
    first_use = page.evaluate("Math.round(performance.now()-window.__start)")
    suggest.click()
    apply = page.get_by_test_id("assignment-apply")
    expect(apply).to_be_visible()
    apply.click()
    board = page.get_by_test_id("assignment-board")
    for group in ("Table 1", "Table 2"):
        expect(board.get_by_role("region", name=group).get_by_test_id("assignment-person")).to_have_count(4)

    def person(name):
        return board.get_by_role("button", exact=True, name=name)

    person("Léa").click()
    person("Lou").click()
    expect(page.get_by_test_id("assignment-conflict")).to_contain_text("Léa et Nino")
    expect(apply).to_have_count(0)
    person("Nino").click()
    expect(apply).to_be_visible()
    apply.click()
    expect(board.get_by_role("region", name="Table 2").get_by_role("button", name="Léa", exact=True)).to_be_visible()
    expect(board.get_by_role("region", name="Table 1").get_by_role("button", name="Nino", exact=True)).to_be_visible()
    page.emulate_media(reduced_motion="no-preference")
    trigger = page.get_by_role("button", name="Modifier la répartition", exact=True)
    trigger.click()
    draft = page.get_by_test_id("space-update")
    expect(draft).to_be_focused()
    draft.fill("Brouillon de test")
    draft.press("Escape")
    expect(trigger).to_be_focused()
    trigger.click()
    expect(draft).to_have_value("Brouillon de test")
    draft.fill("Ajoute le choix du menu pour chaque personne.")
    draft.press("Enter")
    assert_frame(page)
    field = board.get_by_role("textbox", name="Menu : Inès")
    expect(field).to_be_visible()
    for name in ("Inès", "Sami"):
        target = board.get_by_role("textbox", name="Menu : " + name)
        target.fill("végétarien")
        target.press("Enter")
    expect(page.get_by_test_id("assignment-count")).to_contain_text("2 végétarien · 6 à confirmer")
    shot(page, "02-repartition-encre")
    # Flush on leaving, then deepen the reload assertion beyond visible labels.
    page.wait_for_function("""() => (localStorage.getItem('forma-workspaces-v1') || '').includes('végétarien')""")
    ink = board.locator("xpath=ancestor::*[@data-ink][1]").get_attribute("data-ink")
    page.reload()
    expect(board.get_by_role("textbox", name="Menu : Inès")).to_have_value("végétarien")
    expect(board.get_by_role("region", name="Table 2").get_by_role("button", name="Léa", exact=True)).to_be_visible()
    assert board.locator("xpath=ancestor::*[@data-ink][1]").get_attribute("data-ink") == ink
    results["assignment"] = {"first_control_ms": first_use, "ink": ink, "conflict_rejected": True, "reopen_values_and_places": True}


def feature(name, lon, lat):
    return {"type": "Feature", "properties": {"name": name, "precision": "exact"},
            "geometry": {"type": "Point", "coordinates": [lon, lat]}}


def map_case(page, url, results):
    home(page, url, "light")
    create(page, "Situe Alpha et Beta sur une carte")
    board = page.get_by_test_id("place-board")
    expect(board).to_be_visible()
    expect(page.get_by_test_id("place-map")).to_have_count(0)
    expect(board.get_by_text("Temps de trajet inconnu.", exact=False)).to_be_visible()
    boundary = {"type": "Feature", "properties": {"name": "Secteur fictif"},
                "geometry": {"type": "Polygon", "coordinates": [[[1.9, 43.9], [3.1, 44.0], [3.2, 45.2], [2.4, 45.1], [1.9, 43.9]]]}}
    geo = {"type": "FeatureCollection", "features": [boundary, feature("Alpha", 2, 44), feature("Beta", 3, 45), feature("Beta", 4, 45.1)]}
    payload = {"name": "lieux-fictifs.geojson", "mimeType": "application/geo+json", "buffer": json.dumps(geo).encode("utf-8")}
    page.get_by_test_id("place-source").set_input_files(payload)
    expect(page.get_by_test_id("place-map")).to_be_visible()
    expect(page.get_by_test_id("place-pin")).to_have_count(1)
    expect(board.locator('[data-location-status="ambiguous"]')).to_have_count(1)
    board.locator('[data-location-status="ambiguous"] button[aria-pressed]').click()
    choix = board.get_by_label("Choisir le point du fichier")
    choix.select_option(index=1)
    expect(page.get_by_test_id("place-pin")).to_have_count(2)
    viewport = board.get_by_role("region", name="Carte hors ligne, flèches pour naviguer")
    board.get_by_role("button", name="Zoomer", exact=True).click()
    expect(viewport).to_have_attribute("data-zoom", "2")

    page.wait_for_function("""() => {
      const area = document.querySelector('.geo-viewport[data-zoom="2"]');
      const pin = area?.querySelector('[data-testid="place-pin"][aria-pressed="true"]');
      if (!area || !pin || area.querySelector('.geo-layer')?.getBoundingClientRect().width <= area.clientWidth) return false;
      const view = area.getBoundingClientRect(), selected = pin.getBoundingClientRect();
      return selected.left >= view.left && selected.right <= view.right &&
        selected.top >= view.top && selected.bottom <= view.bottom;
    }""", timeout=2500)
    before = viewport.get_attribute("data-pan-x")
    viewport.focus()
    viewport.press("ArrowLeft" if int(before or "0") > 0 else "ArrowRight")
    expect(viewport).not_to_have_attribute("data-pan-x", before)
    assert_frame(page)
    board.get_by_role("button", name="Tout cadrer", exact=True).click()
    expect(viewport).to_have_attribute("data-zoom", "1")
    page.get_by_test_id("place-pin").first.click()
    expect(board.locator('[data-place-id="p1"]')).to_have_attribute("data-selected", "true")
    shot(page, "03-carte-sourcee")
    board.get_by_role("button", name="Corriger ce lieu").click()
    name = board.get_by_label("Adresse ou nom")
    name.fill("Gamma")
    name.press("Enter")
    expect(board.locator('[data-place-id="p1"]')).to_have_attribute("data-location-status", "unknown")
    page.wait_for_function("""() => (localStorage.getItem('forma-workspaces-v1') || '').includes('Gamma')""")
    assert_frame(page)
    page.reload()
    expect(board.locator('[data-place-id="p1"]')).to_contain_text("Gamma")
    expect(page.get_by_test_id("place-pin")).to_have_count(0)
    expect(board.get_by_text("Temps de trajet inconnu.", exact=False)).to_be_visible()
    results["map"] = {"unknown_before_source": True, "ambiguous_not_guessed": True, "edit_invalidates_pin": True,
                      "reload_keeps_address_without_inventing_pin": True}


def money_case(page, url, results):
    home(page, url, "dark")
    create(page, "Audit my recurring subscriptions: €500 per month, cap €380")
    cut = page.get_by_role("button", name="Try a 20% reduction", exact=True)
    expect(cut).to_be_visible()
    expect(page.get_by_text("Simulation only", exact=True)).to_be_visible()
    cut.click()
    expect(page.get_by_text("€400", exact=True)).to_be_visible()
    expect(page.get_by_text("€20", exact=True)).to_be_visible()
    expect(page.get_by_text("Still to cut", exact=True)).to_be_visible()
    example = page.get_by_role("slider", name="Work tools", exact=True)
    expect(example).not_to_be_visible()
    assert_frame(page)
    page.get_by_text("Model a single category · example shares", exact=True).click()
    expect(example).to_be_visible()
    assert_frame(page)
    example.focus()
    example.press("End")
    expect(example).to_have_value("100")
    assert_frame(page)
    example.press("Home")
    expect(example).to_have_value("0")
    assert_frame(page)
    page.get_by_text("Model a single category · example shares", exact=True).click()
    expect(example).not_to_be_visible()
    assert_frame(page)
    page.mouse.move(350, 380)
    page.mouse.wheel(480, 0)
    page.wait_for_timeout(120)
    assert_frame(page)
    shot(page, "04-abonnements-sombre")
    expect(page.get_by_test_id("space-home")).to_have_count(1)
    results["subscription"] = {"starting_eur": 500, "after_cut_eur": 400, "cap_eur": 380, "remaining_eur": 20}


def no_fake(page, url, results):
    home(page, url, "dark")
    create(page, "Compose a microtonal score for an ensemble in eleven-tone equal temperament")
    expect(page.get_by_test_id("source-issue")).to_be_visible()
    expect(page.get_by_test_id("forma-home-input")).to_have_value("Compose a microtonal score for an ensemble in eleven-tone equal temperament")
    results["unsupported"] = True


def run():
    results = {}
    blocked = []
    errors = []
    with serve() as url, sync_playwright() as pw, tempfile.TemporaryDirectory(prefix="agy-bench-", dir="/tmp") as profile:
        context = pw.chromium.launch_persistent_context(profile, channel="chrome", headless=True,
            locale="fr-FR", viewport={"width": 390, "height": 844}, reduced_motion="reduce",
            args=["--disable-background-networking", "--disable-sync", "--no-first-run"])
        try:
            origin = urlparse(url).netloc

            def intercept(route):
                parsed = urlparse(route.request.url)
                if parsed.netloc == origin:
                    if parsed.path.startswith("/api/"):
                        route.fulfill(status=404, content_type="application/json", body="{}")
                    else:
                        route.continue_()
                else:
                    blocked.append(parsed.netloc)
                    route.abort()

            context.route("**/*", intercept)
            for name, width, test in (("assignment", 390, assignment), ("map", 1024, map_case), ("subscription", 1440, money_case), ("unknown", 320, no_fake)):
                page = context.new_page()
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.set_viewport_size({"width": width, "height": 844})
                try:
                    page.goto(url)
                    page.evaluate("() => { localStorage.clear(); sessionStorage.clear(); }")
                    test(page, url, results)
                except Exception:
                    shot(page, "failure-" + name)
                    raise
                finally:
                    page.close()
            assert not errors, errors
            assert not blocked, blocked
            results["external_requests"] = len(blocked)
            print(json.dumps(results, ensure_ascii=False))
        finally:
            context.close()


if __name__ == "__main__":
    run()
