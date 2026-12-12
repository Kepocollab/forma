#!/usr/bin/env python3
"""Exercise the initial OpenUI project, reversible date search and read-only views."""
import os
import runpy
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).parent
VERIFY = runpy.run_path(str(HERE / "verify-utility.py"))
OUT = Path(os.environ.get("FORMA_LAUNCH_SHOTS") or tempfile.mkdtemp(prefix="forma-launch-"))
OUT.mkdir(parents=True, exist_ok=True)


def trial(p, fr, mobile):
    t = p.get_by_test_id
    surface = t("launch-trial")
    date = surface.locator(".fp-date")
    towers = surface.locator(".fp-tower")
    def day(n):
        return f"{n} mai" if fr else f"May {n}"
    expect(date).to_have_text(day(25))
    expect(towers).to_have_count(4)
    expect(t("space-title")).to_have_count(0)
    # The parallel film can grow without moving release.
    towers.last.press("Enter")
    towers.last.press("ArrowUp")
    expect(date).to_have_text(day(25))
    expect(surface.locator(".fp-range")).to_contain_text("1 j de marge" if fr else "1 day spare")
    towers.last.press("ArrowDown")
    # Two days on the prototype shift the downstream tests.
    if mobile:
        towers.nth(1).tap()
        for _ in range(2):
            surface.locator(".fp-edit button").last.tap()
    else:
        for _ in range(2):
            towers.nth(1).press("ArrowUp")
    expect(date).to_have_text(day(27))
    expect(towers.nth(1)).to_contain_text("7 jours" if fr else "7 days")
    expect(surface.locator(".fs-trial-hint")).to_contain_text("Tests")
    t("forma-home-input").fill("Another question")
    expect(surface).not_to_be_visible()
    t("forma-home-input").fill("")
    expect(date).to_have_text(day(27))

    # Preview an earlier date. The user can inspect another route and cancel it.
    t("seek-date").click()
    expect(date).to_have_text(day(25))
    slider = t("seek-slider")
    expect(slider).to_be_focused()
    expect(towers.nth(1)).to_contain_text("5 jours" if fr else "5 days")
    expect(t("seek-effects")).to_contain_text("Tests")
    t("seek-option").select_option("tests")
    expect(towers.nth(1)).to_contain_text("7 jours" if fr else "7 days")
    expect(towers.nth(2)).to_contain_text("1 jour" if fr else "1 day")
    p.wait_for_timeout(330)
    p.screenshot(path=str(OUT / ("preview-phone.png" if mobile else "preview-wide.png")))
    p.keyboard.press("Escape")
    expect(date).to_have_text(day(27))
    expect(t("seek-date")).to_be_focused()
    expect(t("space-title")).to_have_count(0)
    assert p.evaluate("localStorage.getItem('forma-workspaces-v1')") in (None, "[]")

    t("open-trial").click()
    t("space-title").wait_for()
    expect(surface).to_have_count(0)
    date = p.locator(".fp-date")
    expect(date).to_have_text(day(27))
    t("seek-date").click()
    slider.press("Home")
    expect(t("seek-apply")).to_be_disabled()
    expect(t("seek-effects")).to_contain_text("Impossible" if fr else "Cannot")
    expect(date).to_have_text(day(27))
    p.locator(".fp-alternate").click()
    expect(date).to_have_text(day(23))
    slider.press("End")
    expect(date).to_have_text(day(26))
    slider.press("ArrowLeft")
    expect(date).to_have_text(day(25))
    t("seek-apply").click()
    expect(t("seek-slider")).to_have_count(0)
    expect(date).to_have_text(day(25))
    expect(p.locator(".fp-tower").nth(1)).to_contain_text("5 jours" if fr else "5 days")
    p.wait_for_timeout(500)
    p.reload()
    expect(date).to_have_text(day(25))
    t("space-home").click()
    expect(surface).to_have_count(0)
    expect(p.locator(".fs-card")).to_have_count(1)
    p.locator(".fs-card").click()
    expect(date).to_have_text(day(25))


def locked(p):
    t = p.get_by_test_id
    plan = runpy.run_path(str(HERE / "verify-plan-scenes.py"))
    t("forma-home-input").fill(plan["PROMPT"])
    t("forma-home-input").press("Enter")
    p.locator(".fp-node").first.wait_for()
    plan["wait_idle"](p)
    date = p.locator(".fp-date")
    extra = p.locator(".fp-edit button").last
    first = date.inner_text()
    def lock():
        t("space-more").click()
        t("space-lock").click()
        p.wait_for_timeout(350)
    lock()
    expect(extra).to_be_disabled()
    expect(t("seek-date")).to_have_count(0)
    extra.scroll_into_view_if_needed()
    coords = extra.bounding_box()
    p.mouse.click(coords["x"] + coords["width"]/2, coords["y"] + coords["height"]/2)
    expect(date).to_have_text(first)
    p.locator(".fp-view-trigger").click()
    p.get_by_role("menuitemradio", name="Blocs", exact=True).click()
    expect(p.locator(".fp-tower").first).to_be_disabled()
    lock()
    expect(extra).to_be_enabled()
    expect(date).to_have_text(first)
    extra.click()
    expect(date).not_to_have_text(first)
    after = date.inner_text()
    p.wait_for_timeout(550)
    p.keyboard.down("Backslash")
    old = t("hold-before-surface")
    expect(old.locator(".fp-edit button").last).to_be_disabled()
    expect(old.locator(".fp-date")).to_have_text(first)
    p.keyboard.up("Backslash")
    p.reload()
    expect(date).to_have_text(after)


def run():
    with VERIFY["serve_build"]() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True,
            args=["--disable-background-networking", "--disable-sync"])
        try:
            for width, lang, theme, scenario in [(1280, "fr-FR", "dark", trial),
                    (320, "en-US", "light", trial), (1280, "fr-FR", "light", locked)]:
                ctx = browser.new_context(viewport=dict(width=width, height=800), locale=lang,
                    color_scheme=theme, has_touch=width < 400, service_workers="block")
                try:
                    errors = []
                    def route(r):
                        if r.request.method != "GET" or not r.request.url.startswith(url):
                            errors.append("Unexpected request")
                            return r.abort()
                        if r.request.url.endswith("/api/live/status"):
                            return r.fulfill(json={"available": False, "statelessProxy": True, "provider": "none"})
                        return r.continue_()
                    ctx.route("**/*", route)
                    p = ctx.new_page()
                    p.on("pageerror", lambda exc: errors.append(str(exc)))
                    p.set_default_timeout(6500)
                    p.goto(url)
                    if scenario == trial:
                        trial(p, lang.startswith("fr"), width < 400)
                    else:
                        locked(p)
                    assert not errors, errors
                    print("PASS", scenario.__name__, width, lang, flush=True)
                finally:
                    ctx.close()
        finally:
            browser.close()


if __name__ == "__main__":
    run()
