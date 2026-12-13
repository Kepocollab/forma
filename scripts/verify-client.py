#!/usr/bin/env python3
"""Verify the official build in Chrome: local interpretation and a controlled stream.

No model calls, no preloaded workspaces, no external browser traffic. The exact
public-form prompt from the client audit is typed into the actual application.
"""
import json
import os
import re
import statistics
import tempfile
import time
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

OUT = Path(os.environ["FORMA_CLIENT_PROOF"]).resolve()
DIST = Path(os.environ.get("FORMA_CLIENT_DIST", "dist")).resolve()
OUT.mkdir(parents=True, exist_ok=True)
EXHIBIT = "Crée-moi un espace interactif en français pour préparer « Nuit des Encres », une petite exposition fictive. Je veux un vrai atelier que je peux rouvrir et continuer à modifier, pas une page de conseils, un dashboard générique ou une checklist.\n\nFais tenir l’essentiel dans trois vues liées :\n\n1. Salle. Dessine un plan vu du dessus d’une salle de 8 × 6 m, avec l’entrée au sud, deux murs d’exposition, une table centrale et un coin projection. Donne-moi six œuvres fictives sous forme de cartes. Je veux pouvoir les prendre et les déposer sur le plan, les replacer, puis voir le nom et le format en sélectionnant une œuvre. Signale les chevauchements sans déplacer mes œuvres à ma place. Prévois aussi une façon de les déplacer au clavier.\n\n2. Budget. J’ai 900 € : tirages 280 €, cadres 180 €, éclairage 140 €, signalétique 70 €, transport 90 €. Affiche ce qui est prévu et ce qu’il me reste. Je veux pouvoir modifier un montant et déplacer une dépense entre « Prévu » et « Payé ». Le reste disponible doit se mettre à jour quand je change un montant, mais ne doit pas changer juste parce que je déplace la dépense vers « Payé ».\n\n3. Installation. Il reste 7 jours. Fais une barre verticale que je peux tirer vers le haut ou vers le bas pour ajouter ou retirer des jours. Sous la barre, montre trois jalons : réception des tirages à J−4, accrochage à J−2, ouverture à J0. Si je réduis à 3 jours, signale que la réception aurait déjà dû se faire, sans déplacer le jalon tout seul.\n\nQuand je place une œuvre, mets à jour le compteur des œuvres accrochées. Je veux pouvoir annuler mon dernier geste et retrouver mes modifications en rouvrant l’espace. Ne remplace pas le déplacement par un slider et ne mets pas de courbe juste pour décorer.\n\nVisuellement, je veux un atelier d’exposition : fond papier chaud, accents d’encre bleue et ambre, un plan qui prend de la place et peu de texte. Toutes les données sont fictives. N’ajoute ni recommandations ni informations externes."
PARTIAL = "Prépare mon classement de dépenses fictives. Budget 100 € : Bois 40 €. Déplace les dépenses du prévu au payé."

TESTS = [
    ("Arrange 4 crates in a 3.8 by 2.5 m workshop, north door. Each crate measures 60 x 40 cm.", "spatial-board"),
    ("Place 3 boîtes de 40 × 20 cm sur une étagère de 2 m × 50 cm.", "spatial-board"),
    ("Budget £650: Materials £120.50, Labour £180. Move from Planned to Paid.", "envelope-board"),
    ("Budget de 1 200 € : Papier 70,50 €, Livraison 40 € ; déplacer du prévu au payé.", "envelope-board"),
    ("Fais-moi un jeu de cartes de révision : énergie = energy ; moule = mould.", "review-deck"),
    ("Flashcards: rouge = red; ciel = sky; nuit = night", "review-deck"),
    ("Annoter une photo et déplacer les repères", "markup-board"),
    ("Drag a vertical graph to adjust 9 days; arrival D-3, performance D0.", "day-measure"),
    ("Place Paris et Londres sur une carte interactive.", "place-board"),
]

REQUESTS = []
# Chromium reports fetch cancellation when readSseStream stops after a
# deliberate error frame. Keep those closures separate from network failures.
SENT_FAILURES = set()
EXPECTED_CLOSES = []
MOCK = False


class Server(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def json(self, data, status=200):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def do_GET(self):
        path = urlparse(self.path).path
        if path in {"/api/live", "/api/live/status"}:
            self.json({"available": MOCK, "provider": "openui-gateway", "model": "test-local", "models": ["test-local"], "source": "env", "statelessProxy": True})
        elif path.startswith("/api/"):
            self.json({}, 404)
        else:
            super().do_GET()

    def do_POST(self):
        if self.path != "/api/live" or not MOCK:
            self.json({}, 404)
            return
        req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
        REQUESTS.append(req.get("prompt", ""))
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        prefix = b""
        error = b'data: {"error":{"type":"stream_error","message":"Synthetic service refused this request."}}\n\n'
        if req.get("prompt") == PARTIAL:
            response = ('root = Surface([sort])\n$moves = "{}"\n'
                        'sort = EnvelopeBoard("Budget", [{id: "wood", label: "Bois", amount: 40, group: "Prévu"}], ["Prévu", "Payé"], "€", $moves, "fr", 100)\n')
            prefix = ("data: "+json.dumps({"delta": response})+"\n\n").encode()
        ticket = str(len(REQUESTS))
        self.send_header("X-Forma-Failure-Fixture", ticket)
        self.send_header("Content-Length", str(len(prefix) + len(error)))
        self.end_headers()
        if prefix:
            self.wfile.write(prefix)
            self.wfile.flush()
        # A controlled local failure, without hidden fixtures for the core journey.
        time.sleep(1.0)
        self.wfile.write(error)
        self.wfile.flush()
        SENT_FAILURES.add(ticket)


class ProofServer(ThreadingHTTPServer):
    # Chrome eagerly loads fonts, CSS and modulepreloads in each fresh profile.
    request_queue_size = 64


@contextmanager
def serve():
    assert (DIST / "index.html").is_file()
    with ProofServer(("127.0.0.1", 0), partial(Server, directory=str(DIST))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


def shot(page, name):
    page.screenshot(path=str(OUT / (name + ".png")), animations="disabled")


def width_ok(page):
    return page.evaluate("""() => {
      const d = document.documentElement, s = document.querySelector('.forma-arrive-stage');
      return d.scrollWidth <= d.clientWidth && (!s || s.scrollWidth <= s.clientWidth + 1);
    }""")


def home(page):
    page.get_by_test_id("space-home").click()
    expect(page.get_by_test_id("forma-home-input")).to_be_visible()


def submit(page, text):
    field = page.get_by_test_id("forma-home-input")
    field.fill(text)
    with measure_submit(page):
        field.press("Enter")


@contextmanager
def measure_submit(page):
    page.evaluate("""() => {
      window.__formaBenchStart=performance.now();
      window.__formaUsefulAt=null;
      window.__formaBenchClock?.disconnect();
      window.__formaBenchClock=new MutationObserver(() => {
        if (document.querySelector('[data-testid="spatial-item-object-1"], [data-testid="spatial-floor"], [data-testid="envelope-board"], [data-testid="day-measure"]')) {
          window.__formaUsefulAt ??= performance.now()-window.__formaBenchStart;
          window.__formaBenchClock.disconnect();
        }
      });
      window.__formaBenchClock.observe(document.body,{childList:true,subtree:true});
    }""")
    yield


def choose_offline(page):
    choose_mode(page, live=False)
    expect(page.get_by_test_id("forma-home-canvas")).to_contain_text(re.compile("hors ligne|offline", re.I))


def choose_mode(page, *, live):
    trigger = page.get_by_test_id("space-more")
    trigger.click()
    toggle = page.get_by_test_id("forma-offline-setting")
    in_live = re.compile(r"Travailler hors ligne|Work offline")
    in_local = re.compile(r"Reprendre avec l’IA|Resume with AI")
    expect(toggle).to_have_text(re.compile(f"{in_live.pattern}|{in_local.pattern}"))
    if bool(in_live.search(toggle.inner_text())) == live:
        page.keyboard.press("Escape")
    else:
        toggle.click()
        trigger.click()
        expect(toggle).to_have_text(in_live if live else in_local)
        page.keyboard.press("Escape")


def testid(page, term):
    return page.get_by_test_id(term)


def configure(page, url, lang="fr", theme="dark"):
    # A fresh origin in a separate headless browser profile, not the user's saved sessions.
    expected_origin = url.rstrip("/")
    page.add_init_script("""(() => {
      const {origin, language, theme} = """ + json.dumps({
        "origin": expected_origin, "language": lang, "theme": theme,
    }) + """;
      if (location.origin !== origin || window !== window.top) return;
      if (!localStorage.getItem('forma-language')) localStorage.setItem('forma-language', language);
      if (!localStorage.getItem('forma-theme')) localStorage.setItem('forma-theme', theme);
    })();""")
    page.goto(url, wait_until="load")
    expect(page.locator("html")).to_have_attribute("data-theme", theme)
    expect(testid(page, "forma-home-input")).to_be_visible()
    page.wait_for_function("""() => {
      const root = getComputedStyle(document.documentElement);
      return [...document.styleSheets].some(sheet => sheet.href &&
        new URL(sheet.href).origin === location.origin && sheet.cssRules.length > 0) &&
        ['--forma-graphite', '--forma-ink', '--forma-rule', '--ink-amber', '--ink-iris', '--ink-steel', '--ink-teal']
          .every(token => root.getPropertyValue(token).trim().length > 0);
    }""", timeout=5000)
    faces = page.evaluate("""async () => {
      const families = ['Geist Variable', 'Plus Jakarta Sans Variable'];
      return await Promise.race([
        Promise.all(families.map(async family => {
          const found = await document.fonts.load('600 16px "' + family + '"', 'Atelier 123');
          return found.some(face => face.status === 'loaded' && face.family.includes(family));
        })),
        new Promise(resolve => setTimeout(() => resolve([]), 5000))
      ]);
    }""")
    assert faces == [True, True], ("missing local font faces", faces)


def watch_local(page, url, label, *, errors, console_errors, request_failures):
    origin = urlparse(url).netloc
    fixtures = {}
    page.on("pageerror", lambda e: errors.append({"configuration": label, "detail": str(e)}))

    def failed(request):
        address = urlparse(request.url)
        ticket = fixtures.pop(request, None)
        if ticket in SENT_FAILURES and request.failure == "net::ERR_ABORTED" and ticket not in EXPECTED_CLOSES:
            EXPECTED_CLOSES.append(ticket)
            return
        if address.netloc == origin:
            request_failures.append({"configuration": label, "path": address.path,
                                     "kind": request.resource_type, "detail": request.failure})

    def response(received):
        address = urlparse(received.url)
        if (MOCK and address.hostname == "127.0.0.1" and address.netloc == origin and address.path == "/api/live"
                and received.request.method == "POST" and received.status == 200):
            ticket = received.headers.get("x-forma-failure-fixture")
            if ticket:
                fixtures[received.request] = ticket
        if address.netloc == origin and received.status >= 400:
            request_failures.append({"configuration": label, "path": address.path,
                                     "kind": received.request.resource_type, "status": received.status})

    def console(message):
        if message.type == "error":
            console_errors.append({"configuration": label, "detail": message.text,
                                   "path": urlparse(message.location.get("url", "")).path,
                                   "line": message.location.get("lineNumber")})

    page.on("requestfailed", failed)
    page.on("response", response)
    page.on("console", console)


def grid_check(page, stats, name, f):
    try:
        stats[name] = {"ok": True, **(f() or {})}
    except Exception as e:
        stats[name] = {"ok": False, "reason": str(e).splitlines()[:8]}
        shot(page, "echec-" + name)


def dollars(locator, value):
    expect(locator).to_contain_text(re.compile(rf"(?<!\d){value}(?!\d)"))


def money(page):
    t = lambda key: testid(page, key)
    budget = t("envelope-board")
    remaining = t("envelope-remaining")
    dollars(remaining, 140)
    frames = budget.get_by_test_id(re.compile("^envelope-entry-")).filter(has_text=re.compile("cadres", re.I))
    frames.first.click()
    paid = budget.get_by_role("button", name=re.compile("Déplacer dans Payé|Placer ici"))
    paid.first.click()
    dollars(remaining, 140)
    field = budget.locator(".fm-envelope-lane").filter(has_text="Payé").get_by_role("textbox",name=re.compile("Cadres", re.I))
    expect(field).to_have_value("180")
    field.fill("200")
    field.press("Enter")
    dollars(remaining, 120)
    shot(page, "02-budget-apres-correction")
    undo = t("envelope-undo")
    if not undo.count():
        undo = t("space-undo")
    undo.first.click()
    dollars(remaining, 140)
    return {"stable_after_move": 140, "edited": 120, "undone": 140}


def time_check(page, reduced=False):
    meter = testid(page, "day-measure")
    slider = meter.get_by_role("slider")
    expect(meter).to_have_attribute("data-measure-days", "7")
    # Sample actual frame intervals during a real keyboard interaction.
    if not reduced:
        slider.focus()
        page.evaluate("""() => {
          window.__frameProbe=new Promise(resolve=>{
            const frames=[];let last=performance.now();
            function tick(now){frames.push(now-last);last=now;
              if(frames.length<24)requestAnimationFrame(tick);else resolve(frames.slice(1));}
            requestAnimationFrame(tick);
          });
        }""")
    for _ in range(4):
        slider.press("ArrowDown")
    expect(meter).to_have_attribute("data-measure-days", "3")
    alert = testid(page, "day-impact")
    expect(alert).to_have_attribute("data-late","1")
    shot(page, "03-jalon-a-trois-jours")
    milestone = meter.get_by_role("checkbox", name=re.compile("réception", re.I))
    if not milestone.count():
        milestone = testid(page, re.compile("milestone-.*reception"))
    if milestone.count():
        milestone.first.click()
    expect(alert).to_have_attribute("data-late","0")
    milestone.first.click()  # restore the overdue state for the home-resume step
    expect(alert).to_have_attribute("data-late","1")
    frames = page.evaluate("window.__frameProbe || []")
    return {"days_after_keypress":3, "median_frame_ms":round(statistics.median(frames),2) if frames else None,
            "worst_frame_ms":round(max(frames),2) if frames else None,
            "frames_above_34ms":len([x for x in frames if x>34]),"keyboard_frames":len(frames)}


def exercise_small(page, choice):
    name, kind = choice
    submit(page, name)
    tool = testid(page, kind)
    expect(tool).to_be_visible(timeout=5000)
    if kind == "spatial-board":
        gesture = "déplacement clavier, nombre exact des objets"
        expect(testid(page,"spatial-floor")).to_be_visible()
        objects=tool.locator('[data-kind=object][data-testid^="spatial-item-"]')
        expect(objects).to_have_count(4 if "crates" in name else 3)
        item=objects.first
        before=float(item.get_attribute("data-x"))
        item.press("ArrowRight")
        assert float(item.get_attribute("data-x"))>before
        expect(item).to_have_attribute("data-confirmed","true")
    elif kind == "envelope-board":
        gesture = "changement de catégorie et solde constant"
        remaining=testid(page,"envelope-remaining")
        expect(remaining).to_be_visible()
        n = r"349[,.]50|1[\u202f\xa0 ]?089[,.]50"
        expect(remaining).to_contain_text(re.compile(n))
        tool.get_by_test_id(re.compile("^envelope-entry-")).first.click()
        tool.get_by_role("button",name=re.compile("Déplacer dans Payé|Move into Paid",re.I)).click()
        expect(remaining).to_contain_text(re.compile(n))
    elif kind == "review-deck":
        gesture = "carte retournée, réponse attendue"
        btn = tool.get_by_role("button",name=re.compile("^Retourner$|^Flip$"))
        expect(btn).to_have_accessible_description(re.compile("^(énergie|rouge)$", re.I))
        btn.click()
        expect(btn).to_have_attribute("data-back","true")
        expect(btn).to_have_accessible_description(re.compile("^(energy|red)$", re.I))
        face = btn.locator('[data-face="answer"][aria-hidden="false"]')
        expect(face).to_be_visible()
        expect(face).to_have_text(re.compile("^(energy|red)$",re.I))
    elif kind == "day-measure":
        gesture = "9 → 8 jours au clavier"
        expect(tool).to_have_attribute("data-measure-days", "9")
        tool.get_by_role("slider").press("ArrowDown")
        expect(tool).to_have_attribute("data-measure-days", "8")
    elif kind == "place-board":
        gesture = "zoom ×2, deux villes et source visible"
        expect(tool.locator(".geo-atlas-credit")).to_be_visible()
        expect(tool.locator(".geo-atlas-credit")).to_contain_text("Natural Earth")
        assert testid(page,"place-pin").count() == 2
        tool.get_by_role("button",name=re.compile("^Zoomer$|^Zoom in$")).click()
        expect(tool.locator("[data-zoom]")).to_have_attribute("data-zoom","2")
    else:
        gesture = "image chargée et repère déplaçable"
        tool.locator('input[type="file"]').set_input_files({
          "name":"atelier-fictif.png","mimeType":"image/png",
          "buffer":bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63606060000000040001f61738550000000049454e44ae426082")})
        expect(tool.locator("img")).to_be_visible()
        tool.get_by_role("button",name=re.compile("Poser un repère|Place a mark")).click()
        pin=tool.locator(".fm-image-pin")
        expect(pin).to_have_count(1)
        before=pin.evaluate("el => el.style.left")
        pin.press("ArrowRight")
        assert pin.evaluate("el => el.style.left") != before
    assert width_ok(page), "horizontal overflow"
    return {"component":kind, "prompt":name, "gesture":gesture}


def failure(page, lang):
    text = ("Épreuve d’erreur contrôlée sur une demande avec plusieurs lignes."
            "\n"
            "Je veux pouvoir relire exactement cette demande et la modifier, sans retrouver une interface factice. "
            "Il ne faut pas transformer les mots qui suivent en un plan de test préfabriqué.")
    assert MOCK and urlparse(page.url).hostname == "127.0.0.1", "requires the isolated local mock"
    choose_mode(page, live=True)
    prior = len(REQUESTS)
    submit(page,text)
    wait = testid(page,"forma-generation-blueprint")
    expect(wait).to_be_visible()
    details = wait.get_by_test_id("request-details").get_by_role("button")
    expect(details).to_be_visible()
    details.click()
    expect(wait).to_contain_text("une interface factice")
    expect(testid(page,"retry-generation")).to_be_visible()
    assert REQUESTS[prior:] == [text], "a single dispatch to the local failure fixture was expected"
    expect(testid(page,"run-recovery")).to_have_count(1)
    expect(page.get_by_text("La génération IA s’est interrompue.",exact=True)).to_have_count(0)
    assert testid(page,"spatial-board").count() == 0
    shot(page,"06-erreur")
    page.get_by_role("button", name="Modifier la demande" if lang=="fr" else "Edit request").click()
    expect(testid(page,"retry-prompt")).to_have_value(text)
    expect(testid(page,"retry-prompt")).to_be_focused()
    expect(testid(page,"forma-home-input")).to_have_count(0)
    testid(page,"retry-prompt").press("Escape")
    expect(page.get_by_role("button", name="Modifier la demande" if lang=="fr" else "Edit request")).to_be_focused()
    return {"can_recover_original_prompt":True,"editor_focus_restored":True}


def spatial(page):
    t = lambda key: testid(page, key)
    plan = t("spatial-board")
    floor = t("spatial-floor")
    expect(plan).to_be_visible(timeout=5000)
    expect(floor).to_be_visible()
    expect(t("spatial-count")).to_contain_text(re.compile(r"0\s*(/|sur)\s*6"))
    expect(plan.get_by_text(re.compile("sud", re.I)).first).to_be_visible()
    assert width_ok(page)
    shot(page,"01-expo-plan")
    items = plan.locator('[data-kind="object"][data-testid^="spatial-item-"]')
    expect(items).to_have_count(6)
    # Select each of two catalogue items and supply explicit dimensions.
    # This is not a geometry claim about the example with unknown sizes.
    keys = [items.nth(i).get_attribute("data-testid") for i in range(2)]
    assert len(set(keys))==2
    for key in keys:
        item = t(key).first
        item.click()
        plan.get_by_label(re.compile("Largeur")).fill("1")
        plan.get_by_label(re.compile("Largeur")).press("Enter")
        plan.get_by_label(re.compile("Profondeur")).fill("1")
        plan.get_by_label(re.compile("Profondeur")).press("Enter")
        item.press("Enter")
    # Use a real pointer drag on a measured object to make the collision.
    a,b = (t(k).bounding_box() for k in keys)
    page.mouse.move(b["x"]+b["width"]/2,b["y"]+b["height"]/2)
    page.mouse.down()
    page.mouse.move(a["x"]+a["width"]/2,a["y"]+a["height"]/2,steps=8)
    page.mouse.up()
    expect(t("spatial-count")).to_contain_text(re.compile(r"2\s*(/|sur)\s*6"))
    expect(t("spatial-conflicts")).not_to_have_attribute("data-conflicts", "0")
    shot(page,"01b-chevauchement")
    for _ in range(14):
        t(keys[1]).first.press("ArrowRight")
    expect(t("spatial-conflicts")).to_have_attribute("data-conflicts","0")
    # Linking keeps both instances but turns their move into one reversible action.
    prev=[float(t(k).get_attribute("data-x")) for k in keys]
    t("spatial-pair").click()
    t(keys[0]).click()
    expect(t("spatial-pair")).to_contain_text("Délier")
    t(keys[1]).press("ArrowRight")
    moved=[float(t(k).get_attribute("data-x")) for k in keys]
    assert all(0.06 < x-y < 0.14 for x,y in zip(moved,prev)), (prev,moved)
    t("spatial-undo").click()
    assert [float(t(k).get_attribute("data-x")) for k in keys] == prev
    dollars(t("envelope-remaining"),140)
    assert width_ok(page)
    return {"works":6, "placed":2, "overlap_with_explicit_dimensions":True, "cleared_by_keyboard":True, "linked_move_and_undo":True,
            "first_instrument_ms":page.evaluate("Math.round(window.__formaUsefulAt || 0)")}


def resume(page):
    t = lambda key: testid(page,key)
    frame = t("day-measure").locator("xpath=ancestor::div[contains(@class,'forma-tool-block')][1]")
    frame.get_by_test_id("instrument-pin").click()
    home(page)
    cards = t(re.compile("^forma-home-recent-"))
    expect(cards.first).to_be_visible()
    expect(cards.first).to_contain_text(re.compile("réception.*retard", re.I))
    shot(page,"04-atelier-reprise")
    plot = t("home-day-plot")
    expect(plot).to_be_visible()
    plot.press("ArrowUp")
    expect(plot).to_have_value("4")
    cards.first.click()
    expect(t("day-measure")).to_have_attribute("data-measure-days","4")
    page.wait_for_function('document.querySelector("[data-measure-days]")?.getBoundingClientRect().top < innerHeight')
    page.reload()
    expect(t("spatial-board")).to_be_visible()
    expect(t("day-measure")).to_have_attribute("data-measure-days", "4")
    dollars(t("envelope-remaining"), 140)
    return {"active_after_reload":True,"has_living_control":True}



def after_partial_failure(page):
    assert MOCK and urlparse(page.url).hostname == "127.0.0.1", "requires the isolated local mock"
    choose_mode(page, live=True)
    prior = len(REQUESTS)
    submit(page,PARTIAL)
    t = lambda key: testid(page,key)
    expect(t("envelope-board")).to_be_visible(timeout=5000)
    expect(t("retry-generation")).to_be_visible(timeout=7000)
    assert REQUESTS[prior:] == [PARTIAL], "a single dispatch to the local partial fixture was expected"
    dollars(t("envelope-remaining"),60)
    page.get_by_role("button",name=re.compile("Garder ce résultat|Keep")).click()
    expect(t("envelope-board")).to_have_count(1)
    dollars(t("envelope-remaining"),60)
    page.reload()
    dollars(t("envelope-remaining"),60)
    return {"retained_partial_no_duplication":True}


def tap_menu(page, *steps):
    for step in ("space-more", *steps):
        testid(page,step).click()


def backup_and_reopen(page):
    t = lambda key: testid(page, key)
    tap_menu(page,"forma-note-toggle")
    t("space-menu").get_by_role("textbox").fill("Éprouvette synthétique. Rien à transmettre.")
    t("space-menu").get_by_role("button", name=re.compile("Enregistrer|Sauvegarder")).click()
    tap_menu(page,"space-export")
    export=t("space-export-panel")
    expect(export).to_contain_text(re.compile("valeurs, notes et brouillons"))
    expect(export).to_contain_text(re.compile("restent ici"))
    shot(page,"07-export-avant-envoi")
    with page.expect_download() as downloaded:
        t("save-backup").click()
    original=Path(downloaded.value.path()).read_text()
    assert "Éprouvette synthétique" in original
    assert "SpatialBoard" in original
    saved_as = downloaded.value.suggested_filename
    assert saved_as.endswith(".forma"), saved_as
    home(page)
    t("space-more").click()
    with page.expect_file_chooser() as picker:
        t("restore-backup").click()
    picker.value.set_files({"name":"exposition-test.forma","mimeType":"application/json","buffer":original.encode()})
    expect(t("spatial-board")).to_be_visible()
    dollars(t("envelope-remaining"),140)
    tap_menu(page,"space-advanced","space-inspector")
    expect(page.get_by_role("complementary",name=re.compile("OpenUI")).last).to_be_visible(timeout=5000)
    page.keyboard.press("Escape")
    return {"verified_restore":True,"inspector":True,"note_in_private_backup":True}



def dock_motion(page, reduced=False):
    capsule=testid(page,"forma-liquid-capsule")
    trigger=capsule.locator("button.forma-capsule-pill")
    expect(trigger).to_be_visible()
    page.evaluate("""() => {
      window.__dockProbe = new Promise(resolve => {
        let last=performance.now(); const gaps=[];
        function tick(now) { gaps.push(now-last); last=now;
          if(gaps.length<30) requestAnimationFrame(tick); else resolve(gaps.slice(1)); }
        requestAnimationFrame(tick);
      });
    }""")
    trigger.click()
    field=testid(page,"space-update")
    expect(field).to_be_focused()
    assert width_ok(page), "horizontal overflow when expanded"
    frames=page.evaluate("window.__dockProbe")
    if reduced:
        animations=capsule.evaluate("el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length")
    else:
        animations=None
    page.keyboard.press("Escape")
    expect(field).not_to_be_visible()
    return {"frames":len(frames),"p50_ms":round(statistics.median(frames),2),
            "worst_ms":round(max(frames),2),"gaps_over_34ms":len([x for x in frames if x>34]),
            "running_after_settling_reduced":animations}


def workshop(page):
    item=testid(page,"workshop-object")
    expect(item).to_be_visible()
    item.press("Enter")
    expect(item).to_have_attribute("aria-pressed","true")
    item.press("Enter")
    expect(item).to_have_attribute("aria-pressed","false")
    assert width_ok(page), "horizontal overflow"
    ratio = page.locator("h1").evaluate("""el => {
      const first = v=>(v.match(/[\\d.]+/g)||[]).slice(0,3).map(Number);
      const rgba = getComputedStyle(el).color;
      const bg = getComputedStyle(document.querySelector(".forma-arrive-stage").parentElement).backgroundColor;
      const l = color => first(color).map(x=>x/255).map(x=>x<=0.04045?x/12.92:((x+.055)/1.055)**2.4)
               .reduce((acc,x,i)=>acc+x*[.2126,.7152,.0722][i],0)+.05;
      return Math.max(l(rgba),l(bg))/Math.min(l(rgba),l(bg));
    }""")
    assert ratio>=4.5, ratio
    return {"interactive_layer":True,"heading_contrast_on_canvas":round(ratio,2)}

def workspace_layout(page):
    expect(testid(page,"spatial-floor")).to_be_visible(timeout=5000)
    assert width_ok(page), "horizontal overflow"
    return {"has_plan":True}


def run():
    global MOCK
    results={}
    page_errors=[]
    console_errors=[]
    request_failures=[]
    blocked=[]
    with serve() as url, sync_playwright() as pw, tempfile.TemporaryDirectory(prefix="agy-bench-",dir="/tmp") as profile:
        ctx=pw.chromium.launch_persistent_context(profile,channel="chrome",headless=True,viewport={"width":1440,"height":920},
            args=["--disable-background-networking","--disable-sync","--no-first-run","--disable-pings"])
        try:
            def route(r):
                if urlparse(r.request.url).netloc == urlparse(url).netloc:
                    r.continue_()
                else:
                    blocked.append(urlparse(r.request.url).netloc)
                    r.abort()
            ctx.route("**/*",route)
            for view,theme,reduced in [(1440,"dark",False),(420,"dark",True),(320,"light",True)]:
                ctx.clear_cookies()
                page=ctx.new_page()
                watch_local(page,url,f"{view}-{theme}",errors=page_errors,console_errors=console_errors,
                            request_failures=request_failures)
                page.set_default_timeout(3900)
                page.set_viewport_size({"width":view,"height":900 if view==1440 else 844})
                page.emulate_media(reduced_motion="reduce" if reduced else "no-preference")
                page.goto(url)
                page.evaluate("() => {localStorage.clear();sessionStorage.clear()}")
                configure(page,url,theme=theme)
                shot(page,f"00-accueil-{view}")
                grid_check(page,results,f"home-{view}",lambda:workshop(page))
                results[f"home-{view}"]["motion_reduced"]=reduced
                choose_offline(page)
                submit(page,EXHIBIT)
                grid_check(page,results,f"layout-{view}",lambda:workspace_layout(page))
                if view==1440:
                    for tag,f in [("plan",spatial),("budget",money),("echeance",time_check),("reprise",resume),("barre",dock_motion)]:
                        grid_check(page,results,tag,lambda f=f:f(page))
                    grid_check(page,results,"backup",lambda:backup_and_reopen(page))
                    for i,c in enumerate(TESTS):
                        home(page)
                        grid_check(page,results,f"contre-exemple-{i+1}",lambda c=c:exercise_small(page,c))
                    assert REQUESTS==[], "An offline test attempted remote text generation"
                    MOCK=True
                    home(page)
                    page.reload()
                    grid_check(page,results,"erreur-fr",lambda:failure(page,"fr"))
                    home(page)
                    grid_check(page,results,"reprise-partielle",lambda:after_partial_failure(page))
                    MOCK=False
                else:
                    shot(page,f"05-expo-mobile-{view}")
                    grid_check(page,results,f"barre-reduite-{view}",lambda:dock_motion(page,True))
                    n=page.locator(".forma-tool-block").first
                    if n.count():
                        count=n.evaluate("el => el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length")
                        results[f"layout-{view}"]["running_animations"]=count
                page.close()
        finally:
            ctx.close()
    print(json.dumps({"results":results,"controlled_requests":len(REQUESTS),"controlled_error_closures":EXPECTED_CLOSES,"blocked":blocked,
                      "page_errors":page_errors,"console_errors":console_errors,
                      "request_failures":request_failures},indent=2,ensure_ascii=False))
    if blocked or page_errors or console_errors or request_failures or len(REQUESTS) != 2 or len(SENT_FAILURES) != 2 or not all(item["ok"] for item in results.values()):
        raise SystemExit(1)


if __name__ == "__main__":
    run()
