#!/usr/bin/env python3
"""Exercise the actual built atelier with deterministic SSE and no external network."""
import json
import os
import re
import tempfile
import time
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

OUT = Path(os.environ["FORMA_ATELIER_PROOF"]).resolve()
DIST = Path(os.environ.get("FORMA_ATELIER_DIST", "dist")).resolve()
STATS = {"requests": [], "releases": {}, "completed": {}}
FR = "Fais-moi un espace où je peux manipuler un graphique de haut en bas pour ajouter des jours. Départ : 7 jours."
EN = "Build a vertical bar that I can drag up and down to add days. Start at seven days."


def cases(lang):
    fr = lang == "fr"
    places = ["Paris, France", "London, United Kingdom"] if not fr else ["Paris", "Londres"]
    budget=("Budget 100 € : Internet 30 € prévu ; Loisirs 70 € payé." if fr
            else "Budget $100: Internet $30 planned; Hobbies $70 paid.")
    groups=["Prévu","Payé"] if fr else ["Planned","Paid"]
    money="€" if fr else "$"
    expenses=[{"id":"web","label":"Internet","group":groups[0],"amount":30},
              {"id":"fun","label":"Loisirs" if fr else "Hobbies","group":groups[1],"amount":70}]
    # OpenUI record fields are identifiers, not JSON strings.
    records=re.sub(r'"(id|label|group|amount)":',r'\1:',json.dumps(expenses,ensure_ascii=False))
    return [
        (FR if fr else EN, "day-measure", [
            'root = Surface([measure, leaf])', '$days = 7',
            'measure = DayMeasure(' + json.dumps("Durée" if fr else "Duration",ensure_ascii=False) + f', $days, 30, "{lang}")',
            '$spare = "A"', 'leaf = SelectControl("spare", "Option", $spare, ["A", "B", "C"])']),
        ("Place Paris et Londres sur une carte interactive." if fr else "Map Paris, France and London, United Kingdom.", "place-board", [
            'root = Surface([atlas])', '$locations = ""', 'atlas = PlaceBoard('+json.dumps(places,ensure_ascii=False)+f', "{lang}", $locations)']),
        (budget, "envelope-board", [
            'root = Surface([book])', '$moves = ""',
            'book = EnvelopeBoard("Budget", '+records+', '+json.dumps(groups,ensure_ascii=False)+f', "{money}", $moves, "{lang}", 100)']),
        ("Crée des cartes de révision : Recto → Verso ; A → B." if fr else "Flashcards: Recto = Verso; A = B.", "review-deck", [
            'root = Surface([deck])', '$deck = ""',
            'deck = ReviewDeck("Révision", [{question: "Recto", answer: "Verso"}, {question: "A", answer: "B"}], $deck, "'+lang+'")']),
        ("Je veux annoter une image et mettre des repères." if fr else "I want to annotate an image with labelled pins.", "markup-board", [
            'root = Surface([picture])', '$marks = ""', f'picture = MarkupBoard("Notes", $marks, "{lang}")']),
    ]


PROGRAMS = {p: (kind, lines) for lang in ("fr", "en") for p,kind,lines in cases(lang)}


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send_json(self, status, value):
        data = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path.split("?")[0] in ("/api/live", "/api/live/status"):
            self.send_json(200, {"available":True,"provider":"openui-gateway","model":"synthetic-fixture",
                                  "models":["synthetic-fixture"],"source":"env","statelessProxy":True})
        elif self.path.startswith("/api/"):
            self.send_json(404,{})
        else: super().do_GET()

    def do_POST(self):
        if self.path != "/api/live":
            self.send_json(400,{})
            return
        req = json.loads(self.rfile.read(int(self.headers.get("Content-Length",0))))
        prompt=req.get("prompt")
        STATS["requests"].append(prompt)
        assert not req.get("byok") and "private_marker" not in str(req)
        assert not req.get("currentCode"), "An exact synthetic creation fixture should not need a repair or a previous tool"
        self.send_response(200)
        self.send_header("Content-Type","text/event-stream; charset=utf-8")
        self.send_header("Cache-Control","no-cache")
        self.end_headers()
        def frame(data):
            self.wfile.write(("data: "+(json.dumps(data,ensure_ascii=False) if isinstance(data,dict) else data)+"\n\n").encode())
            self.wfile.flush()
        try:
            if prompt not in PROGRAMS:
                frame({"error":{"type":"stream_error","message":"Synthetic unavailable stream"}})
                return
            kind, lines=PROGRAMS[prompt]
            gates=STATS["releases"].get(prompt)
            if gates:
                if not gates["line"].wait(timeout=18): return
                frame({"delta":lines[0]+"\n"})
                if not gates["tool"].wait(timeout=18): return
            else:
                frame({"delta":lines[0]+"\n"})
                time.sleep(.28)
            for i,line in enumerate(lines[1:],start=1):
                frame({"delta":line+"\n"})
                if gates and kind=="day-measure" and i==2:
                    if not gates["finish"].wait(timeout=18): return
            frame("[DONE]")
            STATS["completed"][prompt]=True
        except (BrokenPipeError,ConnectionResetError):
            pass


@contextmanager
def serve():
    assert (DIST/"index.html").is_file()
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=str(DIST))) as server:
        thread=Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try: yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            for gates in STATS["releases"].values():
                for ev in gates.values(): ev.set()
            server.shutdown(); thread.join()


def width_ok(page):
    assert page.evaluate("""() => {
      const d=document.documentElement,s=document.querySelector('.forma-arrive-stage');
      return d.scrollWidth<=d.clientWidth && (!s || s.scrollWidth<=s.clientWidth+1);
    }"""), page.viewport_size


def animation(page,locator,name,reduced):
    expect(locator).to_be_visible()
    styles=locator.evaluate("""el => {
      const s=getComputedStyle(el);
      return {entry:s.animationName, duration:s.animationDuration, transition:s.transitionDuration,
              rect:el.getBoundingClientRect().toJSON()};
    }""")
    assert styles["rect"]["left"] >= -1 and styles["rect"]["right"] <= page.viewport_size["width"]+1, styles
    if reduced:
        assert styles["entry"]=="none" or styles["duration"]=="0s", (name,styles)
    else:
        assert styles["entry"] != "none", (name,styles)
    return styles


def shot(page,name):
    page.screenshot(path=str(OUT/(name+".png")),animations="disabled")


def send(page,text):
    box=page.get_by_test_id("forma-home-input")
    box.fill(text)
    page.evaluate("window.__start=performance.now()")
    box.press("Enter")


def shell_menus(page,reduced,suffix):
    t=page.get_by_test_id
    t("space-more").click()
    setting=t("space-menu")
    expect(setting).to_be_visible()
    assert animation(page,setting.locator(".."),"settings",reduced)
    for option in ("toggle-theme","toggle-language","forma-connection-settings","forma-offline-setting","restore-backup"):
        expect(t(option)).to_be_visible()
    page.keyboard.press("ArrowDown")
    expect(t("toggle-theme")).to_be_focused()
    shot(page,"menu-"+suffix)
    page.keyboard.press("Escape")
    expect(t("space-more")).to_be_focused()
    t("source-attach-btn").click()
    attach=t("source-attach-menu")
    assert animation(page,attach,"attach",reduced)
    for option in ("source-attach-file","source-attach-paste","source-attach-workspace"):
        expect(t(option)).to_be_visible()
    page.keyboard.press("ArrowDown")
    expect(t("source-attach-file")).to_be_focused()
    page.keyboard.press("Escape")
    expect(t("source-attach-btn")).to_be_focused()
    width_ok(page)


def monitor_assembly(page):
    # Record actual start events, before clicking send, not a late CSS selector wait.
    page.evaluate("""() => {
      window.__assembly?.abort();
      const ctl=new AbortController(); window.__assembly=ctl;
      window.__entry=[];
      document.addEventListener('animationstart',e=>{
        const el=e.target;
        const phase=el.matches('[data-testid=forma-generation-blueprint]') ? 'receipt'
          : el.matches('.forma-tool-block') && el.querySelector('[data-testid=day-measure]') ? 'tool' : '';
        if (!phase) return;
        const effects=el.getAnimations().filter(a=>a.animationName===e.animationName).map(a => ({
          duration:a.effect.getTiming().duration, iterations:String(a.effect.getTiming().iterations),
          keys:[...new Set(a.effect.getKeyframes().flatMap(f=>Object.keys(f)))].filter(k=>
            !['offset','easing','composite','computedOffset'].includes(k))
        }));
        window.__entry.push({phase,name:e.animationName,ms:Math.round(performance.now()-window.__start),effects});
      },{capture:true,signal:ctl.signal});
    }""")


def assembly_evidence(page, target, phase, reduced):
    if not reduced:
        page.wait_for_function("phase=>window.__entry.some(e=>e.phase===phase)",arg=phase,timeout=1100)
    observed=page.evaluate("phase=>window.__entry.filter(e=>e.phase===phase)",phase)
    if reduced:
        assert not observed, (phase,observed)
        assert target.evaluate("e=>e.getAnimations().filter(a=>Number(a.effect?.getTiming().duration)>16).length")==0, phase
    else:
        assert len(observed)==1 and observed[0]["effects"], (phase,observed)
        for effect in observed[0]["effects"]:
            assert 80<=effect["duration"]<=450 and effect["iterations"]=="1", (phase,effect)
            assert effect["keys"] and set(effect["keys"])<={"opacity","translate","transform","rotate","scale"}, (phase,effect)
    return observed


def first_gesture(page,prompt,reduced,tag):
    t=page.get_by_test_id
    stages={key:Event() for key in ["line","tool","finish"]}
    STATS["releases"][prompt]=stages
    fr=tag.startswith("fr")
    monitor_assembly(page)
    try:
        send(page,prompt)
        stage=t("forma-generation-blueprint")
        measure=t("day-measure")
        partial=t("stream-partial")
        out=stage.get_by_role("status")
        expect(stage).to_have_attribute("data-stage","waiting")
        expect(out).to_contain_text("En attente des premiers éléments" if fr else "Waiting for the first elements")
        expect(measure).to_have_count(0)
        immediate=page.evaluate("Math.round(performance.now()-window.__start)")
        first=assembly_evidence(page,stage,"receipt",reduced)
        page.screenshot(path=str(OUT/("attente-"+tag+".png")),animations="allow")
        stages["line"].set()
        expect(stage).to_have_attribute("data-stage","received")
        expect(out).to_contain_text("Aucun outil prêt" if fr else "No tool ready yet")
        expect(measure).to_have_count(0)
        assert not STATS["completed"].get(prompt), "False completed signal after the first line"
        shot(page,"fragment-"+tag)
        page.evaluate("window.__toolRelease=performance.now()")
        stages["tool"].set()
        expect(measure).to_be_visible()
        elapsed=page.evaluate("Math.round(performance.now()-window.__toolRelease)")
        expect(partial).to_be_visible()
        expect(stage).to_have_count(0)
        expect(t("forma-select")).to_have_count(0)
        assert not STATS["completed"].get(prompt), "First useful block appeared only after close"
        expect(measure).to_have_attribute("data-measure-days","7")
        slider=measure.get_by_role("slider")
        entry_page=measure.locator("xpath=ancestor::div[contains(@class,'forma-tool-block')][1]")
        # Immediate keyboard input, before waiting for the appearance animation or the trailer.
        slider.press("ArrowUp")
        expect(measure).to_have_attribute("data-measure-days","8")
        built=assembly_evidence(page,entry_page,"tool",reduced)
        page.screenshot(path=str(OUT/("apparition-"+tag+".png")),animations="allow")
        assert not STATS["completed"].get(prompt), "Early edit was not checked with an open stream"
        if not reduced:
            grip=slider.bounding_box();x=grip["x"]+grip["width"]/2;y=grip["y"]+grip["height"]-23
            page.mouse.move(x, y);page.mouse.down();page.mouse.move(x,y-72,steps=6);page.mouse.up()
            assert int(measure.get_attribute("data-measure-days"))>8
            measure.get_by_role("button",name=re.compile("Annuler la modification|Undo the duration")).click()
            expect(measure).to_have_attribute("data-measure-days","8")
        html=page.locator("html")
        theme=html.get_attribute("data-theme")
        expect(measure).to_have_attribute("data-measure-days","8")
        tint=measure.evaluate("e=>getComputedStyle(e).getPropertyValue('--fg').trim()")
        measure.evaluate("e=>window.__measure=e")
        t("space-more").click()
        t("space-settings").click()
        switch=t("toggle-theme")
        expect(switch).to_be_visible()
        # Keep focus in an uncommitted text edit while dispatching the real theme handler.
        # A physical menu click would blur by design and commit instead of testing this edge.
        number=measure.get_by_role("textbox")
        number.fill("11")
        expect(number).to_be_focused()
        expect(measure).to_have_attribute("data-measure-days","8")
        switch.evaluate("e=>e.click()")
        expect(html).to_have_attribute("data-theme","dark" if theme=="light" else "light")
        assert measure.evaluate("e=>window.__measure===e"), "Theme change rebuilt a live object"
        assert measure.evaluate("e=>getComputedStyle(e).getPropertyValue('--fg').trim()")!=tint
        expect(number).to_have_value("11")
        expect(number).to_be_focused()
        number.press("Enter")
        expect(measure).to_have_attribute("data-measure-days","11")
        assert not STATS["completed"].get(prompt)
        expect(partial).to_be_visible()
        width_ok(page)
        shot(page,"theme-partiel-"+tag)
        handle=slider.bounding_box()
        stages["finish"].set()
        picker=t("forma-select")
        expect(picker).to_be_visible()
        expect(partial).to_have_count(0)
        expect(measure).to_have_attribute("data-measure-days","11")
        page.evaluate("() => new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
        after=slider.bounding_box()
        assert max(abs(handle[k]-after[k]) for k in ("x","y","width","height"))<1, ("live control moved at the end",handle,after)
        assert measure.evaluate("""el=>{
          const expected=getComputedStyle(el).getPropertyValue('--ink-data').trim()
          const sample=document.createElement('span')
          sample.style.color=expected
          el.appendChild(sample)
          const color=getComputedStyle(sample).color
          sample.remove()
          return expected && color===getComputedStyle(el.querySelector('.fm-measure-bar')).backgroundColor
        }"""),"Day value is not using its own data ink"
        picker.press("Enter")
        expect(t("forma-select-menu")).to_be_visible()
        animation(page,t("forma-select-menu"),"selector",reduced)
        picker.press("End");picker.press("Enter")
        expect(picker).to_contain_text("C")
        expect(picker).to_be_focused()
        width_ok(page)
        shot(page,"mesure-"+tag)
        page.wait_for_function("""() => (localStorage.getItem('forma-workspaces-v1') || '').includes('"$days":11')""")
        page.reload()
        expect(measure).to_have_attribute("data-measure-days","11")
        expect(picker).to_contain_text("C")
        return {"send_ms":immediate,"tool_after_gate_ms":elapsed,"during_stream":True,"early_input":True,
                "theme_during_edit":True,"saved":True,"entry":first+built}
    finally:
        for ev in stages.values(): ev.set()


def component_gesture(page,kind,label):
    t=page.get_by_test_id
    board=t(kind);expect(board).to_be_visible()
    if kind == "place-board":
        expect(t("place-map")).to_be_visible()
        assert t("place-pin").count()==2
        expect(board.locator(".geo-atlas-credit")).to_be_visible()
        expect(board.locator(".geo-atlas-credit")).to_contain_text("Natural Earth")
        page.get_by_role("button",name="Zoomer" if label=="fr" else "Zoom in",exact=True).click()
        expect(board.locator("[data-zoom]")).to_have_attribute("data-zoom","2")
    elif kind == "envelope-board":
        board.get_by_role("button",name="Internet",exact=False).click()
        board.get_by_role("button",name="Déplacer dans Payé" if label=="fr" else "Move into Paid").click()
        expect(board.locator(".fm-envelope-lane").last).to_contain_text("100")
    elif kind == "review-deck":
        btn=board.get_by_role("button",name="Retourner" if label=="fr" else "Flip",exact=True)
        expect(btn).to_have_accessible_description("Recto")
        btn.click()
        expect(btn).to_have_attribute("data-back","true")
        expect(btn).to_have_accessible_description("Verso")
        face=btn.locator('[data-face="answer"][aria-hidden="false"]')
        expect(face).to_be_visible()
        expect(face).to_have_text("Verso")
    else:
        board.locator("input[type=file]").set_input_files({
           "name":"atelier.png","mimeType":"image/png",
           "buffer": bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63606060000000040001f61738550000000049454e44ae426082")})
        expect(board.locator("img")).to_be_visible()
        board.get_by_role("button",name="Poser un repère" if label=="fr" else "Place a mark").click()
        expect(board.locator(".fm-image-pin")).to_have_count(1)
        board.locator(".fm-markup-fields input:not([type=number])").fill("local uniquement")
        page.wait_for_function("""() => (localStorage.getItem('forma-workspaces-v1')||'').includes('local uniquement')""")
        page.reload()
        expect(board.locator("img")).to_be_visible()
        expect(board.locator(".fm-markup-fields input:not([type=number])")).to_have_value("local uniquement")
    width_ok(page)


def connection_options(page,lang,reduced):
    t=page.get_by_test_id
    t("space-more").click()
    t("forma-connection-settings").click()
    panel=page.locator("[data-modal-panel=live]")
    animation(page,panel,"connection",reduced)
    panel.get_by_role("button",name=re.compile("Changer ma clé|Utiliser ma clé|Change my key|Use my key")).click()
    field=panel.locator("#live-api-key")
    expect(field).to_be_focused()
    help_text=panel.locator("details")
    help_text.locator("summary").click()
    expect(help_text).to_have_attribute("open","")
    expect(help_text.get_by_role("button")).to_be_visible()
    help_text.locator("summary").press("Enter")
    expect(help_text).not_to_have_attribute("open","")
    panel.get_by_role("button",name="Autre fournisseur" if lang=="fr" else "Other provider").click()
    expect(panel.locator("#live-base-url")).to_be_visible()
    page.keyboard.press("Escape")
    expect(panel).not_to_be_visible()
    t("space-more").click()
    t("forma-offline-setting").click()
    expect(t("forma-home-canvas")).to_contain_text("Reprendre avec l’IA" if lang=="fr" else "Resume with AI")
    t("space-more").click()
    t("forma-offline-setting").click()
    expect(t("forma-home-canvas")).not_to_contain_text("Reprendre avec l’IA" if lang=="fr" else "Resume with AI")
    width_ok(page)


def space_menus(page,reduced,lang):
    t=page.get_by_test_id
    t("space-title").click()
    switcher=t("space-switcher")
    animation(page,switcher.locator(".."),"rename/switch",reduced)
    expect(switcher.get_by_role("tab",selected=True)).to_be_visible()
    page.keyboard.press("Escape")
    expect(t("space-title")).to_be_focused()
    t("space-more").click()
    t("forma-note-toggle").click()
    note=t("space-menu")
    expect(note.locator("textarea,input").first).to_be_visible()
    page.keyboard.press("Escape")
    t("space-more").click()
    t("space-export").click()
    expect(t("space-export-panel")).to_be_visible()
    expect(t("save-backup")).to_be_visible()
    page.keyboard.press("Escape")
    t("space-more").click()
    t("space-lock").click()
    expect(t("day-measure").get_by_role("slider")).to_be_disabled()
    t("space-more").click()
    t("space-lock").click()
    expect(t("day-measure").get_by_role("slider")).to_be_enabled()
    t("space-more").click()
    t("space-settings").click()
    t("space-delete").click()
    expect(t("space-confirm")).to_be_visible()
    page.keyboard.press("Escape")
    expect(t("day-measure")).to_be_visible()
    width_ok(page)


def project_options(page,lang,reduced):
    t=page.get_by_test_id
    t("space-more").click()
    code=f'root = Surface([manualProject])\n$view = "planning"\n$selected = "a"\n$order = ""\n$daysA = 2\n$statusA = "todo"\nmanualProject = ProjectPlan("Test", "2026-12-01", [task], $view, $selected, "", "{lang}", 8, $order)\ntask = PlanTask("a", "Alpha", $daysA, [], $statusA)'
    t("space-menu").locator("input[type=file]").set_input_files({
        "name":"atelier.openui","mimeType":"text/plain","buffer":code.encode()})
    picker=page.locator(".fp-view-trigger").first
    expect(picker).to_be_visible()
    picker.click()
    panel=page.locator(".fp-view-menu:not([inert])")
    animation(page,panel,"project views",reduced)
    radios=panel.get_by_role("menuitemradio")
    expect(radios).to_have_count(6)
    expect(panel.get_by_role("menuitemradio",checked=True)).to_be_focused()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(panel).to_have_count(0)
    expect(picker).to_be_focused()
    page.get_by_role("button",name="Modifier" if lang=="fr" else "Edit",exact=True).click()
    native=page.locator('select[name=status]')
    expect(native).to_be_visible()
    native.select_option("doing")
    expect(native).to_have_value("doing")
    supported = native.evaluate("el => CSS.supports('appearance: base-select') ? getComputedStyle(el, '::picker(select)').appearance : 'native'")
    assert supported in ("base-select","native"),supported
    if reduced:
        assert native.evaluate("el=>el.getAnimations().length")==0
    width_ok(page)
    t("space-home").click()


def exercise():
    OUT.mkdir(exist_ok=True,parents=True)
    stats=[]
    errors=[]
    blocked=[]
    with serve() as url,sync_playwright() as pw,tempfile.TemporaryDirectory(prefix="agy-bench-",dir="/tmp") as profile:
        ctx=pw.chromium.launch_persistent_context(profile,channel="chrome",headless=True,viewport={"width":1440,"height":920},
            args=["--disable-background-networking","--disable-sync","--no-first-run"])
        try:
            def route(request):
                if urlparse(request.request.url).netloc==urlparse(url).netloc: request.continue_()
                else: blocked.append(urlparse(request.request.url).netloc);request.abort()
            ctx.route("**/*",route)
            for lang,reduced,width,theme in [("fr",False,1440,"dark"),("en",True,320,"light"),("fr",True,420,"dark")]:
                page=ctx.new_page()
                page.on("pageerror",lambda e: errors.append(str(e)))
                page.set_default_timeout(6500)
                page.emulate_media(reduced_motion="reduce" if reduced else "no-preference")
                page.set_viewport_size({"width":width,"height":844 if width==420 else 880})
                page.goto(url)
                page.evaluate("""([theme,lang]) => {localStorage.clear();sessionStorage.clear();localStorage.setItem('forma-theme',theme);localStorage.setItem('forma-language',lang)}""",[theme,lang])
                page.reload()
                t=page.get_by_test_id
                expect(t("forma-home-input")).to_be_visible()
                expect(t("show-examples")).to_have_count(0)
                expect(t("prompt-mode")).to_have_count(0)
                shot(page,f"accueil-{lang}-{width}")
                shell_menus(page,reduced,f"{lang}-{width}")
                connection_options(page,lang,reduced)
                real_case=[*cases(lang)] if width != 420 else cases(lang)[:1]
                for prompt,kind,_ in real_case:
                    STATS["completed"].pop(prompt,None)
                    if kind=="day-measure":
                        stats.append(first_gesture(page,prompt,reduced,f"{lang}-{width}"))
                        space_menus(page,reduced,lang)
                    else:
                        send(page,prompt); component_gesture(page,kind,lang)
                        shot(page,kind+"-"+lang)
                    stats.append({"type":kind,"lang":lang,"motion_reduced":reduced})
                    page.get_by_test_id("space-home").click()
                    expect(t("forma-home-input")).to_be_visible()
                    width_ok(page)
                shot(page,f"espaces-{lang}-{width}")
                project_options(page,lang,reduced)
                send(page,"Panne de test" if lang=="fr" else "Test failure")
                expect(t("retry-generation")).to_be_visible()
                expect(t("day-measure")).to_have_count(0)
                page.get_by_role("button",name="Modifier la demande" if lang=="fr" else "Edit request").click()
                expect(t("retry-prompt")).to_have_value("Panne de test" if lang=="fr" else "Test failure")
                expect(t("retry-prompt")).to_be_focused()
                expect(t("forma-home-input")).to_have_count(0)
                page.close()
            assert len(STATS["completed"])==10 and len(STATS["requests"])==14
            assert not errors and not blocked,(errors,blocked)
            print(json.dumps({"tests":stats,"mock_requests":len(STATS["requests"]),"errors":errors,"external":blocked},ensure_ascii=False))
        except BaseException:
            try: shot(page,"failure")
            except Exception: pass
            raise
        finally: ctx.close()

if __name__=="__main__":
    exercise()
