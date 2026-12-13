#!/usr/bin/env python3
"""Atelier Forma design-lock checks against an already-built, synthetic local app."""
from __future__ import annotations

import importlib.util
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

OUT = Path(os.environ["FORMA_DESIGN_PROOF"]).resolve()
os.environ["FORMA_CLIENT_PROOF"] = str(OUT)
os.environ["FORMA_CLIENT_DIST"] = os.environ.get("FORMA_DESIGN_DIST", "dist")
spec = importlib.util.spec_from_file_location("forma_client", Path(__file__).with_name("verify-client.py"))
assert spec and spec.loader
C = importlib.util.module_from_spec(spec)
spec.loader.exec_module(C)

WIDTHS = (320, 390, 640, 1100, 1440)
DARK_CANVAS, LIGHT_CANVAS, DARK_INK, LIGHT_INK = (
    "rgb(0, 0, 0)",
    "rgb(248, 250, 252)",
    "rgb(248, 250, 252)",
    "rgb(6, 7, 11)",
)
TIERS = {"hero": ((40, 40), (56, 55), (78, 74)),
         "view": ((28, 32), (34, 38), (44, 47)),
         "instrument": ((19, 23), (21, 25), (24, 29))}
MANUAL = (("day", "forma-day-planner"), ("ledger", "forma-ledger"), ("project", ".fp-project-form"),
          ("quotes", "manual-quotes"))
RESULTS = {}


def step(page, name, test):
    try:
        RESULTS[name] = {"ok": True, **(test() or {})}
    except Exception as error:
        RESULTS[name] = {"ok": False, "reason": str(error).splitlines()[:12]}
        try:
            C.shot(page, "echec-" + name)
        except Exception as shot_error:
            RESULTS[name]["screenshot_error"] = str(shot_error).splitlines()[0]


def style(node):
    return node.evaluate("""node => {
      const css = getComputedStyle(node), rect = node.getBoundingClientRect();
      let bg = css.backgroundColor, p = node;
      while (/^(transparent|rgba\\(0, 0, 0, 0\\))$/.test(bg) && p.parentElement) {
        p = p.parentElement; bg = getComputedStyle(p).backgroundColor;
      }
      return {color:css.color,bg,fill:css.backgroundColor,radius:css.borderTopLeftRadius,
        border:css.borderTopColor,borderPx:parseFloat(css.borderTopWidth),font:css.fontFamily,
        shadow:css.boxShadow,image:css.backgroundImage,glass:css.backdropFilter,
        size:parseFloat(css.fontSize),lead:parseFloat(css.lineHeight),outline:css.outlineStyle,
        outlinePx:parseFloat(css.outlineWidth),outlineGap:parseFloat(css.outlineOffset),
        x:rect.x,y:rect.y,w:rect.width,h:rect.height,bottom:rect.bottom,right:rect.right};
    }""")


def contrast(fg, bg):
    def linear(rgb):
        components = [float(v) / 255 for v in re.findall(r"[\d.]+", rgb)[:3]]
        if len(components) != 3:
            return 0
        return sum(weight * (v / 12.92 if v <= .04045 else ((v+.055)/1.055)**2.4)
                   for weight, v in zip((.2126, .7152, .0722), components))
    a, b = sorted((linear(fg), linear(bg)))
    return round((b+.05)/(a+.05), 2)


def tiers(width, kind, measured):
    tier = 0 if width < 640 else 1 if width < 1100 else 2
    expected = TIERS[kind][tier]
    actual = measured["size"], measured["lead"]
    assert all(abs(n-m) <= 1 for n,m in zip(actual, expected)), (kind, actual, expected)
    assert "geist" in measured["font"].lower() and "jakarta" not in measured["font"].lower(), measured["font"]
    return actual


def luminous_shell(s):
    assert s["fill"] not in ("transparent", "rgba(0, 0, 0, 0)"), s
    assert s["shadow"] != "none" or s["glass"] != "none", s


def box_inside(page, s):
    v = page.viewport_size
    assert v and s["x"] >= -1 and s["right"] <= v["width"] + 1 and s["y"] >= -1 and s["bottom"] <= v["height"] + 1, s


def anim(node):
    return node.evaluate("""async el => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return el.getAnimations({subtree:true}).filter(a => a.playState === 'running').map(a=>({
        duration:a.effect.getTiming().duration,
        properties:[...new Set(a.effect.getKeyframes().flatMap(f=>Object.keys(f)))].filter(
          k=>!['offset','computedOffset','easing','composite'].includes(k))
      }));
    }""")


def home_style(page, width, theme):
    title = style(page.get_by_role("heading", level=1))
    canvas, ink = (DARK_CANVAS, DARK_INK) if theme == "dark" else (LIGHT_CANVAS, LIGHT_INK)
    assert (title["bg"], title["color"]) == (canvas, ink), title
    score = contrast(ink, canvas)
    assert score >= 4.5, title
    expect(page.get_by_test_id("rgb-pixel-backdrop")).to_be_visible()
    mark = style(page.get_by_test_id("workshop-object"))
    field = page.get_by_test_id("forma-home-input")
    bar = style(field.locator("xpath=ancestor::div[contains(@class,'forma-home-bar')][1]"))
    if width < 640:
        assert bar["bottom"] <= mark["y"] + 1, (bar, mark)
    else:
        assert bar["w"] <= 1041, bar
    expected_height = 48 if width < 640 else 56
    assert abs(bar["h"] - expected_height) <= 2 and abs(float(bar["radius"].removesuffix("px")) - expected_height/2) <= 2, bar
    assert bar["shadow"] != "none", bar
    send = page.get_by_test_id("forma-home-send-orb")
    expect(send).to_be_disabled()
    assert style(send)["fill"] != ink
    field.fill("Une éprouvette fictive, jamais envoyée.")
    try:
        expect(send).to_be_enabled()
        state = style(send)
        assert state["fill"] != "transparent" and state["color"] != state["fill"], state
        assert min(state["w"], state["h"]) >= 43.5 and contrast(state["color"], state["fill"]) >= 4.5, state
        assert state["borderPx"] == 1, state
        assert "geist" in style(field)["font"].lower(), style(field)
        return {"hero": tiers(width, "hero", title), "headline_contrast": score, "action": state["fill"],
                "capsule": [bar["h"], bar["radius"]], "typing_never_submitted": True}
    finally:
        field.fill("")


def workshop_gesture(page, reduced):
    mark = page.get_by_test_id("workshop-object")
    expect(mark).to_have_attribute("aria-pressed", "false")
    mark.press("Enter")
    expect(mark).to_have_attribute("aria-pressed", "true")
    frames = anim(mark)
    if reduced:
        assert not frames, frames
    else:
        assert any(isinstance(a["duration"], (int, float)) and 298 <= a["duration"] <= 345 for a in frames), frames
        assert all(
            set(a["properties"]) <= {"transform", "opacity", "translate", "scale", "rotate", "boxShadow"}
            for a in frames
        ), frames
    expect(mark).to_be_focused()
    mark.press("Enter")
    expect(mark).to_have_attribute("aria-pressed", "false")
    return {"focus_preserved": True, "animation_samples": frames}


def menu(page, anchor, panel, expected, capture=None):
    trigger, popup = page.get_by_test_id(anchor), page.get_by_test_id(panel)
    trigger.press("Enter")
    expect(popup).to_be_visible()
    try:
        shell = popup.locator("xpath=ancestor-or-self::*[@data-forma-portal][1]")
        shell.evaluate("el => Promise.all(el.getAnimations({subtree:true}).map(a => a.finished.catch(()=>{})))")
        s = style(shell)
        luminous_shell(s)
        box_inside(page, s)
        assert 12 <= float(s["radius"].removesuffix("px")) <= 17 and s["borderPx"] == 1, s
        assert min(style(trigger)["w"], style(trigger)["h"]) >= 43.5, style(trigger)
        page.keyboard.press("ArrowDown")
        expect(page.get_by_test_id(expected)).to_be_focused()
        row = style(page.get_by_test_id(expected))
        assert row["h"] >= 43.5 and contrast(row["color"], s["fill"]) >= 4.5, row
        if capture:
            C.shot(page, capture)
        return {"opaque": s["fill"], "radius": s["radius"], "focus": expected, "text_contrast": contrast(row["color"], s["fill"])}
    finally:
        page.keyboard.press("Escape")
        expect(trigger).to_be_focused()


def instrument(page, width):
    board = page.get_by_test_id("spatial-board")
    title = style(board.get_by_role("heading", level=2).first)
    plan = style(page.get_by_test_id("spatial-floor"))
    inspector = style(board.locator(".fm-spatial-inspector"))
    stage = style(page.locator(".forma-arrive-stage"))
    dock = style(page.locator(".forma-arrive-dock"))
    top = style(page.locator(".forma-arrive-top"))
    assert C.width_ok(page), "horizontal overflow"
    assert stage["bottom"] <= dock["y"] + 1 and stage["y"] >= top["bottom"] - 1, (stage, dock, top)
    assert contrast(title["color"], title["bg"]) >= 4.5, title
    if width < 640:
        assert plan["bottom"] <= inspector["y"] + 1, (plan, inspector)
    if width >= 1100:
        assert plan["right"] <= inspector["x"] + 1 and plan["w"] > inspector["w"], (plan, inspector)
    full_label = board.get_by_role("button", name="Projection", exact=True)
    expect(full_label.last).to_be_visible()
    assert not board.get_by_text(re.compile(r"^Projec(?:\.{3}|…)$")).count(), "Projection truncated instead of using a labelled icon"
    return {"instrument_title": tiers(width, "instrument", title), "plan": round(plan["w"]), "inspector": round(inspector["w"]),
            "headline_contrast": contrast(title["color"], title["bg"]), "dock_in_flow": True}


def manual_tool(page, kind, dest, tag):
    anchor = page.get_by_test_id("open-blank-tools")
    anchor.press("Enter")
    popup = page.get_by_test_id("blank-tools")
    expect(popup.get_by_role("menuitem")).to_have_count(11)
    for name, _ in MANUAL:
        expect(page.get_by_test_id("start-" + name)).to_be_visible()
    button = page.get_by_test_id("start-" + kind)
    button.press("Enter")
    view = page.locator(dest) if dest.startswith(".") else page.get_by_test_id(dest)
    expect(view.first).to_be_visible()
    assert C.width_ok(page), kind
    C.shot(page, "outil-" + kind + "-" + tag)
    if kind == "quotes":
        page.keyboard.press("Escape")
        expect(anchor).to_be_focused()
    else:
        C.home(page)
    return {"destination": dest, "four_entries": True}


def attached_home(page, tag):
    C.home(page)
    cards = page.get_by_test_id(re.compile("^forma-home-recent-")).filter(has_text="Nuit des Encres")
    expect(cards.first).to_be_visible()
    # Restore produces a second legitimate space with the same title. Keep
    # tracking one real, identified card rather than an ambiguous text match.
    selected = cards.first.get_attribute("data-testid")
    assert selected, "space card has no stable observation id"
    card = page.get_by_test_id(selected)
    expect(card).to_have_count(1)
    page.get_by_test_id("source-file-input").set_input_files({
        "name":"atelier-texte-fictif.txt", "mimeType":"text/plain", "buffer": b"Note d'atelier fictive, rien a transmettre."})
    expect(page.get_by_test_id("forma-home-canvas")).to_have_attribute("data-has-sources", "true")
    expect(card).to_be_visible()
    assert C.width_ok(page), "source tray horizontal overflow"
    C.shot(page, "jointure-" + tag)
    return {"workspaces_visible_with_source": True}


def typography_resume(page, width):
    title = style(page.get_by_role("heading", level=1))
    return {"view": tiers(width, "view", title), "contrast": contrast(title["color"], title["bg"])}


def touch_plan(page, context):
    floor = page.get_by_test_id("spatial-floor")
    objects = floor.locator('[data-kind="object"][data-testid^="spatial-item-"]')
    expect(objects).to_have_count(6)
    card = objects.first
    card.scroll_into_view_if_needed()
    box, stage = card.bounding_box(), floor.bounding_box()
    assert box and stage, "missing touch target"
    x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
    before = float(card.get_attribute("data-x"))
    cdp = context.new_cdp_session(page)
    try:
        moves = [("touchStart",[(x,y)])] + [("touchMove",[(x+step*stage["width"]/30,y)]) for step in range(1,5)] + [("touchEnd",[])]
        for kind, points in moves:
            cdp.send("Input.dispatchTouchEvent", {"type":kind, "touchPoints":[{"x":a,"y":b} for a,b in points]})
        assert float(card.get_attribute("data-x")) > before, "touch drag did not move the object"
        expect(card).to_have_attribute("data-confirmed","true")
        page.get_by_test_id("spatial-undo").click()
        assert float(card.get_attribute("data-x")) == before, "touch drag did not undo"
    finally:
        cdp.detach()
    return {"synthetic_chromium_touch":True, "undo":True}


def copy_evidence(page, area):
    text = page.locator(area).inner_text()
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return {"visible_words":len(text.split()),"lines":lines}


def profile(browser, url, width, theme, reduced, external, errors, console_errors, request_failures, calls):
    tag = f"{width}-{theme}-{'reduite' if reduced else 'normale'}"
    ctx = browser.new_context(viewport={"width":width,"height":844 if width < 640 else 900},
        reduced_motion="reduce" if reduced else "no-preference", has_touch=width < 640, accept_downloads=True,
        service_workers="block")
    home_origin = urlparse(url).netloc

    def route(r):
        target = urlparse(r.request.url)
        if target.netloc == home_origin:
            if target.path == "/api/live" and r.request.method == "POST":
                calls.append({"mock": C.MOCK, "configuration": tag})
            r.continue_()
        elif target.scheme in ("blob", "data"):
            r.continue_()
        else:
            external.append({"host":target.netloc,"configuration":tag})
            r.abort()

    ctx.route("**/*",route)
    try:
        page = ctx.new_page()
        page.set_default_timeout(3700)
        C.watch_local(page,url,tag,errors=errors,console_errors=console_errors,request_failures=request_failures)
        C.configure(page,url,theme=theme)
        C.shot(page, "accueil-" + tag)
        step(page, "texte-attesté-" + tag, lambda:copy_evidence(page,".fs-workshop"))
        step(page, "accueil-" + tag, lambda:home_style(page,width,theme))
        step(page, "sculpture-" + tag, lambda:workshop_gesture(page,reduced))
        step(page, "ajout-" + tag, lambda:menu(page,"source-attach-btn","source-attach-menu","source-attach-file","ajout-"+tag))
        step(page, "reglages-" + tag, lambda:menu(page,"space-more","space-menu","toggle-theme"))
        C.choose_offline(page)
        C.submit(page,C.EXHIBIT)
        expect(page.get_by_test_id("spatial-floor")).to_be_visible(timeout=5000)
        C.shot(page,"plan-"+tag)
        step(page, "plan-design-" + tag, lambda:instrument(page,width))
        if (width, theme) == (390, "dark"):
            step(page,"geste-tactile-emule",lambda:touch_plan(page,ctx))
        step(page, "barre-" + tag, lambda:C.dock_motion(page,reduced))
        if (width, theme) == (1440, "dark"):
            for name, test in (("gestes-plan",C.spatial),("budget",C.money),("jalons",C.time_check),("reprise",C.resume),
                               ("sauvegarde",C.backup_and_reopen)):
                step(page, name, lambda fn=test:fn(page))
            for i, choice in enumerate(C.TESTS,1):
                C.home(page)
                step(page,f"contre-epreuve-{i}",lambda ch=choice:C.exercise_small(page,ch))
        C.home(page)
        C.shot(page,"espaces-"+tag)
        step(page, "mes-espaces-" + tag, lambda:typography_resume(page,width))
        if (width, theme) in ((320, "light"), (1440, "dark")):
            for kind,dest in MANUAL:
                step(page, "vierge-" + kind + "-" + tag, lambda k=kind,d=dest:manual_tool(page,k,d,tag))
            step(page, "espace-et-source-" + tag, lambda:attached_home(page,tag))
    finally:
        ctx.close()


def run():
    external, errors, console_errors, request_failures, calls = [], [], [], [], []
    began = time.monotonic()
    with C.serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome",headless=True,
            args=["--disable-background-networking","--disable-sync","--no-first-run","--disable-pings"])
        try:
            for i,width in enumerate(WIDTHS):
                for theme in ("light","dark"):
                    reduced = (i % 2 == 0) == (theme == "light")
                    tag = f"{width}-{theme}"
                    try:
                        profile(browser,url,width,theme,reduced,external,errors,console_errors,request_failures,calls)
                    except Exception as e:
                        RESULTS[tag] = {"ok":False,"reason":str(e).splitlines()[:12]}
            C.MOCK = True
            context = browser.new_context(viewport={"width":1440,"height":900},service_workers="block")
            try:
                def mock_route(r):
                    urlp = urlparse(r.request.url)
                    if urlp.netloc == urlparse(url).netloc:
                        r.continue_()
                    else:
                        external.append({"host":urlp.netloc,"configuration":"faux-flux"}); r.abort()
                context.route("**/*",mock_route)
                p = context.new_page()
                C.watch_local(p,url,"faux-flux",errors=errors,console_errors=console_errors,request_failures=request_failures)
                C.configure(p,url)
                step(p,"panne-et-focus",lambda:C.failure(p,"fr"))
                C.home(p)
                step(p,"conservation-partielle",lambda:C.after_partial_failure(p))
            finally:
                context.close()
                C.MOCK = False
        finally:
            browser.close()
    print(json.dumps({"checks":RESULTS,"requests_fixture":len(C.REQUESTS),"controlled_error_closures":C.EXPECTED_CLOSES,"live_attempts_before_mock":calls,
                      "external_blocked":external,"page_errors":errors,"console_errors":console_errors,
                      "request_failures":request_failures,"elapsed_s":round(time.monotonic()-began,2),
                      "limitations":["No real provider, no real users or device-wide perf.",
                                     "Word counts record visible copy only; a matching before snapshot and manual categorization are needed to measure filler.",
                                     "Touch is Chromium emulation, not a physical phone."]},
                     indent=2,ensure_ascii=False))
    return bool(external or errors or console_errors or request_failures or calls or len(C.REQUESTS) != 2 or len(C.SENT_FAILURES) != 2
                or not all(v["ok"] for v in RESULTS.values()))


if __name__ == "__main__":
    sys.exit(run())
