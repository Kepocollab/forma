#!/usr/bin/env python3
"""Replay the real imported OpenUI project, date search and read-only views in isolated Chrome."""
import json
import os
import runpy
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).parent
VERIFY = runpy.run_path(str(HERE / "verify-utility.py"))
OUT = Path(os.environ.get("FORMA_LAUNCH_SHOTS") or tempfile.mkdtemp(prefix="forma-launch-"))
OUT.mkdir(parents=True, exist_ok=True)
STORAGE = "forma-workspaces-v1"


def plan_file(fr):
    """The old trial's five tasks and dates, offered only by explicit import."""
    quoted = lambda value: json.dumps(value, ensure_ascii=False)
    title = "Lancement de l’appli" if fr else "App launch"
    specs = [
        ("brief", "Cadrage" if fr else "Brief", 2, [], "scan"),
        ("prototype", "Prototype", 5, ["brief"], "box"),
        ("tests", "Tests", 3, ["prototype"], "flask-conical"),
        ("film", "Film", 6, ["brief"], "clapperboard"),
        ("launch", "Sortie" if fr else "Launch", 1, ["tests", "film"], "flag"),
    ]
    ids = ", ".join("t" + key.capitalize() for key, *_ in specs)
    order = quoted(",".join(key for key, *_ in specs))
    lang = quoted("fr" if fr else "en")
    lines = ["root = Surface([manualProject])",
             f'manualProject = ProjectPlan({quoted(title)}, "2027-05-15", [{ids}], $view, $selected, "2027-05-25", {lang}, 8, $order)',
             '$view = "blocks"', '$selected = "prototype"', f"$order = {order}"]
    for key, name, days, after, icon in specs:
        suffix = key.capitalize()
        fixed = key == "launch"
        duration = "1" if fixed else "$d" + suffix
        if not fixed:
            lines.append(f"$d{suffix} = {days}")
        lines.extend([f'$s{suffix} = "todo"',
                      f't{suffix} = PlanTask({quoted(key)}, {quoted(name)}, {duration}, {quoted(after)}, $s{suffix}, {quoted(icon)}'
                      + (", true)" if fixed else ")")])
    return dict(name="lancement-test.openui" if fr else "launch-test.openui",
                mimeType="text/plain", buffer="\n".join(lines).encode("utf-8"))


def day(num, fr):
    return f"{num} mai" if fr else f"May {num}"


def read_saved(p):
    return p.evaluate("(key) => localStorage.getItem(key)", STORAGE)


def wait_saved(p, prototype, count=1):
    p.wait_for_function("""([key, count, days]) => {
      const rows = JSON.parse(localStorage.getItem(key) ?? "[]");
      return rows.length === count && rows[0]?.state?.$dPrototype === days;
    }""", arg=[STORAGE, count, prototype])
    expect(p.get_by_test_id("space-save-status")).to_have_attribute("data-status", "saved")
    return read_saved(p)


def open_plan(p, fr):
    t = p.get_by_test_id
    expect(t("forma-home-canvas")).to_be_visible()
    expect(t("launch-trial")).to_have_count(0)
    expect(t("space-title")).to_have_count(0)
    assert read_saved(p) in (None, "[]"), "Home created a project without a request"
    t("space-more").click()
    with p.expect_file_chooser() as picker:
        t("restore-backup").click()
    picker.value.set_files(plan_file(fr))
    expect(t("space-title")).to_be_visible()
    expect(p.locator(".fp-date")).to_have_text(day(25, fr))
    expect(p.locator(".fp-tower")).to_have_count(4)


def resize_panel_proof(p, mobile):
    panel = p.locator(".fp-seek")
    # The planning command must ship styled in the real tool, not only in a removed sample.
    expect(panel).to_have_css("display", "grid", timeout=1500)
    assert panel.evaluate("(el) => el.scrollWidth <= el.clientWidth + 1"), "Target panel has horizontal overflow"
    assert panel.evaluate("""(el) => {
      const r = el.getBoundingClientRect();
      const slider = el.querySelector('input[type="range"]').getBoundingClientRect();
      return r.left >= -1 && r.right <= innerWidth + 1 && slider.width >= 44;
    }"""), "Target date control does not fit"
    if mobile:
        assert len(panel.evaluate("(el) => getComputedStyle(el).gridTemplateColumns").split()) == 1


def trial(p, fr, mobile):
    t = p.get_by_test_id
    open_plan(p, fr)
    date, towers = p.locator(".fp-date"), p.locator(".fp-tower")
    # The parallel film can grow without moving release.
    towers.last.press("Enter")
    towers.last.press("ArrowUp")
    expect(date).to_have_text(day(25, fr))
    expect(p.locator(".fp-range")).to_have_attribute("title", "1 j de marge" if fr else "1 day spare")
    towers.last.press("ArrowDown")
    # Two days on the prototype shift the downstream tests.
    if mobile:
        towers.nth(1).tap()
        for _ in range(2):
            p.locator(".fp-edit button").last.tap()
    else:
        for _ in range(2):
            towers.nth(1).press("ArrowUp")
    expect(date).to_have_text(day(27, fr))
    expect(towers.nth(1)).to_contain_text("7 jours" if fr else "7 days")
    # Inspect the displaced dependent in the actual footer, not the deleted demo hint.
    towers.nth(2).press("Enter")
    expect(p.locator(".fp-range")).to_have_text("24 – 26 mai" if fr else "May 24 – 26")
    before = wait_saved(p, 7)
    expect(t("seek-date")).to_have_css("position", "absolute", timeout=1500)
    # Preview and choose a different valid cut before dismissing it.
    t("seek-date").click()
    resize_panel_proof(p, mobile)
    expect(date).to_have_text(day(25, fr))
    slider = t("seek-slider")
    expect(slider).to_be_focused()
    expect(towers.nth(1)).to_contain_text("5 jours" if fr else "5 days")
    expect(t("seek-effects")).to_contain_text("Tests")
    t("seek-option").select_option("tests")
    expect(towers.nth(1)).to_contain_text("7 jours" if fr else "7 days")
    expect(towers.nth(2)).to_contain_text("1 jour" if fr else "1 day")
    p.wait_for_timeout(350)
    assert read_saved(p) == before, "Changing a proposed cut saved it"
    p.screenshot(path=str(OUT / ("preview-phone.png" if mobile else "preview-wide.png")))
    p.keyboard.press("Escape")
    expect(date).to_have_text(day(27, fr))
    expect(t("seek-date")).to_be_focused()
    assert read_saved(p) == before, "Cancel changed the saved project"

    t("seek-date").click()
    slider.press("Home")
    expect(t("seek-apply")).to_be_disabled()
    expect(t("seek-effects")).to_contain_text("Impossible" if fr else "Cannot")
    expect(date).to_have_text(day(27, fr))
    p.locator(".fp-alternate").click()
    expect(date).to_have_text(day(23, fr))
    expect(slider).to_be_focused()
    p.keyboard.press("End")
    expect(date).to_have_text(day(26, fr))
    slider.press("ArrowLeft")
    expect(date).to_have_text(day(25, fr))
    p.wait_for_timeout(350)
    assert read_saved(p) == before, "Moving the target date saved the preview"
    t("seek-apply").click()
    expect(slider).to_have_count(0)
    expect(date).to_have_text(day(25, fr))
    expect(towers.nth(1)).to_contain_text("5 jours" if fr else "5 days")
    expect(towers.nth(0)).to_contain_text("2 jours" if fr else "2 days")
    expect(towers.nth(2)).to_contain_text("3 jours" if fr else "3 days")
    expect(towers.nth(3)).to_contain_text("6 jours" if fr else "6 days")
    wait_saved(p, 5)
    p.reload()
    expect(date).to_have_text(day(25, fr))
    t("space-home").click()
    expect(t("launch-trial")).to_have_count(0)
    expect(p.locator(".fs-card")).to_have_count(1)
    p.locator(".fs-card").click()
    expect(date).to_have_text(day(25, fr))


def compare_saved(p):
    t = p.get_by_test_id
    t("space-more").click()
    t("space-fork").click()
    expect(t("space-title")).to_contain_text("Plan B")
    p.locator(".fp-edit button").last.click()
    expect(p.locator(".fp-date")).to_have_text("27 mai")
    saved = wait_saved(p, 7, 2)
    t("space-more").click()
    t("space-compare").click()
    split = t("compare-split-canvas")
    expect(split).to_contain_text("26 mai")
    expect(split).to_contain_text("27 mai")
    divider = t("compare-split-divider")
    expect(divider).to_have_attribute("aria-valuenow", "50")
    for pos in (0, 100, 50):
        t(f"compare-split-{pos}").click()
        expect(divider).to_have_attribute("aria-valuenow", str(pos))
    divider.press("Home")
    expect(divider).to_have_attribute("aria-valuenow", "0")
    divider.press("ArrowRight")
    expect(divider).to_have_attribute("aria-valuenow", "5")
    p.wait_for_timeout(350)
    assert read_saved(p) == saved, "Comparing the saved spaces wrote new data"
    p.keyboard.press("Escape")
    expect(split).to_have_count(0)
    expect(p.locator(".fp-date")).to_have_text("27 mai")
    assert read_saved(p) == saved, "Closing comparison changed the saved spaces"


def locked(p, _fr, _mobile):
    t = p.get_by_test_id
    open_plan(p, True)
    date, extra = p.locator(".fp-date"), p.locator(".fp-edit button").last

    def lock():
        t("space-more").click()
        t("space-lock").click()

    # A canceled preview must not open again when the same project's lock changes back.
    t("seek-date").click()
    expect(t("seek-slider")).to_be_visible()
    expect(date).to_have_text("24 mai")
    lock()
    expect(t("seek-slider")).to_have_count(0)
    expect(date).to_have_text("25 mai")
    lock()
    expect(t("seek-date")).to_be_visible()
    expect(t("seek-slider")).to_have_count(0)
    expect(date).to_have_text("25 mai")
    lock()
    expect(extra).to_be_disabled()
    expect(t("seek-date")).to_have_count(0)
    extra.scroll_into_view_if_needed()
    bounds = extra.bounding_box()
    assert bounds is not None
    p.mouse.click(bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2)
    expect(date).to_have_text("25 mai")
    # Views remain available in a locked project, but their edits do not.
    p.locator(".fp-view-trigger").click()
    p.get_by_role("menuitemradio", name="Diagramme", exact=True).click()
    expect(p.locator(".fp-graph")).to_be_visible()
    p.locator(".fp-view-trigger").click()
    p.get_by_role("menuitemradio", name="Blocs", exact=True).click()
    expect(p.locator(".fp-tower").first).to_be_disabled()
    lock()
    expect(extra).to_be_enabled()
    expect(date).to_have_text("25 mai")
    extra.click()
    expect(date).to_have_text("26 mai")
    after = wait_saved(p, 6)
    p.keyboard.down("Backslash")
    old = t("hold-before-surface")
    expect(old.locator(".fp-edit button").last).to_be_disabled()
    expect(old.locator(".fp-date")).to_have_text("25 mai")
    expect(old.get_by_test_id("seek-date")).to_have_count(0)
    p.wait_for_timeout(350)
    assert read_saved(p) == after, "The prior version is view-only"
    p.keyboard.up("Backslash")
    expect(date).to_have_text("26 mai")
    p.reload()
    expect(date).to_have_text("26 mai")
    compare_saved(p)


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
                    ctx.add_init_script(f"localStorage.setItem('forma-theme', '{theme}')")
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
                    scenario(p, lang.startswith("fr"), width < 400)
                    assert not errors, errors
                    print("PASS", scenario.__name__, width, lang, flush=True)
                finally:
                    ctx.close()
        finally:
            browser.close()


if __name__ == "__main__":
    run()
