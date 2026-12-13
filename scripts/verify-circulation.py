#!/usr/bin/env python3
"""Two existing tools, no provider. Build first; see verify-client.py for dist/proof paths."""
import importlib.util
import json
import os
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

spec = importlib.util.spec_from_file_location("client", Path(__file__).with_name("verify-client.py"))
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)
client.MOCK = True

def surfaces(lang):
    source='root = Surface([sheet])\n$line = ""\n$note = "RAW-HIDDEN-713"\nsheet = DataTable("Mes encres", ["Pigment", "Volume", "Masse"], [one, two, three], $line)\none = TableRow("ink-a", ["Garance", "12 mL","2 kg"])\ntwo = TableRow("ink-b", ["Indigo", "25 mL","19 kg"])\nthree = TableRow("ink-c", ["Ocre", "200 mL","51 kg"])'
    table='root = Surface([batch])\n$row = ""\nbatch = DataTable("Essais sur coton", ["Lot","Volume"], [a1,a2,a3], $row)\na1 = TableRow("trial-a", ["Bleu","10 mL"])\na2 = TableRow("trial-b", ["Bleu","0,012 L"])\na3 = TableRow("trial-c", ["Rouge","0,020 L"])'
    deck='root = Surface([deck])\n$deck = ""\ndeck = ReviewDeck("Vocabulaire", [{question:"Quel pigment pour le bleu ?", answer:"Bleu guède"},{question:"Quel pigment pour le rouge ?", answer:"Garance"}], $deck, "'+lang+'")'
    return source,table,deck

def clean_page(browser, url, width, height, theme, reduced):
    context = browser.new_context(
        viewport={"width": width, "height": height}, color_scheme=theme,
        locale="fr-FR" if width < 980 else "en-US", service_workers="block",
        has_touch=width < 780, reduced_motion="reduce" if reduced else "no-preference")
    page = context.new_page()
    page.set_default_timeout(5000)
    # Serve assets locally only; control both AI-looking responses ourselves.
    context.route("**/*", lambda route: route.continue_() if
                  urlparse(route.request.url).netloc == urlparse(url).netloc
                  and route.request.method == "GET" else route.abort())
    route = {"origin": "https://api.thesys.dev", "provider": "openui-gateway", "model": "test-local",
             "source": "env", "revision": "0192abcd0192abcd0192abcd0192abcd"}
    page.route("**/api/live/status", lambda req: req.fulfill(json={
        "available": True, "provider": route["provider"], "model": route["model"], "models": [route["model"]],
        "source": "env", "statelessProxy": True, "reviewedRoute": route,
        "supportsApprovedField": True, "supportsApprovedVariant": True}))
    client.configure(page, url, "fr" if width < 980 else "en", theme)
    return page


def sandbox_two(page, source, target, title):
    writes, problems, turns = [], [], [source, target]

    def stream(route):
        if not turns:
            problems.append("Unexpected third generation")
            route.abort()
            return
        body = "event: delta\ndata: " + json.dumps({"delta": turns.pop(0)}) + "\n\nevent: done\ndata: {}\n\n"
        route.fulfill(content_type="text/event-stream", body=body)

    page.route("**/api/live", stream)
    page.on("pageerror", lambda error: problems.append(str(error)))
    page.on("request", lambda request: writes.append(request.method)
            if request.method not in ("GET", "HEAD") else None)
    client.choose_mode(page, live=True)
    client.submit(page, "Mes encres")
    cell = page.locator('[data-row-id="ink-b"] [data-table-column="1"]')
    expect(cell).to_have_text("25 mL")
    cell.click()
    expect(cell).to_have_attribute("data-picked", "true")
    client.home(page)
    client.submit(page, title)
    return writes, problems


def storage(page):
    return page.evaluate("JSON.parse(localStorage.getItem('forma-workspaces-v1') || '[]')")


def pick(page, text):
    t = page.get_by_test_id
    t("field-pickup").click()
    panel = t("workspace-mention-menu")
    panel.get_by_role("option").click()
    expect(t("workspace-facts")).to_be_visible()
    assert not any(x in panel.inner_text() for x in ["RAW-HIDDEN", "Garance", "Ocre", "ink-b", "51 kg"])
    expect(t("workspace-facts-join")).to_be_disabled()
    fact = t("workspace-fact").filter(has_text=text).filter(has=page.locator("input:enabled"))
    expect(fact).to_have_count(1)
    fact.first.click()
    expect(t("workspace-facts-join")).to_be_enabled()
    expect(panel.locator("input:checked")).to_have_count(1)
    assert client.width_ok(page)


def exercise(browser, url, width, height, theme, table):
    page = clean_page(browser, url, width, height, theme, width == 320)
    source, samples, cards = surfaces("fr" if width < 980 else "en")
    title = "Essais sur coton" if table else "Vocabulaire"
    writes, problems = sandbox_two(page, source, samples if table else cards, title)
    t = page.get_by_test_id
    try:
        if table:
            cell = page.locator('[data-row-id="trial-b"] [data-table-column="1"]')
            cell.click()
            edit = t("table-edit-open")
            form = t("table-row-editor")
            inputs = form.locator("input")
            before, after, chosen = "0,012 L", "0,025 L" if width < 980 else "0.025 L", "25 mL"
        else:
            cell = t("deck-flip").locator(".rd-face[data-face=answer]")
            edit = t("review-deck").locator(".rd-tools button").last
            form = page.locator("form.rd-editor")
            inputs = form.locator("textarea")
            before, after, chosen = "Bleu guède", "Indigo", "Indigo"
        expect(cell).to_have_text(before)
        # Selecting the second identically named row is an earlier, debounced save.
        # Make it observable first; cancelling the picker must then change nothing.
        if table:
            page.wait_for_function("""() => JSON.parse(localStorage.getItem('forma-workspaces-v1') || '[]')
                  .some(item => item.state?.$row === 'trial-b')""", timeout=3000)
        edit.click()
        neighbor, field = inputs.nth(0), inputs.nth(1)
        neighbor.fill("Essai bleu")
        field.focus()
        expect(field).to_have_value(before)
        expect(t("field-pickup")).to_have_count(1)
        assert len(writes) == 2
        start = storage(page)
        assert len(start) == 2
        pick(page, chosen)
        page.keyboard.press("Escape")
        expect(t("workspace-mention-menu")).to_have_count(0)
        expect(field).to_have_value(before)
        assert storage(page) == start
        pick(page, chosen)
        expect(t("workspace-facts-after")).to_have_text(after)
        t("workspace-facts-join").click()
        expect(field).to_have_value(after)
        expect(field).to_be_focused()
        expect(neighbor).to_have_value("Essai bleu")
        assert storage(page) == start
        form.locator('button[type="submit"]').click()
        expect(cell).to_have_text(after)
        saved = storage(page)
        assert len(saved) == 2
        origin = next(w for w in start if "RAW-HIDDEN" in w["code"])
        assert origin in saved
        result = next(w for w in saved if w["id"] != origin["id"])
        assert result.get("localOnly") and "RAW-HIDDEN" not in json.dumps(result)
        written = result["code"] if table else result["state"]["$deck"]
        assert "Essai bleu" in written and after in written
        if table:
            expect(page.locator('[data-row-id="trial-a"] [data-table-column="1"]')).to_have_text("10 mL")
        t("space-undo").click()
        expect(cell).to_have_text(before)
        if t("space-redo").count():
            t("space-redo").click()
        else:
            for action in ("space-more", "space-history", "history-redo"):
                t(action).click()
        expect(cell).to_have_text(after)
        page.reload()
        if page.locator(".fs-card").count():
            page.locator(".fs-card").filter(has_text=title).first.click()
        expect(cell).to_have_text(after)
        assert len(writes) == 2 and len(storage(page)) == 2
        assert origin in storage(page)
        assert not problems, problems
        assert client.width_ok(page)
        client.shot(page, "after-" + str(width))
        print("PASS", title, width, after, "no extra workspace or request")
    finally:
        page.context.close()


if __name__ == "__main__":
    with client.serve() as base, sync_playwright() as driver:
        with driver.chromium.launch(channel=os.environ.get("CHROME_CHANNEL", "chrome"), headless=True,
                                    args=["--disable-background-networking", "--disable-sync", "--no-first-run"]) as b:
            exercise(b, base, 390, 844, "light", True)
            exercise(b, base, 320, 632, "dark", False)
            exercise(b, base, 1280, 820, "dark", True)
