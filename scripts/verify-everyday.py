#!/usr/bin/env python3
"""Opt-in, offline checks: python3 scripts/verify-everyday.py [--dist dist] [--shots DIR]."""
import argparse
import re
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ORIGIN = "http://127.0.0.1:5178/"
DAY = {
    "fr": ("Demain, je dois poster ma démo à 18 h. Montage 90 min, sous-titres 30 min, "
           "export 25 min, publication 10 min. Je suis en réunion de 16 h à 16 h 30."),
    "en": ("Send by 6 pm tomorrow. Edit 90 min, captions 30 min, export 25 min, "
           "publish 10 min. Meeting from 4 pm to 4:30 pm."),
}


def in_bounds(page, target):
    """Check actual control bounds as overflow:clip can conceal a broken layout."""
    expect(target).to_be_visible()
    target.scroll_into_view_if_needed()
    expect(target).to_be_in_viewport(ratio=0.95)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    box = target.bounding_box()
    assert box and box["x"] >= -1 and box["x"] + box["width"] <= page.viewport_size["width"] + 1, box


def latest_start(page, lang, shot):
    t = page.get_by_test_id
    fr = lang == "fr"
    prompt = t("forma-home-input")
    prompt.fill(DAY[lang])
    prompt.press("Enter")
    planner = t("forma-day-planner")
    start = planner.get_by_label("Début" if fr else "Start", exact=True)
    split = planner.get_by_role("checkbox", name="Fractionnement autorisé" if fr else "Allow task splitting")
    expect(start).to_have_value("")
    expect(t("day-calendar")).to_have_count(0)
    expect(t("day-latest-start")).to_contain_text("14:55")
    action = t("day-use-latest")
    expect(action).to_have_accessible_name(re.compile(r"14:55"))
    in_bounds(page, action)
    shot("proposal")
    action.press("Enter")
    expect(start).to_be_focused()
    expect(start).to_have_value("14:55")
    expect(planner).to_contain_text("Juste à temps" if fr else "Right on time")
    expect(planner).to_contain_text("18:00")
    with page.expect_download() as downloaded:
        t("day-calendar").click()
    ics = Path(downloaded.value.path()).read_text()
    slots = re.findall(r"DTSTART:(\d{8})T(\d{6})\s+DTEND:\1T(\d{6})", ics)
    assert ics.count("BEGIN:VEVENT") == ics.count("CLASS:PRIVATE") == 5
    assert len({date for date, _, _ in slots}) == 1
    assert [(a, b) for _, a, b in slots] == [
        ("145500", "160000"), ("163000", "165500"), ("165500", "172500"),
        ("172500", "175000"), ("175000", "180000"),
    ], slots
    page.reload()
    expect(start).to_have_value("14:55")
    start.fill("14:56")
    expect(planner).to_contain_text("18:01")
    expect(planner).to_contain_text("1 min de retard" if fr else "1 min late")
    expect(action).to_have_count(0)
    start.fill("")
    split.uncheck()
    expect(t("day-latest-start")).to_contain_text("14:30")
    expect(start).to_have_value("")
    action.click()
    expect(start).to_have_value("14:30")
    expect(planner).to_contain_text("17:35")
    shot("unsplit")
    limit = planner.get_by_label("Limite" if fr else "Deadline", exact=True)
    limit.fill("00:00")
    expect(limit).not_to_have_attribute("aria-invalid", "true")
    end = planner.locator('.dy-block input[type="time"]').last
    end.fill("00:00")
    expect(end).not_to_have_attribute("aria-invalid", "true")


def quotes(page, lang, shot):
    t = page.get_by_test_id
    fr = lang == "fr"
    form = t("manual-quotes")
    submit = form.get_by_role("button", name="Comparer" if fr else "Compare", exact=True)
    limit = form.get_by_label("Jours maximum" if fr else "Maximum days", exact=True)
    add = form.get_by_role("button", name="Ajouter une offre" if fr else "Add offer", exact=True)
    error = form.get_by_role("alert")

    def reject(field):
        submit.press("Enter")
        expect(field).to_be_focused()
        expect(field).to_have_attribute("aria-invalid", "true")
        expect(error).to_be_visible()
        expect(field).to_have_attribute("aria-describedby", re.compile(r"\S+"))
        message = " ".join(error.inner_text().split())
        assert message, "Missing correction text"
        expect(field).to_have_accessible_description(re.compile(re.escape(message)))
        in_bounds(page, field)

    def offer(index, name, amount, days):
        for key, value in [("name", name), ("amount", amount), ("days", days)]:
            t(f"quote-{key}-{index}").fill(value)

    expect(t("start-quotes")).not_to_be_visible()
    t("show-examples").press("Enter")
    t("start-quotes").press("Enter")
    reject(t("quote-name-0"))
    offer(0, "Nova", "210", "3")
    offer(1, "nova", "205", "4")
    reject(t("quote-name-1"))
    t("quote-name-1").fill("Atlas")
    amount = t("quote-amount-1")
    for bad in ("$205" if fr else "€205", "2,3456"):
        amount.fill(bad)
        reject(amount)
    shot("correction")
    amount.fill("205")
    t("quote-days-1").fill("2.5")
    reject(t("quote-days-1"))
    t("quote-days-1").fill("4")
    limit.fill("-1")
    reject(limit)
    limit.fill("3")
    add.press("Enter")
    expect(t("quote-name-2")).to_be_focused()
    offer(2, "Remove me", "1", "1")
    add.press("Enter")
    expect(t("quote-name-3")).to_be_focused()
    offer(3, "Orbe", "250", "3")
    form.get_by_role("button", name=re.compile(r"Retirer.+3" if fr else r"Remove offer 3")).press("Enter")
    expect(t("quote-name-2")).to_be_focused()
    expect(t("quote-name-2")).to_have_value("Orbe")
    expect(t("quote-name-3")).to_have_count(0)
    form.get_by_role("button", name="Fermer" if fr else "Close", exact=True).click()
    t("show-examples").click()
    t("start-quotes").click()
    expect(limit).to_have_value("3")
    expect(t("quote-amount-2")).to_have_value("250")
    expect(t("quote-name-1")).to_have_value("Atlas")
    in_bounds(page, submit)
    limit.press("Enter")
    verdict = t("quote-decision").locator(".fq-verdict")
    expect(verdict).to_contain_text("Nova")
    expect(verdict).to_contain_text("210")
    expect(t("quote-days")).to_have_value("3")
    t("quote-days").press("ArrowUp")
    expect(verdict).to_contain_text("Atlas")
    expect(verdict).to_contain_text("205")
    t("quote-days").press("ArrowDown")
    expect(verdict).to_contain_text("Nova")
    page.reload()
    expect(verdict).to_contain_text("Nova")
    expect(t("quote-days")).to_have_value("3")
    shot("decision")


def sample(page, lang, shot):
    t = page.get_by_test_id
    t("source-attach-btn").first.click()
    t("source-attach-sample").click()
    t("source-suggested-action").click()
    expect(page.locator("main")).to_contain_text("25 mai")
    t("space-more").click()
    t("surface-sample-followup").click()
    t("impact-preview-btn").click()
    hero = t("impact-hero-date")
    apply = t("impact-apply-btn")
    bar = t("impact-plan-bar")
    expect(hero).to_contain_text("27 mai")
    expect(t("impact-hero-delta")).to_contain_text("+2 j")
    t("impact-aim-earliest").click()
    expect(hero).to_contain_text("25 mai")
    flag = t("impact-release-flag")
    flag.press("ArrowLeft")
    expect(hero).to_contain_text("24 mai")
    expect(t("impact-hero-delta")).to_contain_text("Impossible")
    expect(t("impact-constraint-note")).to_contain_text("25 mai")
    expect(apply).to_be_disabled()
    shot("blocked")
    flag.press("ArrowRight")
    expect(hero).to_contain_text("25 mai")
    expect(apply).to_be_enabled()
    apply.click()
    expect(bar).to_have_attribute("data-status", "applied")
    expect(bar).to_contain_text("10 j")
    t("impact-undo-btn").click()
    expect(bar).to_contain_text("8 j")
    expect(hero).to_contain_text("25 mai")
    expect(t("impact-preview-btn")).to_be_visible()


def exercise(browser, case, lang, width, assets, shots):
    name = f"{case.__name__}-{lang}-{width}"
    mobile = width == 320
    theme = "light" if mobile else "dark"
    context = browser.new_context(viewport={"width": width, "height": 760 if mobile else 800},
                                  locale="fr-FR" if lang == "fr" else "en-US", timezone_id="Europe/Paris",
                                  color_scheme=theme, reduced_motion="reduce" if mobile else "no-preference",
                                  service_workers="block")
    errors = []

    def offline(route):
        req = route.request
        path = urlparse(req.url).path.lstrip("/") or "index.html"
        if req.method == "GET" and req.url.startswith(ORIGIN):
            if path in assets:
                return route.fulfill(path=assets[path])
            if path == "api/live/status":
                return route.fulfill(json={"available": False, "statelessProxy": True,
                                           "provider": "none", "model": "demo", "models": []})
        errors.append(f"Unexpected request: {req.method} {path}")
        route.abort()

    try:
        # Everything, even the main document, is served from the local build. No port is opened.
        context.route("**/*", offline)
        page = context.new_page()
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.set_default_timeout(6500)
        page.goto(ORIGIN)
        expect(page.get_by_test_id("forma-home-input")).to_be_visible()
        expect(page.locator("html")).to_have_attribute("data-theme", theme)

        def shot(stage):
            if shots:
                page.screenshot(path=shots / f"{name}-{stage}.png", animations="disabled")

        page.get_by_test_id("space-more").click()
        mode = page.get_by_test_id("forma-offline-setting")
        expect(mode).to_have_text(re.compile("Travailler hors ligne|Work offline"))
        mode.click()
        expect(page.get_by_test_id("forma-home-canvas")).to_contain_text(re.compile("hors ligne|offline", re.I))
        case(page, lang, shot)
        assert not errors, errors
        print("PASS", name, flush=True)
    except Exception as exc:
        print("FAIL", name, str(exc)[:780], errors, flush=True)
        if shots:
            page.screenshot(path=shots / f"{name}-failure.png")
        return False
    finally:
        context.close()
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=Path(__file__).resolve().parents[1] / "dist")
    parser.add_argument("--shots", type=Path)
    parser.add_argument("--case", choices=["latest_start", "quotes", "sample"])
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    assets = {f.relative_to(args.dist).as_posix(): f for f in args.dist.rglob("*") if f.is_file() and not f.is_symlink()}
    assert "index.html" in assets, "Build the production app first"
    cases = [(latest_start, "fr", 320), (latest_start, "en", 1280),
             (quotes, "fr", 320), (quotes, "en", 1280), (sample, "fr", 1280)]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-background-networking", "--disable-sync"])
        try:
            checks = [exercise(browser, case, lang, width, assets, args.shots)
                      for case, lang, width in cases if not args.case or case.__name__ == args.case]
        finally:
            browser.close()
    print(f"{sum(checks)}/{len(checks)} passed")
    return 0 if all(checks) else 1


if __name__ == "__main__":
    raise SystemExit(main())
