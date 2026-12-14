#!/usr/bin/env python3
"""Concept gate for the four Burn The Chat concepts on the compiled app.

Scenarios
  01 matrix  Tipping points: the robustness headline names a criterion and a
             share; the matching weight slider moves by keyboard until the
             displayed share reaches that share, and the leader must change
             exactly then (never earlier). When the shipped weights are robust
             on every criterion, the matrix's own priority preset is applied
             first so the instrument has a vulnerable leader to describe. The
             moved weight survives reload.
  02 intent  First-run home: typing a day sentence renders an intent preview
             with the 18:00 deadline and a finish time; Enter keeps a
             DayPlanner whose deadline and finish match the preview.
  03 ledger  The "My spending" starter leads with safe to spend: budget 900,
             three synthetic expenses, an equation and a pace chart; the
             planned-purchase form or chip is used when the build ships one.
             Everything survives reload.
  04 today   First-run home: the example morning creates three spaces, the
             briefing h1 carries a clickable clause, and moving a leftover
             loop to today can be undone, redone and survives reload.

Every concept runs at 1440x900, 1280x800 and 420x844 in both themes, plus one
prefers-reduced-motion pass at 1440x900 dark. Each run requires zero console
errors, page errors, failed requests and outgoing requests, asserts veto 1
(floating dock or toast never covers a control, at rest and after scrolling to
the bottom) and writes at least one screenshot.

Screenshots: $FORMA_CONCEPT_SHOTS, or a fresh temp dir printed at the end.
They are named NN-<concept>-<theme>-<width>.png; extra captures append
-kept, -reload or -reduce. Nothing is ever written inside the repository.

Usage
  python3 scripts/verify-concepts.py --self-check
  python3 scripts/verify-concepts.py
  python3 scripts/verify-concepts.py --only matrix
  python3 scripts/verify-concepts.py --only ledger,today --viewport 420x844
  FORMA_CONCEPT_SHOTS=~/forma-concepts python3 scripts/verify-concepts.py

Requires a production build: only dist/ is served, nothing else is fetched.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
THEMES = ("dark", "light")
VIEWPORTS = ((1440, 900), (1280, 800), (420, 844))
CONCEPT_ORDER = ("matrix", "intent", "ledger", "today")
CONCEPT_NUMBER = {"matrix": 1, "intent": 2, "ledger": 3, "today": 4}
REDUCED_VIEWPORT = (1440, 900)
LOCAL_STATUS = {"available": False, "statelessProxy": False, "provider": "none"}

INTENT_SENTENCE = "Can I finish my video by 18:00? Editing 90 min, subtitles 30 min, export 25 min"
EXPENSES = (("12.40", "groceries"), ("27.75", "transport"), ("45.10", "bills"))
BUDGET = "900"
PLAN_AMOUNT = "120"

_MODULES = {}


# --------------------------------------------------------------------------- #
# Shared helpers from the existing gates (loaded lazily so --help stays fast)
# --------------------------------------------------------------------------- #
def _module(key, path):
    cached = _MODULES.get(key)
    if cached is not None:
        return cached
    spec = importlib.util.spec_from_file_location("forma_" + key, path)
    if spec is None or spec.loader is None:
        raise SystemExit("Cannot import " + str(path))
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    _MODULES[key] = module
    return module


def live():
    """verify-live helpers: home canvas, offline mode, settle, occlusion, rAF."""
    return _module("live", ROOT / "scripts" / "verify-live.py")


def utility():
    """verify-utility server: serves dist/ on an ephemeral loopback port."""
    return _module("utility", ROOT / "scripts" / "verify-utility.py")


# --------------------------------------------------------------------------- #
# Signals: console, page errors, failed requests, outgoing requests
# --------------------------------------------------------------------------- #
class Signals:
    """Everything a concept run must leave at zero."""

    def __init__(self) -> None:
        self.console = []
        self.errors = []
        self.failed = []
        self.outgoing = []

    def attach(self, page) -> None:
        page.on("console", self._console)
        page.on("pageerror", lambda error: self.errors.append(str(error)))
        page.on("requestfailed", self._request_failed)

    def _console(self, message) -> None:
        if message.type == "error":
            self.console.append(message.text)

    def _request_failed(self, request) -> None:
        # A reload aborts in-flight lazy chunks; the live gate ignores those too.
        if request.failure != "net::ERR_ABORTED":
            self.failed.append(request.method + " " + request.url + " (" + str(request.failure) + ")")

    def problems(self):
        return (
            ["console: " + text for text in self.console]
            + ["page error: " + text for text in self.errors]
            + ["failed request: " + text for text in self.failed]
            + self.outgoing
        )


def route_request(route, base, signals) -> None:
    """Local-first: only the compiled build answers, and only from its own port."""
    request = route.request
    if not request.url.startswith(base):
        signals.outgoing.append("outgoing request " + request.method + " " + request.url)
        return route.fulfill(status=200, content_type="text/plain", body="")
    if urlparse(request.url).path == "/api/live/status":
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(LOCAL_STATUS))
    return route.continue_()


def launch_browser(playwright):
    """System Chrome first (same engine as the other gates), bundled Chromium next."""
    args = ["--disable-gpu", "--disable-background-networking", "--disable-sync"]
    try:
        return playwright.chromium.launch(channel="chrome", headless=True, args=args)
    except Exception:
        return playwright.chromium.launch(headless=True, args=args)


def open_page(browser, base, theme, viewport, reduced):
    context = browser.new_context(
        viewport={"width": viewport[0], "height": viewport[1]},
        color_scheme=theme,
        reduced_motion="reduce" if reduced else "no-preference",
        locale="en-US",
        timezone_id="Europe/Paris",
        service_workers="block",
    )
    context.add_init_script(
        "try{localStorage.setItem('forma-theme','%s');localStorage.setItem('forma-language','en');}catch(e){}" % theme
    )
    signals = Signals()
    context.route("**/*", lambda route: route_request(route, base, signals))
    page = context.new_page()
    signals.attach(page)
    page.set_default_timeout(12000)
    page.goto(base, wait_until="load")
    page.wait_for_function("(theme) => document.documentElement.dataset.theme === theme", arg=theme)
    return context, page, signals


# --------------------------------------------------------------------------- #
# Small text utilities
# --------------------------------------------------------------------------- #
def squash(text) -> str:
    return " ".join((text or "").replace("\u202f", " ").replace("\u00a0", " ").split())


def snippet(page, limit=240) -> str:
    try:
        return squash(page.locator("body").inner_text())[:limit]
    except Exception:
        return "(no body text)"


def ui_lang(page) -> str:
    lang = page.evaluate("document.documentElement.lang || 'en'")
    return "fr" if str(lang).lower().startswith("fr") else "en"


def settle(page) -> None:
    live().settle_animations(page)
    live().wait_two_raf(page)


def capture(page, shots, name) -> None:
    live().settle_animations(page)
    width, height = page.viewport_size["width"], page.viewport_size["height"]
    overflow = page.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1")
    assert not overflow, "horizontal overflow at %dx%d" % (width, height)
    file = name if name.endswith(".png") else name + ".png"
    page.screenshot(path=str(shots / file), full_page=False)


# --------------------------------------------------------------------------- #
# Geometric veto 1: no floating chrome on top of a control
# --------------------------------------------------------------------------- #
FLOATING_JS = """() => {
  const scroller = document.querySelector('main')?.parentElement ?? document.scrollingElement ?? document.documentElement;
  const box = scroller.getBoundingClientRect();
  const viewport = {
    top: Math.max(0, box.top), bottom: Math.min(innerHeight, box.bottom),
    left: 0, right: innerWidth,
  };
  const article = document.querySelector('article');
  const surface = article && article.getClientRects().length
    ? article
    : (document.querySelector('[data-testid="forma-home-canvas"]') ?? document.body);
  const chrome = [];
  const add = (el, label) => {
    if (!el) return;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    chrome.push({ label, rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right } });
  };
  add(document.querySelector('.forma-dock-shell'), 'command dock');
  add(document.querySelector('[data-testid="forma-toast"]'), 'toast');
  const issues = [];
  const controls = [...surface.querySelectorAll('input[type="range"], [role="slider"], button')];
  for (const el of controls) {
    if (el.closest('.forma-dock-shell, [data-testid="forma-toast"]')) continue;
    if (el.closest('[inert]')) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const visible = {
      top: Math.max(r.top, viewport.top), bottom: Math.min(r.bottom, viewport.bottom),
      left: Math.max(r.left, viewport.left), right: Math.min(r.right, viewport.right),
    };
    if (visible.bottom - visible.top <= 1 || visible.right - visible.left <= 1) continue;
    for (const item of chrome) {
      const w = Math.min(visible.right, item.rect.right) - Math.max(visible.left, item.rect.left);
      const h = Math.min(visible.bottom, item.rect.bottom) - Math.max(visible.top, item.rect.top);
      if (w > 1 && h > 1) {
        const name = (el.getAttribute('aria-label') || el.textContent || el.tagName).replace(/\\s+/g, ' ').trim().slice(0, 40);
        issues.push(name + ' hidden by ' + item.label + ' (' + Math.round(w) + 'x' + Math.round(h) + 'px)');
      }
    }
  }
  return issues;
}"""

SCROLL_JS = """(where) => {
  const scroller = document.querySelector('main')?.parentElement ?? document.scrollingElement ?? document.documentElement;
  scroller.scrollTo({ top: where === 'bottom' ? scroller.scrollHeight : 0, behavior: 'instant' });
  return { top: scroller.scrollTop, height: scroller.scrollHeight };
}"""


def assert_no_floating_overlap(page, label) -> None:
    """Veto 1, control by control, at rest and after scrolling to the bottom."""
    page.evaluate(SCROLL_JS, "top")
    live().wait_two_raf(page)
    at_rest = page.evaluate(FLOATING_JS)
    assert at_rest == [], "veto 1 (%s, at rest): %s" % (label, at_rest)
    page.evaluate(SCROLL_JS, "bottom")
    live().wait_two_raf(page)
    at_bottom = page.evaluate(FLOATING_JS)
    page.evaluate(SCROLL_JS, "top")
    live().wait_two_raf(page)
    assert at_bottom == [], "veto 1 (%s, scrolled to bottom): %s" % (label, at_bottom)


def assert_surface_clear(page, label, tool) -> None:
    assert_no_floating_overlap(page, label)
    if tool:
        live().assert_zero_dock_occlusion(page, label)


# --------------------------------------------------------------------------- #
# 01 matrix: tipping point on the displayed share
# --------------------------------------------------------------------------- #
MATRIX_JS = """(label) => {
  const sliders = [...document.querySelectorAll('article input[type="range"], article [role="slider"]')];
  const slider = sliders.find((node) => node.getAttribute('aria-label') === label);
  if (!slider) return null;
  const box = slider.closest('[data-matrix-criterion]') ?? slider.parentElement?.parentElement ?? slider.parentElement;
  const read = (selector) => (box?.querySelector(selector)?.textContent ?? '').replace(/\\s+/g, ' ').trim();
  return {
    raw: Number(slider.value), min: Number(slider.min), max: Number(slider.max),
    step: Number(slider.step) || 5,
    share: read('.matrix-criterion-share'),
    tip: read('.matrix-tip-label'),
    valueText: slider.getAttribute('aria-valuetext') || '',
  };
}"""

LEADER_JS = """() => {
  const rows = [...document.querySelectorAll('article [data-candidate-id]')].map((el) => {
    const radio = el.matches('[role="radio"]') ? el : el.querySelector('[role="radio"]');
    const order = Number.parseFloat(el.style.order || radio?.style.order || 'NaN');
    return {
      id: el.getAttribute('data-candidate-id') || radio?.getAttribute('data-candidate-id') || '',
      name: (radio?.getAttribute('aria-label') || el.getAttribute('aria-label') || el.textContent || '')
        .split(',')[0].replace(/\\s+/g, ' ').trim(),
      order: Number.isFinite(order) ? order : null,
      flagged: el.getAttribute('data-leader') === 'true' || radio?.getAttribute('data-leader') === 'true',
      checked: radio?.getAttribute('aria-checked') === 'true',
    };
  });
  if (!rows.length) return null;
  const ranked = rows.filter((row) => row.order !== null).sort((a, b) => a.order - b.order);
  return { leader: rows.find((row) => row.flagged) ?? ranked[0] ?? null, rows };
}"""

HEADLINE_EN = re.compile(r"holds while (.+?) stays (under|over) (\d{1,3})\s*%", re.I)
HEADLINE_FR = re.compile(r"tient tant que (.+?) reste (sous|au-dessus de) (\d{1,3})\s*%", re.I)
TIPPING_COPY = re.compile(r"holds while|tient tant que", re.I)
ROBUST_COPY = re.compile(r"No single weight change can flip|Aucun changement de poids isolé", re.I)
TIP_EN = re.compile(r"^(.+?) leads (above|below) (\d{1,3})\s*%", re.I)
TIP_FR = re.compile(r"^(.+?) passe devant (au-dessus de|en dessous de) (\d{1,3})\s*%", re.I)
SHARE_RE = re.compile(r"(\d{1,3})\s*%")


def percent_of(text, concept, what) -> int:
    match = SHARE_RE.search(squash(text))
    assert match, "%s: %s shows no percentage (%r)" % (concept, what, text)
    return int(match.group(1))


def read_headline(page) -> str:
    return squash(page.evaluate("() => document.querySelector('.matrix-headline')?.innerText || ''"))


def headline_with_tipping(page, concept, notes) -> str:
    """Return a headline that names a tipping point.

    The shipped laptop ranking is robust on every criterion, and the surface says
    so honestly ("No single weight change can flip this ranking."). To still
    verify the tipping arithmetic and the exact crossing, use the matrix's own
    priority presets (the same in-surface control the live gate uses) until the
    leader is vulnerable, then test the headline that instrument now describes.
    """
    headline = read_headline(page)
    if TIPPING_COPY.search(headline):
        return headline
    assert ROBUST_COPY.search(headline), "%s: unexpected matrix headline %r" % (concept, headline)
    labels = page.evaluate(
        """() => [...document.querySelectorAll('article .matrix-criterion-label')]
            .map((el) => (el.textContent || '').replace(/\\s+/g, ' ').trim()).filter(Boolean)"""
    )
    assert labels, "%s: the matrix lists no criterion label to emphasize" % concept
    for label in labels:
        pill = page.locator("article button").filter(
            has_text=re.compile(r"^\s*" + re.escape(label) + r"\s*$", re.I)
        )
        if pill.count() == 0:
            continue
        pill.last.click()
        settle(page)
        headline = read_headline(page)
        if TIPPING_COPY.search(headline):
            notes.append(
                "matrix: the shipped ranking holds on every weight; the gate applied the %r priority preset "
                "to reach a vulnerable leader" % label
            )
            return headline
    raise AssertionError(
        "%s: the matrix never produced a tipping headline, even after its priority presets (last: %r)"
        % (concept, headline)
    )


def parse_headline(text, concept):
    for pattern, lang in ((HEADLINE_EN, "en"), (HEADLINE_FR, "fr")):
        match = pattern.search(text)
        if match:
            direction = "up" if match.group(2).lower() in ("under", "sous") else "down"
            return {"criterion": squash(match.group(1)), "direction": direction,
                    "share": int(match.group(3)), "lang": lang}
    raise AssertionError(
        "%s: no tipping headline ('holds while <criterion> stays under/over N%%'); headline was %r" % (concept, text)
    )


def weight_label(criterion, lang) -> str:
    return ("Poids de " if lang == "fr" else "") + criterion + ("" if lang == "fr" else " weight")


def read_criterion(page, label):
    info = page.evaluate(MATRIX_JS, label)
    assert info, "matrix: no criterion slider labelled %r (found: %s)" % (label, slider_labels(page))
    return info


def read_leader(page):
    data = page.evaluate(LEADER_JS)
    assert data, "matrix: no candidate row (data-candidate-id) found; page says: %s" % snippet(page)
    assert data.get("leader"), (
        "matrix: cannot tell the leader: no row carries data-leader or an inline rank order "
        "(rows: %s)" % data.get("rows")
    )
    return data["leader"]


def slider_labels(page):
    return page.evaluate(
        """() => [...document.querySelectorAll('article input[type="range"], article [role="slider"]')]
            .map((node) => node.getAttribute('aria-label') || '')"""
    )


def step_weight(page, slider, label, key, expected, concept) -> None:
    """One keyboard step on the criterion slider, awaited on the raw 0-100 weight."""
    slider.first.press(key)
    try:
        page.wait_for_function(
            """([label, value]) => {
                const el = [...document.querySelectorAll('article input[type="range"], article [role="slider"]')]
                  .find((node) => node.getAttribute('aria-label') === label);
                return !!el && Number(el.value) === value;
            }""",
            arg=[label, expected],
            timeout=3000,
            polling="raf",
        )
    except Exception:
        info = read_criterion(page, label)
        raise AssertionError(
            "%s: %s did not move the weight to %s (weight is %s); the slider lost keyboard focus"
            % (concept, key, expected, info["raw"])
        )
    live().wait_two_raf(page)


def scenario_matrix(page, shots, name, notes) -> None:
    concept = "matrix"
    live().open_home_canvas(page)
    live().ensure_offline_mode(page)
    assert page.locator(".fs-offline").first.is_visible(), (
        "%s: the app is not on the local engine (the offline notice is missing); "
        "the concept gate never streams from a gateway" % concept
    )
    page.get_by_test_id("forma-home-input").fill(live().HOME_PROMPT_FALLBACKS["laptop"])
    page.get_by_test_id("forma-home-send-orb").click()
    try:
        page.get_by_role("heading", name="Laptop & Gear Decision Matrix").wait_for(timeout=20000)
    except Exception:
        raise AssertionError("%s: the laptop matrix never opened; page says: %s" % (concept, snippet(page)))
    settle(page)

    contribution = page.get_by_test_id("matrix-contribution")
    assert contribution.count() == 1, "%s: matrix-contribution is missing (the radar was to be replaced)" % concept
    assert contribution.first.is_visible(), "%s: matrix-contribution is not visible on the matrix" % concept
    why = page.get_by_test_id("matrix-why")
    assert why.count() == 1, "%s: matrix-why (why #1 leads) is missing" % concept
    toggle = why.get_by_role("button")
    assert toggle.count() == 1, "%s: matrix-why has no disclosure button" % concept
    expanded = toggle.first.get_attribute("aria-expanded")
    assert expanded in ("true", "false"), "%s: matrix-why disclosure is missing aria-expanded" % concept
    if page.viewport_size["height"] <= 900:
        assert expanded == "false", (
            "%s: matrix-why must start collapsed at %dpx tall so the ranking stays above the fold"
            % (concept, page.viewport_size["height"])
        )
    assert_surface_clear(page, "matrix", tool=True)

    headline = headline_with_tipping(page, concept, notes)
    parsed = parse_headline(headline, concept)
    label = weight_label(parsed["criterion"], parsed["lang"])
    slider = page.get_by_role("slider", name=label, exact=True)
    count = slider.count()
    assert count == 1, "%s: expected one slider named %r, found %d (labels: %s)" % (
        concept, label, count, slider_labels(page)
    )

    threshold = parsed["share"]
    info = read_criterion(page, label)
    share = percent_of(info["share"], concept, "the %s share readout" % parsed["criterion"])
    tip = squash(info["tip"])
    if tip:
        match = TIP_EN.search(tip) or TIP_FR.search(tip)
        assert match, "%s: the %s track label does not name a challenger: %r" % (
            concept, parsed["criterion"], tip
        )
        tip_share = int(match.group(3))
        assert tip_share == threshold, "%s: headline threshold %d%% disagrees with the track label %d%%" % (
            concept, threshold, tip_share
        )
        challenger = squash(match.group(1))
    else:
        challenger = None

    def holds(value):
        """Still inside the safe region named by the headline."""
        return value < threshold if parsed["direction"] == "up" else value > threshold

    def passed(value):
        """Strictly beyond the tipping point: the leader must already have changed."""
        return value > threshold if parsed["direction"] == "up" else value < threshold

    assert holds(share), "%s: the current %s share (%d%%) is already past the %d%% tipping point" % (
        concept, parsed["criterion"], share, threshold
    )
    leader = read_leader(page)
    start_id = leader["id"]
    start_weight = info["raw"]
    moved_to = start_weight
    trace = []
    changed_at = None
    for _ in range(40):
        step = info["step"]
        next_value = (
            min(info["max"], info["raw"] + step) if parsed["direction"] == "up"
            else max(info["min"], info["raw"] - step)
        )
        assert next_value != info["raw"], "%s: the %s weight is stuck at its %s bound without flipping the ranking" % (
            concept, parsed["criterion"], "max" if parsed["direction"] == "up" else "min"
        )
        key = "ArrowRight" if parsed["direction"] == "up" else "ArrowLeft"
        step_weight(page, slider, label, key, next_value, concept)
        info = read_criterion(page, label)
        moved_to = info["raw"]
        share = percent_of(info["share"], concept, "the %s share readout" % parsed["criterion"])
        leader = read_leader(page)
        trace.append({"weight": info["raw"], "share": share, "leader": leader["id"]})
        if leader["id"] != start_id:
            changed_at = share
            assert not holds(share), (
                "%s: the leader changed at %d%% while the displayed %s share was still inside the "
                "hold region (tipping point %d%%): %s"
                % (concept, share, parsed["criterion"], threshold, trace)
            )
            break
        assert not passed(share), (
            "%s: the displayed %s share passed %d%% (now %d%%) but %s still leads: %s"
            % (concept, parsed["criterion"], threshold, share, leader["name"], trace)
        )

    assert changed_at is not None, "%s: the leader never changed after 40 weight steps: %s" % (concept, trace)
    for entry in trace:
        assert not (holds(entry["share"]) and entry["leader"] != start_id), (
            "%s: the leader changed at %d%% before the displayed share crossed the %d%% tipping point: %s"
            % (concept, entry["share"], threshold, trace)
        )
    if challenger:
        assert challenger.casefold() in squash(leader["name"]).casefold(), (
            "%s: the track names %r as the challenger but %r now leads" % (concept, challenger, leader["name"])
        )
    notes.append(
        "matrix: %s weight %s -> %s, displayed share crossed %d%% at %d%%, new leader %s"
        % (parsed["criterion"], start_weight, moved_to, threshold, changed_at, leader["name"])
    )

    page.reload(wait_until="load")
    try:
        page.get_by_role("heading", name="Laptop & Gear Decision Matrix").wait_for(timeout=20000)
    except Exception:
        raise AssertionError("%s: the matrix did not come back after reload; page says: %s" % (concept, snippet(page)))
    settle(page)
    persisted = read_criterion(page, label)
    assert persisted["raw"] == moved_to, "%s: the moved %s weight did not persist (expected %s, got %s)" % (
        concept, parsed["criterion"], moved_to, persisted["raw"]
    )
    assert page.get_by_test_id("matrix-contribution").first.is_visible(), (
        "%s: matrix-contribution is not visible after reload" % concept
    )
    assert_surface_clear(page, "matrix-reload", tool=True)
    capture(page, shots, name)


# --------------------------------------------------------------------------- #
# 02 intent: live preview -> kept DayPlanner
# --------------------------------------------------------------------------- #
FINISH_LABEL = re.compile(r"\b(?:finish|fin)\b\s*[·:.\-]?\s*(\d{1,2}):(\d{2})", re.I)
ANY_CLOCK = re.compile(r"\b(\d{1,2}):(\d{2})\b")
DEADLINE = "18:00"


def find_finish(text, deadline=DEADLINE):
    flat = squash(text)
    labeled = FINISH_LABEL.search(flat)
    if labeled:
        return "%02d:%s" % (int(labeled.group(1)), labeled.group(2))
    others = []
    for match in ANY_CLOCK.finditer(flat):
        value = "%02d:%s" % (int(match.group(1)), match.group(2))
        if value != deadline and value not in others:
            others.append(value)
    return others[0] if len(others) == 1 else None


def clock_minutes(value):
    hours, minutes = value.split(":")
    return int(hours) * 60 + int(minutes)


def scenario_intent(page, shots, name, notes) -> None:
    concept = "intent"
    live().open_home_canvas(page)
    entry = page.get_by_test_id("forma-home-input")
    entry.click()
    entry.press_sequentially(INTENT_SENTENCE, delay=15)

    preview = page.get_by_test_id("intent-preview")
    try:
        preview.wait_for(state="visible", timeout=10000)
    except Exception:
        raise AssertionError("%s: no intent preview (intent-preview) appeared while typing; page says: %s" % (
            concept, snippet(page)
        ))
    preview_text = squash(preview.inner_text())
    assert DEADLINE in preview_text, "%s: the preview ignores the 18:00 deadline (%r)" % (concept, preview_text)
    preview_finish = find_finish(preview_text)
    assert preview_finish, "%s: the preview shows no finish time (%r)" % (concept, preview_text)
    assert_no_floating_overlap(page, "intent-preview")
    capture(page, shots, name)

    entry.press("Enter")
    planner = page.locator('article [data-testid="forma-day-planner"]')
    try:
        planner.wait_for(state="visible", timeout=20000)
    except Exception:
        raise AssertionError("%s: Enter never opened a DayPlanner; page says: %s" % (concept, snippet(page)))
    try:
        page.wait_for_function(
            """() => {
                const el = document.querySelector('article [data-testid="forma-day-planner"]');
                const text = el?.innerText || '';
                return /\\b(?:finish|fin)\\b/i.test(text) && /\\d{1,2}:\\d{2}/.test(text);
            }""",
            timeout=15000,
            polling="raf",
        )
    except Exception:
        raise AssertionError("%s: the kept DayPlanner never showed its finish time; page says: %s" % (
            concept, snippet(page)
        ))
    settle(page)
    planner_text = squash(planner.first.inner_text())
    planner_finish = find_finish(planner_text)
    assert planner_finish, "%s: the kept planner shows no finish time (%r)" % (concept, planner_text)

    lang = ui_lang(page)
    deadline_input = page.locator("article").get_by_label("Limite" if lang == "fr" else "Deadline", exact=True)
    assert deadline_input.count() == 1, "%s: the planner deadline field is missing" % concept
    assert deadline_input.input_value() == DEADLINE, "%s: the kept tool lost the 18:00 deadline (got %r)" % (
        concept, deadline_input.input_value()
    )

    if planner_finish != preview_finish:
        assert preview_finish and planner_finish
        drift = clock_minutes(planner_finish) - clock_minutes(preview_finish)
        if drift == 0 or drift % 5 or abs(drift) > 10:
            raise AssertionError(
                "%s: the kept tool finishes at %s but the preview promised %s" % (concept, planner_finish, preview_finish)
            )
        notes.append(
            "intent: finish moved %+d min between preview (%s) and kept tool (%s), same 18:00 deadline"
            % (drift, preview_finish, planner_finish)
        )
    assert_surface_clear(page, "intent-planner", tool=True)
    capture(page, shots, name + "-kept")


# --------------------------------------------------------------------------- #
# 03 ledger: safe to spend hero, expenses, planned purchase, persistence
# --------------------------------------------------------------------------- #
def open_starter(page, tool_id) -> None:
    live().open_home_canvas(page)
    trigger = page.get_by_test_id("open-blank-tools")
    assert trigger.count() == 1, "the starter-tools trigger (open-blank-tools) is missing on home"
    trigger.click()
    try:
        page.get_by_test_id("blank-tools").get_by_role("menuitem").first.wait_for(state="visible", timeout=5000)
    except Exception:
        raise AssertionError("the starter menu (blank-tools) did not open; page says: " + snippet(page))
    item = page.get_by_test_id("start-" + tool_id)
    assert item.count() == 1, "the starter menu item start-%s is missing" % tool_id
    item.click()


def ensure_expense_form(page, concept):
    field = page.get_by_test_id("ledger-manual-amount")
    if field.count() and field.is_visible():
        return field
    opener = page.get_by_test_id("ledger-add-expense")
    if not opener.count():
        opener = page.locator("article button").filter(has_text=re.compile(r"add expense|ajouter la dépense", re.I))
    assert opener.count() >= 1, (
        "%s: no expense form (ledger-manual-amount) and no add-expense trigger" % concept
    )
    opener.last.click()
    try:
        field.wait_for(state="visible", timeout=5000)
    except Exception:
        raise AssertionError("%s: the expense form did not open (ledger-manual-amount missing)" % concept)
    return field


def add_expense(page, concept, amount, category) -> None:
    field = ensure_expense_form(page, concept)
    field.fill(amount)
    select = page.get_by_test_id("ledger-manual-category")
    assert select.count() == 1, "%s: ledger-manual-category is missing" % concept
    select.select_option(value=category)
    field.press("Enter")
    try:
        page.wait_for_function(
            """() => !document.querySelector('[role="dialog"][aria-modal="true"]')""",
            timeout=6000, polling="raf",
        )
    except Exception:
        alert = page.locator("[role='alert']:visible")
        detail = squash(alert.first.inner_text()) if alert.count() else snippet(page)
        raise AssertionError("%s: the %s expense was not saved, the sheet stayed open (%s)" % (concept, amount, detail))
    page.wait_for_function("() => !document.querySelector('[data-testid=\"ledger-manual-amount\"]')", timeout=4000, polling="raf")


def purchase_visible(page, name, amount) -> bool:
    text = squash(page.locator("article").inner_text())
    if name and name.casefold() in text.casefold():
        return True
    return re.search(re.escape(amount), text) is not None


def add_planned_purchase(page, concept, notes):
    """Add a planned purchase with whichever control the build ships."""
    label = "Cinema night"
    amount = PLAN_AMOUNT
    name_field = page.locator(
        'input[aria-label="Planned purchase"], input[aria-label="Achat prévu"]'
    )
    if name_field.count():
        assert name_field.first.is_visible(), "%s: the planned-purchase field is not visible" % concept
        amount_field = page.locator(
            'input[aria-label="Planned amount"], input[aria-label="Montant prévu"]'
        )
        assert amount_field.count() == 1, "%s: the planned-purchase amount field is missing" % concept
        form = name_field.first.locator("xpath=ancestor::form[1]")
        assert form.count() == 1, "%s: the planned-purchase fields are not inside a form" % concept
        submit = form.get_by_role("button", name=re.compile(r"add plan|prévoir|ajouter", re.I))
        assert submit.count() >= 1, "%s: no 'Add plan' submit button next to the planned purchase fields" % concept
        name_field.first.fill(label)
        amount_field.first.fill(amount)
        submit.last.click()
        try:
            page.wait_for_function(
                """(label) => [...document.querySelectorAll('[data-testid="plan-chip"]')]
                    .some((el) => (el.innerText || '').includes(label))""",
                arg=label, timeout=6000, polling="raf",
            )
        except Exception:
            raise AssertionError("%s: adding a planned purchase never produced a plan-chip row" % concept)
        notes.append("ledger: planned purchase added through the plan form (%s %s)" % (label, amount))
        return label

    chip = page.get_by_test_id("plan-chip")
    if not chip.count():
        notes.append("ledger: no planned-purchase control in this build (plan skipped by design)")
        return None
    chip = chip.first
    assert chip.is_visible(), "%s: plan-chip exists but is not visible" % concept
    name = chip.get_attribute("data-name") or ""
    chip_amount = chip.get_attribute("data-amt") or amount
    before = squash(page.locator("article").inner_text())
    chip.click()
    page.wait_for_timeout(400)
    if purchase_visible(page, name, chip_amount):
        notes.append("ledger: planned purchase added by clicking plan-chip (%s %s)" % (name, chip_amount))
        return name or chip_amount

    chart = page.get_by_test_id("pace-chart")
    assert chart.count() >= 1, "%s: plan-chip exists but pace-chart cannot receive a dropped purchase" % concept
    target = chart.first.bounding_box()
    assert target, "%s: pace-chart is not layable for a drop" % concept
    source = chip.bounding_box()
    assert source, "%s: plan-chip is not layable for a drag" % concept
    page.mouse.move(source["x"] + source["width"] / 2, source["y"] + source["height"] / 2)
    page.mouse.down()
    page.mouse.move(target["x"] + target["width"] * 0.6, target["y"] + target["height"] / 2, steps=12)
    page.mouse.up()
    live().wait_two_raf(page)
    page.wait_for_timeout(400)
    if not purchase_visible(page, name, chip_amount) or squash(page.locator("article").inner_text()) == before:
        raise AssertionError(
            "%s: neither clicking nor dragging plan-chip added a planned purchase (expected %r in the ledger)"
            % (concept, name or chip_amount)
        )
    notes.append("ledger: planned purchase added by dragging plan-chip (%s %s)" % (name, chip_amount))
    return name or chip_amount


def scenario_ledger(page, shots, name, notes) -> None:
    concept = "ledger"
    open_starter(page, "ledger")
    surface = page.get_by_test_id("forma-ledger")
    try:
        surface.wait_for(state="visible", timeout=15000)
    except Exception:
        raise AssertionError("%s: the ledger starter never opened forma-ledger; page says: %s" % (concept, snippet(page)))
    settle(page)

    budget = page.get_by_test_id("ledger-budget")
    assert budget.count() == 1, "%s: ledger-budget is missing (the readable overview must keep it)" % concept
    budget.fill(BUDGET)
    budget.press("Enter")
    page.wait_for_function(
        """() => document.querySelector('[data-testid="ledger-budget"]')?.value === '%s'""" % BUDGET,
        timeout=4000, polling="raf",
    )

    empty_net = squash(page.get_by_test_id("ledger-net").inner_text())
    for amount, category in EXPENSES:
        add_expense(page, concept, amount, category)
    settle(page)
    net_after = squash(page.get_by_test_id("ledger-net").inner_text())
    assert net_after != empty_net, "%s: ledger-net never moved after three expenses (still %r)" % (concept, net_after)

    hero = page.get_by_test_id("safe-hero")
    assert hero.count() == 1, "%s: safe-hero is missing from the ledger overview" % concept
    assert hero.is_visible(), "%s: safe-hero is not visible" % concept
    hero_text = squash(hero.inner_text())
    assert any(character.isdigit() for character in hero_text), "%s: safe-hero shows no amount (%r)" % (concept, hero_text)
    assert re.search(r"[€$£¥]|\b(?:EUR|USD|GBP|CHF|CAD|AUD)\b", hero_text), (
        "%s: safe-hero carries no currency amount (%r)" % (concept, hero_text)
    )

    equation = page.get_by_test_id("safe-equation")
    assert equation.count() == 1, "%s: safe-equation is missing" % concept
    toggle = equation.get_by_role("button", name=re.compile(r"how|comment", re.I))
    if toggle.count() and toggle.first.get_attribute("aria-expanded") == "false":
        toggle.first.click()
        try:
            page.wait_for_function(
                """() => [...document.querySelectorAll('[data-testid="safe-equation"] [aria-expanded]')]
                    .every((el) => el.getAttribute('aria-expanded') === 'true')""",
                timeout=4000, polling="raf",
            )
        except Exception:
            raise AssertionError("%s: the safe-equation disclosure did not open" % concept)
    rows = [row for row in ("eq-budget", "eq-spent", "eq-bills", "eq-planned")
            if page.get_by_test_id(row).count() == 1]
    if len(rows) >= 3:
        for row in rows:
            row_text = squash(page.get_by_test_id(row).inner_text())
            assert any(character.isdigit() for character in row_text), (
                "%s: safe-equation line %s shows no amount (%r)" % (concept, row, row_text)
            )
    else:
        lines = [line.strip() for line in equation.inner_text().splitlines() if line.strip()]
        assert len(lines) >= 3, "%s: safe-equation should list budget/spent/bills/planned, got %r" % (
            concept, lines
        )
        assert sum(any(character.isdigit() for character in line) for line in lines) >= 3, (
            "%s: safe-equation lines carry no amounts: %r" % (concept, lines)
        )

    pace = page.get_by_test_id("pace-chart")
    assert pace.count() == 1, "%s: pace-chart is missing" % concept
    assert pace.first.is_visible(), "%s: pace-chart is not visible" % concept

    hero_before = squash(hero.inner_text())
    planned = add_planned_purchase(page, concept, notes)
    settle(page)
    hero_after = squash(page.get_by_test_id("safe-hero").inner_text())
    net_planned = squash(page.get_by_test_id("ledger-net").inner_text())

    assert_surface_clear(page, "ledger", tool=True)
    capture(page, shots, name)

    page.reload(wait_until="load")
    try:
        page.get_by_test_id("forma-ledger").wait_for(state="visible", timeout=20000)
    except Exception:
        raise AssertionError("%s: the ledger did not come back after reload; page says: %s" % (concept, snippet(page)))
    settle(page)
    assert page.get_by_test_id("ledger-budget").input_value() == BUDGET, (
        "%s: the %s budget did not persist across reload" % (concept, BUDGET)
    )
    reloaded_hero = squash(page.get_by_test_id("safe-hero").inner_text())
    reloaded_net = squash(page.get_by_test_id("ledger-net").inner_text())
    assert reloaded_net == net_planned, "%s: ledger-net moved across reload (%r -> %r)" % (
        concept, net_planned, reloaded_net
    )
    assert reloaded_hero == hero_after, "%s: safe-hero changed across reload (%r -> %r)" % (
        concept, hero_after, reloaded_hero
    )
    if planned:
        article_text = squash(page.locator("article").inner_text())
        assert planned.casefold() in article_text.casefold(), (
            "%s: the planned purchase %r did not persist across reload" % (concept, planned)
        )
        assert reloaded_hero != hero_before, "%s: the planned purchase never moved safe-hero" % concept
    assert_surface_clear(page, "ledger-reload", tool=True)
    capture(page, shots, name + "-reload")


# --------------------------------------------------------------------------- #
# 04 today: briefing, open-loop action, undo, persistence
# --------------------------------------------------------------------------- #
def click_example_morning(page, concept) -> None:
    link = page.get_by_test_id("today-example")
    if not link.count():
        link = page.locator("a, button").filter(has_text=re.compile(r"see an example morning|voir un exemple de mati", re.I))
    assert link.count() >= 1, (
        "%s: the first-run 'See an example morning' link is missing; page says: %s" % (concept, snippet(page))
    )
    link.first.click()


def move_today_pattern(lang):
    if lang == "fr":
        return re.compile(r"(?:déplacer|transf[ée]rer)[^\n]{0,40}aujourd", re.I)
    return re.compile(r"move to today", re.I)


def row_height(handle) -> float:
    return handle.evaluate("el => (!el.isConnected ? 0 : el.getBoundingClientRect().height)")


def row_expanded(handle, page, pattern) -> bool:
    """The acted row is re-opened: either the same node grew back or the action is offered again."""
    if handle.evaluate("el => el.isConnected") and row_height(handle) > 8:
        return True
    return first_visible(page.get_by_role("button", name=pattern)) is not None


def first_visible(locator):
    """First match that is really on screen (a collapsed row keeps its button in the DOM)."""
    for index in range(locator.count()):
        candidate = locator.nth(index)
        if candidate.is_visible():
            return candidate
    return None


def wait_for_visible(locator, timeout=6.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        found = first_visible(locator)
        if found is not None:
            return found
        time.sleep(0.08)
    return None


def scenario_today(page, shots, name, notes) -> None:
    concept = "today"
    live().open_home_canvas(page)
    click_example_morning(page, concept)
    try:
        page.wait_for_function("() => document.querySelectorAll('.fs-card').length >= 3", timeout=10000, polling="raf")
    except Exception:
        # The example may open each space before handing the home back.
        live().open_home_canvas(page)
        try:
            page.wait_for_function("() => document.querySelectorAll('.fs-card').length >= 3", timeout=12000, polling="raf")
        except Exception:
            raise AssertionError("%s: the example morning did not create three spaces (cards: %s)" % (
                concept, page.evaluate("document.querySelectorAll('.fs-card').length")
            ))
    live().open_home_canvas(page)
    try:
        page.wait_for_function("() => document.querySelectorAll('.fs-card').length === 3", timeout=8000, polling="raf")
    except Exception:
        raise AssertionError("%s: expected exactly three example spaces, found %s" % (
            concept, page.evaluate("document.querySelectorAll('.fs-card').length")
        ))
    settle(page)

    headings = page.evaluate(
        """() => [...document.querySelectorAll('[data-testid="forma-home-canvas"] h1')].map((heading) => ({
            text: (heading.innerText || '').replace(/\\s+/g, ' ').trim(),
            tokens: heading.querySelectorAll('button, a[href]').length,
        }))"""
    )
    briefing = [heading for heading in headings if heading["tokens"] >= 1 and len(heading["text"]) >= 8]
    if not briefing:
        headings = page.evaluate(
            """() => [...document.querySelectorAll('h1')].map((heading) => ({
                text: (heading.innerText || '').replace(/\\s+/g, ' ').trim(),
                tokens: heading.querySelectorAll('button, a[href]').length,
            }))"""
        )
        briefing = [heading for heading in headings if heading["tokens"] >= 1 and len(heading["text"]) >= 8]
    assert briefing, "%s: the briefing h1 with a clickable clause is missing; h1s: %s" % (concept, headings)
    assert_no_floating_overlap(page, "today")
    capture(page, shots, name)

    lang = ui_lang(page)
    pattern = move_today_pattern(lang)
    action = page.get_by_role("button", name=pattern)
    button = first_visible(action)
    if button is None:
        names = page.evaluate(
            """() => [...document.querySelectorAll('[data-testid="forma-home-canvas"] button')]
                .map((node) => (node.innerText || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 24)"""
        )
        raise AssertionError("%s: no open-loop action 'Move to today'; buttons were %s" % (concept, names))
    handle = button.element_handle()
    assert handle is not None, "%s: the loop action disappeared before it could be measured" % concept
    row = handle.evaluate_handle(
        "el => el.closest('[data-testid=\"today-loop\"]') || el.closest('li, [role=listitem]') || el.parentElement"
    )
    before = row_height(row)
    assert before > 8, "%s: the open-loop row is too small to observe a collapse (%s px)" % (concept, before)

    button.click()
    collapsed = False
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        if row_height(row) <= 2:
            collapsed = True
            break
        page.wait_for_timeout(80)
    assert collapsed, "%s: the loop row did not collapse after acting (%s px)" % (concept, row_height(row))

    undo = page.get_by_role("button", name=re.compile(r"^(undo|annuler|rétablir)$", re.I))
    loop_undo = page.locator('[data-testid="today-loops"] button').filter(
        has_text=re.compile(r"^(undo|annuler)$", re.I)
    )
    toast_undo = page.get_by_test_id("forma-toast-undo")
    undo_button = None
    if loop_undo.count():
        undo_button = wait_for_visible(loop_undo, 4.0)
    if undo_button is None and toast_undo.count() and toast_undo.first.is_visible():
        undo_button = toast_undo.first
    if undo_button is None:
        undo_button = wait_for_visible(undo, 4.0)
    assert undo_button is not None, "%s: no inline Undo after moving the loop" % concept
    undo_button.click()
    deadline = time.monotonic() + 6
    restored = False
    while time.monotonic() < deadline:
        if row_expanded(row, page, pattern):
            restored = True
            break
        page.wait_for_timeout(80)
    assert restored, "%s: Undo did not bring the open-loop row back" % concept
    live().wait_two_raf(page)

    again = first_visible(page.get_by_role("button", name=pattern))
    assert again is not None, "%s: the loop action is missing before the persistence run" % concept
    again_handle = again.element_handle()
    assert again_handle is not None, "%s: the restored loop action vanished before the persistence run" % concept
    row = again_handle.evaluate_handle(
        "el => el.closest('[data-testid=\"today-loop\"]') || el.closest('li, [role=listitem]') || el.parentElement"
    )
    again.click()
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        if row_height(row) <= 2:
            break
        page.wait_for_timeout(80)
    assert row_height(row) <= 2, "%s: the acted loop stayed expanded before reload (%s px)" % (
        concept, row_height(row)
    )

    page.reload(wait_until="load")
    try:
        page.get_by_test_id("forma-home-input").wait_for(state="visible", timeout=15000)
    except Exception:
        raise AssertionError("%s: home did not come back after reload; page says: %s" % (concept, snippet(page)))
    settle(page)
    lingering = first_visible(page.get_by_role("button", name=pattern))
    assert lingering is None, "%s: the acted loop came back after reload (not persisted)" % concept
    assert page.evaluate("document.querySelectorAll('.fs-card').length") == 3, (
        "%s: the three example spaces did not persist across reload" % concept
    )
    notes.append("today: loop moved to today, undone, redone and persisted across reload")


SCENARIOS = {
    "matrix": scenario_matrix,
    "intent": scenario_intent,
    "ledger": scenario_ledger,
    "today": scenario_today,
}


# --------------------------------------------------------------------------- #
# Runner
# --------------------------------------------------------------------------- #
def shots_dir():
    raw = os.environ.get("FORMA_CONCEPT_SHOTS")
    path = Path(raw).expanduser() if raw else Path(tempfile.mkdtemp(prefix="forma-concepts-"))
    resolved = path.resolve()
    root = ROOT.resolve()
    if resolved == root or resolved.is_relative_to(root):
        raise SystemExit("FORMA_CONCEPT_SHOTS must live outside the repository: " + str(resolved))
    resolved.mkdir(parents=True, exist_ok=True)
    return resolved


def parse_only(value):
    wanted = [item.strip().lower() for item in value.split(",") if item.strip()]
    unknown = [item for item in wanted if item not in SCENARIOS]
    if unknown or not wanted:
        raise SystemExit("Unknown concept(s) %s; choose from %s" % (unknown or value, ", ".join(CONCEPT_ORDER)))
    return wanted


def parse_viewport(value):
    match = re.fullmatch(r"(\d{3,4})x(\d{3,4})", value.strip().lower())
    if not match:
        raise SystemExit("--viewport expects WxH such as 420x844, got " + value)
    return int(match.group(1)), int(match.group(2))


def self_check() -> None:
    """Verify the pure parsers without a browser, a build or a viewport."""
    headline = parse_headline(
        "MacBook Air 14 leads by 7 points. It holds while Battery stays under 36 % (now 45 %).",
        "self-check",
    )
    assert headline == {"criterion": "Battery", "direction": "up", "share": 36, "lang": "en"}, headline
    french = parse_headline(
        "Il tient tant que Réactivité reste au-dessus de 61 % (aujourd’hui 70 %).", "self-check"
    )
    assert french == {"criterion": "Réactivité", "direction": "down", "share": 61, "lang": "fr"}, french
    assert find_finish("Finish 17:25 · in My day") == "17:25"
    assert find_finish("Latest start: 15:35 · Finish 17:25") == "17:25"
    assert find_finish("Compris : échéance 18:00, 3 tâches · Fin 17:25") == "17:25"
    assert find_finish("deadline 18:00 only") is None
    assert weight_label("Battery", "en") == "Battery weight"
    assert weight_label("Battery", "fr") == "Poids de Battery"
    assert TIPPING_COPY.search("It holds while Value stays under 29 % (now 14 %).")
    assert TIPPING_COPY.search("Il tient tant que Value reste sous 29 % (aujourd’hui 14 %).")
    assert ROBUST_COPY.search("No single weight change can flip this ranking.")
    assert ROBUST_COPY.search("Aucun changement de poids isolé ne peut renverser ce classement.")
    assert move_today_pattern("en").search("Move to today")
    assert move_today_pattern("fr").search("Déplacer à aujourd’hui")
    assert parse_viewport("420x844") == (420, 844)
    assert clock_minutes("18:00") - clock_minutes("17:25") == 35
    try:
        parse_headline("No tipping sentence here", "self-check")
    except AssertionError:
        pass
    else:
        raise AssertionError("parse_headline must reject a headline without a tipping sentence")
    print("SELF-CHECK OK: tipping headline, finish time, weight labels, move-to-today, viewport")


def run_case(browser, base, shots, concept, theme, viewport, reduced, summary) -> None:
    suffix = "-reduce" if reduced else ""
    shot_name = "%02d-%s-%s-%d%s" % (CONCEPT_NUMBER[concept], concept, theme, viewport[0], suffix)
    label = "%s %s %dx%d%s" % (concept, theme, viewport[0], viewport[1], " reduced-motion" if reduced else "")
    context = None
    notes = []
    try:
        context, page, signals = open_page(browser, base, theme, viewport, reduced)
        try:
            live().open_home_canvas(page)
        except Exception:
            raise AssertionError("the home canvas never became ready; page says: " + snippet(page))
        SCENARIOS[concept](page, shots, shot_name, notes)
        problems = signals.problems()
        assert problems == [], "runtime signals: %s" % problems
        for note in notes:
            print("NOTE", label, "-", note, flush=True)
        for candidate in (shot_name + ".png", shot_name + "-kept.png", shot_name + "-reload.png"):
            if (shots / candidate).is_file():
                summary["shots"].append(candidate)
        print("PASS", label, flush=True)
    except Exception as error:
        summary["errors"].append("%s: %s" % (label, error))
        print("FAIL", label, "-", error, flush=True)
        if context is not None:
            try:
                failure = shot_name + "-failure.png"
                context.pages[0].screenshot(path=str(shots / failure))
                summary["shots"].append(failure)
            except Exception:
                pass
    finally:
        if context is not None:
            context.close()


def run(args):
    concepts = parse_only(args.only) if args.only else list(CONCEPT_ORDER)
    viewports = [parse_viewport(args.viewport)] if args.viewport else list(VIEWPORTS)
    if not (DIST / "index.html").is_file():
        raise SystemExit("Run npm run build first: dist/index.html is missing")
    shots = shots_dir()
    summary = {"ok": True, "errors": [], "shots": []}
    print("CONCEPTS", ", ".join(concepts), "-", len(viewports), "viewport(s) x", len(THEMES), "themes + reduce", flush=True)
    print("SHOTS", shots, flush=True)
    with utility().serve_build() as base, sync_playwright() as playwright:
        assert "index.html" in utility().ASSETS, "dist/ is empty: run npm run build"
        browser = launch_browser(playwright)
        try:
            for concept in concepts:
                for theme in THEMES:
                    for viewport in viewports:
                        run_case(browser, base, shots, concept, theme, viewport, False, summary)
                reduced_view = viewports[0] if args.viewport else REDUCED_VIEWPORT
                run_case(browser, base, shots, concept, "dark", reduced_view, True, summary)
        finally:
            browser.close()
    summary["ok"] = not summary["errors"]
    return summary, shots


def parse_args(argv):
    parser = argparse.ArgumentParser(
        description=(
            "Verify the four Burn The Chat concepts on the compiled app. "
            "Screenshots go to FORMA_CONCEPT_SHOTS (never inside the repository)."
        ),
        epilog=(
            "examples:\n"
            "  python3 scripts/verify-concepts.py --self-check\n"
            "  python3 scripts/verify-concepts.py\n"
            "  python3 scripts/verify-concepts.py --only matrix\n"
            "  python3 scripts/verify-concepts.py --only ledger,today --viewport 420x844\n"
            "screenshots: NN-<concept>-<theme>-<width>.png, plus -kept, -reload and -reduce captures\n"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--only", metavar="CONCEPTS",
                        help="comma-separated subset of: " + ", ".join(CONCEPT_ORDER))
    parser.add_argument("--viewport", metavar="WxH",
                        help="single viewport for a fast rerun, e.g. 420x844")
    parser.add_argument("--self-check", action="store_true",
                        help="verify the headline, finish-time and label parsers without a browser")
    return parser.parse_args(argv)


if __name__ == "__main__":
    arguments = parse_args(None)
    if arguments.self_check:
        self_check()
        sys.exit(0)
    report, shots = run(arguments)
    print("\nSHOTS", str(shots), flush=True)
    print(json.dumps({key: report[key] for key in ("ok", "errors", "shots")}, ensure_ascii=False, indent=2))
    sys.exit(0 if report["ok"] else 1)
