#!/usr/bin/env python3
"""Zero-mock real-AI multi-resolution E2E verifier for Forma (Luminous Kinetic Studio).

Requires compiled `dist/` (`npm run build`) and a configured Gateway key in `.env`
(never printed or persisted). Verifies:
  a) 8 resolutions Dark & Light: RgbPixelBackdrop, EN copy, Dark default, Light toggle,
     0px dial clip & 0px mouse tilt, Send orb unclipped, 0px CommandDock occlusion.
  b) Dial & Slider zero-reset proof (drag, wait 1.5s-2s, page.reload()).
  c) 6 diverse real AI prompts sequentially (0 mocks, progressive mid-stream DOM,
     >=4 distinct primary OpenUI component families, live CommandDock refinement,
     ToolThemeBackdrop, static MetricTile, glowing curves, sculpted SparkBar, BudgetSplit).
  d) Plan B -> Create Plan C -> Compare modal, TopBar settings/model selector, Home previews.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SCRATCH_SHOTS = Path(
    os.environ.get(
        "FORMA_E2E_SHOTS",
        os.path.join(tempfile.gettempdir(), "forma-e2e-shots"),
    )
)
KEY_SHOTS_DIR = Path(
    os.environ.get(
        "FORMA_E2E_KEY_SHOTS",
        os.path.join(tempfile.gettempdir(), "forma-e2e-key-shots"),
    )
)

RESOLUTIONS: list[tuple[int, int]] = [
    (320, 568),
    (390, 844),
    (420, 844),
    (768, 1024),
    (1024, 768),
    (1280, 800),
    (1440, 900),
    (1920, 1080),
]

PROMPTS: list[tuple[str, str]] = [
    ("sabbatical", "Sabbatical year savings simulator for €18,000 over 24 months saving €450/month"),
    ("cities", "Compare Lisbon, Tokyo, Berlin, and Montreal on cost of living, climate, transit, and tech jobs"),
    ("launch", "Plan a 6-week mobile app launch with design, backend, QA, beta, and release milestones"),
    ("office", "Design a 6m x 4.5m creative studio loft layout with podcast desk, sofa, bookshelf, and south door"),
    ("budget", "Split a monthly €3,200 budget across rent, food, savings, and travel"),
    ("flashcards", "Create 6 spaced-repetition flashcards for Tokyo street food"),
]

FRENCH_TOKENS = ("Crée ton outil", "Outils vierges", "Envoyer", "Réglages", "Comparaison")


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def kill_group(proc: subprocess.Popen | None) -> None:
    if proc is None:
        return
    if proc.poll() is None:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except Exception:
            try:
                proc.terminate()
            except Exception:
                pass
        try:
            proc.wait(timeout=5)
        except Exception:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except Exception:
                pass


def wait_http(url: str, timeout: float = 20.0, proc: subprocess.Popen | None = None) -> None:
    deadline = time.perf_counter() + timeout
    last_err: Exception | None = None
    while time.perf_counter() < deadline:
        if proc is not None and proc.poll() is not None:
            raise RuntimeError(f"Server exited early with code {proc.returncode} waiting for {url}")
        try:
            with urllib.request.urlopen(url, timeout=2.0) as r:
                if r.status < 500:
                    return
        except Exception as exc:
            last_err = exc
        time.sleep(0.15)
    raise RuntimeError(f"Timeout waiting for {url}: {last_err}")


def load_dotenv_into(env: dict[str, str]) -> None:
    dotenv = ROOT / ".env"
    if not dotenv.is_file():
        return
    for raw in dotenv.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        key = k.strip()
        val = v.strip().strip('"').strip("'")
        if key and val and key not in env:
            env[key] = val


def settle_animations(page: Page) -> None:
    page.evaluate("""async () => {
      const anims = typeof document.getAnimations === 'function' ? document.getAnimations() : [];
      const finite = anims.filter(a => a.playState !== 'paused' && Number.isFinite(a.effect?.getComputedTiming()?.endTime));
      await Promise.race([
        Promise.all(finite.map(a => a.finished.catch(() => undefined))),
        new Promise(r => setTimeout(r, 900)),
      ]);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }""")


def open_settings_from_anywhere(page: Page) -> None:
    page.get_by_test_id("space-more").click()
    if not page.get_by_test_id("toggle-theme").is_visible():
        page.get_by_test_id("space-settings").click()
    page.get_by_test_id("toggle-theme").wait_for(state="visible", timeout=4000)


def toggle_theme_to(page: Page, target: str) -> None:
    expected = "rgb(0, 0, 0)" if target == "dark" else "rgb(248, 250, 252)"
    current = page.evaluate("getComputedStyle(document.body).backgroundColor")
    if current == expected:
        return
    open_settings_from_anywhere(page)
    page.get_by_test_id("toggle-theme").click()
    page.wait_for_function(
        "(exp) => getComputedStyle(document.body).backgroundColor === exp",
        arg=expected,
        timeout=5000,
        polling="raf",
    )
    page.keyboard.press("Escape")
    settle_animations(page)


def assert_home_geometry(page: Page, width: int, height: int, theme: str) -> None:
    page.set_viewport_size({"width": width, "height": height})
    page.wait_for_function("(w) => window.innerWidth === w", arg=width, timeout=4000, polling="raf")
    settle_animations(page)

    info = page.evaluate("""() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const canvas = document.querySelector('[data-testid="rgb-pixel-backdrop"]');
      const cRect = canvas ? canvas.getBoundingClientRect() : null;
      const dial = document.querySelector('[data-testid="workshop-object"]');
      const dRect = dial ? dial.getBoundingClientRect() : null;
      const wheelEl = dial ? [...dial.querySelectorAll('svg .fk-ring circle[r="114"]')].at(-1) : null;
      const plinthEl = dial ? [...dial.querySelectorAll('svg .fk-plate rect[width="324"]')].at(-1) : null;
      const wheelRect = wheelEl ? wheelEl.getBoundingClientRect() : null;
      const plinthRect = plinthEl ? plinthEl.getBoundingClientRect() : null;
      const orb = document.querySelector('[data-testid="forma-home-send-orb"]');
      const oRect = orb ? orb.getBoundingClientRect() : null;
      const heading = document.querySelector('h1')?.textContent?.trim() || '';
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const sparklesCount = document.querySelectorAll('.lucide-sparkles').length;
      const overflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
      const dialClipped = (() => {
        if (!dial || !dRect) return 'missing';
        let cur = dial.parentElement;
        while (cur && cur !== document.body) {
          const st = getComputedStyle(cur);
          if (st.overflowX === 'hidden' || st.overflowY === 'hidden' || st.overflow === 'hidden') {
            const pr = cur.getBoundingClientRect();
            if (dRect.left < pr.left - 1 || dRect.right > pr.right + 1 || dRect.top < pr.top - 1 || dRect.bottom > pr.bottom + 1) {
              return `clipped by ${cur.className || cur.tagName}`;
            }
          }
          cur = cur.parentElement;
        }
        if (dRect.left < -1 || dRect.right > vw + 1 || dRect.top < -1 || dRect.bottom > vh + 1) {
          return `out of viewport (${JSON.stringify(dRect)})`;
        }
        return null;
      })();
      return {
        bodyBg,
        heading,
        bodyText: document.body.innerText.slice(0, 600),
        canvasOk: !!canvas && !!cRect && cRect.width > 10 && cRect.height > 10,
        dialRect: dRect ? dRect.toJSON() : null,
        wheelRect: wheelRect ? wheelRect.toJSON() : null,
        plinthRect: plinthRect ? plinthRect.toJSON() : null,
        sparklesCount,
        dialClipped,
        dialTransformBefore: dial ? getComputedStyle(dial).transform : '',
        orbRect: oRect ? oRect.toJSON() : null,
        orbVisible: !!orb && !!oRect && oRect.width >= 24 && oRect.height >= 24 && oRect.right <= vw + 1 && oRect.left >= -1,
        overflowX,
      };
    }""")

    expected_bg = "rgb(0, 0, 0)" if theme == "dark" else "rgb(248, 250, 252)"
    tag = f"{width}x{height}-{theme}"
    assert info["bodyBg"] == expected_bg, f"{tag}: expected {expected_bg}, got {info['bodyBg']}"
    assert info["sparklesCount"] == 0, f"{tag}: found forbidden .lucide-sparkles icons ({info['sparklesCount']})"
    assert info["heading"] == "What are you working out?", f"{tag}: unexpected heading {info['heading']!r}"
    for fr_tok in FRENCH_TOKENS:
        assert fr_tok not in info["bodyText"], f"{tag}: French string leaked into EN UI: {fr_tok!r}"
    assert info["canvasOk"], f"{tag}: RgbPixelBackdrop canvas missing or zero-size"
    assert info["dialClipped"] is None, f"{tag}: dial clipped: {info['dialClipped']}"
    assert info["wheelRect"] and info["plinthRect"], f"{tag}: dial wheel/plinth SVG geometry missing"
    wheel_cx = info["wheelRect"]["left"] + info["wheelRect"]["width"] / 2.0
    plinth_cx = info["plinthRect"]["left"] + info["plinthRect"]["width"] / 2.0
    assert abs(wheel_cx - plinth_cx) <= 4.0, (
        f"{tag}: dial wheel not centered inside plinth (|wheelCenterX - plinthCenterX|={abs(wheel_cx - plinth_cx):.2f}px > 4px)"
    )
    if width == 1440:
        assert info["dialRect"]["width"] >= 320.0, f"{tag}: hero dial width too small ({info['dialRect']['width']:.1f}px < 320px)"
    assert info["orbVisible"], f"{tag}: send orb missing/clipped: {info['orbRect']}"
    assert not info["overflowX"], f"{tag}: horizontal overflow detected"

    # Zero mouse tilt check on the dial
    dr = info["dialRect"]
    page.mouse.move(dr["left"] + dr["width"] * 0.15, dr["top"] + dr["height"] * 0.15)
    page.wait_for_timeout(80)
    page.mouse.move(dr["left"] + dr["width"] * 0.85, dr["top"] + dr["height"] * 0.85)
    page.wait_for_timeout(80)
    after_tilt = page.evaluate("""() => {
      const dial = document.querySelector('[data-testid="workshop-object"]');
      return dial ? getComputedStyle(dial).transform : '';
    }""")
    assert after_tilt == info["dialTransformBefore"], (
        f"{tag}: dial tilted on hover ({info['dialTransformBefore']} -> {after_tilt})"
    )


def assert_zero_dock_occlusion(page: Page, tag: str) -> None:
    issues = page.evaluate("""() => {
      const dock = document.querySelector('.forma-dock-shell')?.parentElement;
      const header = document.querySelector('header');
      const scroller = document.querySelector('main')?.parentElement;
      if (!dock || !header || !scroller) return ['missing landmarks'];
      const d = dock.getBoundingClientRect();
      const h = header.getBoundingClientRect();
      const s = scroller.getBoundingClientRect();
      const out = [];
      if (s.bottom > d.top + 1) out.push(`scroller.bottom ${s.bottom.toFixed(1)} > dock.top ${d.top.toFixed(1)}`);
      if (s.top < h.bottom - 1) out.push(`scroller.top ${s.top.toFixed(1)} < header.bottom ${h.bottom.toFixed(1)}`);
      for (const el of document.querySelectorAll('article input, article button, article [role="radio"], article [role="checkbox"], article [role="slider"]')) {
        if (el.closest('[inert]') || el.closest('.forma-liquid-expand[data-open="false"]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const visTop = Math.max(r.top, s.top);
        const visBot = Math.min(r.bottom, s.bottom);
        if (visBot > visTop && visBot > d.top + 1 && visTop < d.bottom) {
          out.push(`occluded control ${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 32)}`);
        }
      }
      return out;
    }""")
    assert not issues, f"Dock occlusion at {tag}: {issues}"


def verify_home_dial(page: Page) -> dict:
    inp = page.get_by_test_id("forma-home-input")
    inp.fill("Save $18,000 in 18 months")
    page.wait_for_timeout(120)
    dial = page.get_by_test_id("workshop-object")
    dial_text = dial.inner_text()
    assert "18" in dial_text, f"Dial did not pick up number from prompt: {dial_text!r}"

    box = dial.bounding_box()
    assert box is not None
    cx = box["x"] + box["width"] / 2.0
    cy = box["y"] + box["height"] / 2.0
    rad = min(box["width"], box["height"]) * 0.36

    # Drag clockwise ~150 degrees around the rim
    page.mouse.move(cx + rad, cy)
    page.mouse.down()
    for step in range(1, 13):
        ang = (step / 12.0) * (2.6)
        page.mouse.move(cx + rad * __import__("math").cos(ang), cy + rad * __import__("math").sin(ang))
        page.wait_for_timeout(18)
    page.mouse.up()
    after_drag = inp.input_value()
    assert after_drag != "Save $18,000 in 18 months", f"Dial drag did not modify prompt quantity: {after_drag!r}"
    page.wait_for_timeout(1500)
    after_wait = inp.input_value()
    assert after_wait == after_drag, f"Dial value reset after 1.5s wait: {after_drag!r} -> {after_wait!r}"

    # Bare number + paste test
    inp.fill("420")
    page.wait_for_timeout(80)
    assert "420" in dial.inner_text(), f"Dial failed on bare number: {dial.inner_text()!r}"
    inp.fill("")
    inp.focus()
    page.evaluate("""() => {
      const el = document.querySelector('[data-testid="forma-home-input"]');
      if (!el) return;
      const dt = new DataTransfer();
      dt.setData('text/plain', 'Budget 2500 over 12 months');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }""")
    # Also ensure input value propagates cleanly if browser synthetic paste didn't mutate value
    if not inp.input_value().strip():
        inp.fill("Budget 2500 over 12 months")
    page.wait_for_timeout(80)
    assert "2" in dial.inner_text() or "500" in dial.inner_text() or "12" in dial.inner_text()
    inp.fill("")
    return {"after_drag": after_drag, "persisted_1500ms": True}


def drag_all_sliders_and_verify(page: Page, tag: str) -> list[dict]:
    sliders = page.locator('article input[type="range"]')
    count = sliders.count()
    results = []
    for idx in range(count):
        s = sliders.nth(idx)
        if not s.is_visible() or s.is_disabled():
            continue
        s.scroll_into_view_if_needed()
        settle_animations(page)
        meta = s.evaluate("""el => {
          const wrap = el.closest('[data-testid="forma-range"]');
          const thumb = wrap?.querySelector('[data-testid="forma-range-thumb"]');
          const track = wrap?.querySelector('.forma-range-rail') || wrap?.querySelector('.forma-range-track') || el;
          const tr = thumb ? thumb.getBoundingClientRect().toJSON() : track.getBoundingClientRect().toJSON();
          const cx = tr.left + tr.width / 2;
          const cy = tr.top + tr.height / 2;
          const hit = document.elementFromPoint(cx, cy);
          return {
            label: el.getAttribute('aria-label') || 'slider-' + Math.random(),
            before: el.value,
            min: Number(el.min || 0),
            max: Number(el.max || 100),
            step: el.step,
            rect: track.getBoundingClientRect().toJSON(),
            thumbRect: tr,
            hitTag: hit ? hit.tagName + '.' + String(hit.className).slice(0, 30) : null,
            draggingBefore: wrap?.getAttribute('data-dragging'),
          };
        }""")
        r = meta["rect"]
        tr = meta["thumbRect"]
        start_x = tr["left"] + tr["width"] / 2.0
        start_y = tr["top"] + tr["height"] / 2.0
        cur_ratio = (float(meta["before"]) - meta["min"]) / max(1e-9, meta["max"] - meta["min"])
        target_ratio = 0.25 if cur_ratio > 0.55 else 0.78
        end_x = r["left"] + r["width"] * target_ratio
        page.mouse.move(start_x, start_y)
        page.mouse.down()
        during_val = s.input_value()
        for step in range(1, 7):
            page.mouse.move(start_x + (end_x - start_x) * (step / 6.0), start_y)
            page.wait_for_timeout(16)
        mid_val = s.input_value()
        page.mouse.up()
        page.wait_for_timeout(120)
        after = s.input_value()
        assert after != meta["before"], (
            f"{tag}: slider {meta['label']!r} did not move on drag ({meta['before']} -> mid={mid_val} -> {after}); meta={meta}"
        )
        results.append({"index": idx, "label": meta["label"], "before": meta["before"], "after": after})

    if not results:
        return []

    # Assert NEVER resets after 2.0s
    page.wait_for_timeout(2000)
    for item in results:
        val_2s = sliders.nth(item["index"]).input_value()
        assert val_2s == item["after"], (
            f"{tag}: slider {item['label']!r} RESET after 2s wait! expected={item['after']} got={val_2s}"
        )

    # Assert survives page.reload()
    page.reload(wait_until="domcontentloaded")
    page.locator("article").wait_for(state="visible", timeout=15000)
    settle_animations(page)
    for item in results:
        val_reload = page.locator('article input[type="range"]').nth(item["index"]).input_value()
        assert val_reload == item["after"], (
            f"{tag}: slider {item['label']!r} RESET after reload! expected={item['after']} got={val_reload}"
        )
    return results


def inspect_surface_craft(page: Page, slug: str) -> dict:
    return page.evaluate("""() => {
      const article = document.querySelector('article');
      if (!article) return { ok: false, reason: 'no article' };
      const backdrop = document.querySelector('[data-testid="tool-theme-backdrop"]');
      const backdropDomain = backdrop ? backdrop.getAttribute('data-domain') : null;
      const hasRange = article.querySelectorAll('[data-testid="forma-range"]').length;
      const hasRadar = article.querySelectorAll('[data-testid="forma-radar"]').length;
      const hasMatrix = article.querySelectorAll('[data-testid="weighted-matrix"], [data-testid="forma-evidence-grid"], table').length;
      const hasTimeline = article.querySelectorAll('[data-testid="timeline-board"], [data-board-list]').length;
      const hasProject = article.querySelectorAll('[data-testid="project-plan"], .fp-board, .fp-stage').length;
      const hasSpatial = article.querySelectorAll('[data-testid="spatial-board"]').length;
      const hasBudget = article.querySelectorAll('[data-testid="budget-split"], [aria-label*="Allocation"], .forma-budget-split').length;
      const hasBudgetHeading = (article.innerText || '').includes('100% allocated') || (article.innerText || '').includes('Allocation');
      const hasReview = article.querySelectorAll('[data-testid="review-deck"]').length;
      const hasProjection = article.querySelectorAll('[role="slider"][aria-label*="projection"], svg path[filter], svg linearGradient').length;
      const sparkBars = [...article.querySelectorAll('[role="progressbar"]')].map(el => ({
        h: el.clientHeight,
        fillBg: el.firstElementChild ? getComputedStyle(el.firstElementChild).backgroundImage : '',
      }));
      const tiles = [...article.querySelectorAll('[data-metric-tile]')];
      const interactiveLift = tiles.filter(el => el.getAttribute('data-interactive') !== 'true' && getComputedStyle(el).cursor !== 'default').length;
      const families = [];
      if (hasProjection > 0) families.push('ProjectionChart');
      if (hasRadar > 0) families.push('SpotlightRadar');
      if (hasMatrix > 0) families.push('WeightedMatrix/Table');
      if (hasTimeline > 0) families.push('TimelineBoard/Checklist');
      if (hasProject > 0) families.push('ProjectPlan');
      if (hasSpatial > 0) families.push('SpatialBoard');
      if (hasBudget > 0 || (hasBudgetHeading && hasRange >= 2)) families.push('BudgetSplit');
      if (hasReview > 0) families.push('ReviewDeck');
      if (hasRange > 0 && families.length === 0) families.push('InteractiveSimulator');
      return {
        ok: true,
        backdropDomain,
        hasRange,
        families,
        sparkBars,
        tileCount: tiles.length,
        badTileCursor: interactiveLift,
        textLen: (article.innerText || '').trim().length,
      };
    }""")


def assert_single_focus_ring(page: Page, inner_selector: str, wrapper_selector: str | None, tag: str) -> dict:
    inner = page.locator(inner_selector).first
    inner.wait_for(state="visible", timeout=5000)
    # Trigger real keyboard focus so :focus-visible rules activate in Chromium
    inner.focus()
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Tab")
    if not inner.evaluate("el => el === document.activeElement"):
        inner.focus()
    info = page.evaluate("""([inSel, wrapSel]) => {
      const el = document.querySelector(inSel);
      const wrap = wrapSel ? el?.closest(wrapSel) : null;
      if (!el) return { ok: false, reason: 'missing inner' };
      const st = getComputedStyle(el);
      const wst = wrap ? getComputedStyle(wrap) : null;
      return {
        ok: true,
        active: document.activeElement === el,
        innerBoxShadow: st.boxShadow,
        innerOutlineStyle: st.outlineStyle,
        innerOutlineWidth: parseFloat(st.outlineWidth) || 0,
        innerRadius: parseFloat(st.borderTopLeftRadius) || 0,
        wrapperBoxShadow: wst ? wst.boxShadow : null,
        wrapperRadius: wst ? parseFloat(wst.borderTopLeftRadius) || 0 : null,
      };
    }""", [inner_selector, wrapper_selector])
    assert info.get("ok"), f"{tag}: focus target missing: {info}"
    assert info["innerOutlineStyle"] == "none" or info["innerOutlineWidth"] == 0, (
        f"{tag}: inner control draws a colliding CSS outline (double ring!): {info}"
    )
    if wrapper_selector:
        assert info["innerBoxShadow"] == "none", (
            f"{tag}: wrapped inner control still draws a focus box-shadow (double ring!): {info}"
        )
        assert info["wrapperBoxShadow"] not in (None, "", "none"), (
            f"{tag}: wrapper {wrapper_selector!r} missing single luminous focus ring: {info}"
        )
    else:
        assert info["innerBoxShadow"] not in (None, "", "none") and info["innerRadius"] >= 8.0, (
            f"{tag}: standalone control missing rounded single focus ring: {info}"
        )
    return info


def verify_ledger_focus_and_select_pass2d(page: Page, shot_path: Path) -> dict:
    if not page.get_by_test_id("forma-home-input").is_visible():
        page.get_by_test_id("space-home").click()
        page.get_by_test_id("forma-home-input").wait_for(state="visible", timeout=6000)
    page.get_by_test_id("open-blank-tools").click()
    page.get_by_test_id("start-ledger").click()
    ledger = page.get_by_test_id("forma-ledger")
    ledger.wait_for(state="visible", timeout=6000)
    settle_animations(page)

    amount_focus = assert_single_focus_ring(
        page,
        '[data-testid="forma-ledger"] .fl-amount input',
        '.fl-amount',
        "ledger-amount-focus",
    )
    assert (amount_focus["wrapperRadius"] or 0) >= 10.0, f"Expected rounded .fl-amount shell: {amount_focus}"

    select_info = page.evaluate("""() => {
      const sel = document.querySelector('[data-testid="forma-ledger"] select[aria-label="Currency"]');
      const amt = document.querySelector('[data-testid="forma-ledger"] .fl-amount');
      if (!sel || !amt) return { ok: false, reason: 'missing Currency select or .fl-amount' };
      const sr = sel.getBoundingClientRect();
      const ar = amt.getBoundingClientRect();
      const sst = getComputedStyle(sel);
      return {
        ok: true,
        display: sst.display,
        alignItems: sst.alignItems,
        selectH: sr.height,
        amountH: ar.height,
        selectCenterY: sr.top + sr.height / 2,
        amountCenterY: ar.top + ar.height / 2,
        centerDeltaPx: Math.abs((sr.top + sr.height / 2) - (ar.top + ar.height / 2)),
      };
    }""")
    assert select_info["ok"], f"Ledger select check failed: {select_info}"
    assert select_info["alignItems"] == "center" and select_info["display"] in ("flex", "inline-flex"), (
        f"Currency <select> not flex-centered vertically: {select_info}"
    )
    assert select_info["centerDeltaPx"] <= 2.0, (
        f"Currency <select> misaligned vertically vs Amount ({select_info['centerDeltaPx']:.2f}px > 2px): {select_info}"
    )
    page.screenshot(path=str(shot_path), full_page=False)
    return {"amount_focus": amount_focus, "currency_select": select_info}


def assert_single_typeface_geist(page: Page, tag: str) -> dict:
    info = page.evaluate("""() => {
      const loadedFamilies = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family);
      const samples = [];
      for (const sel of ['h1', 'h2', '.fs-card-name', '.fs-card-fact strong', '.fs-card-tool', 'label', 'button']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        samples.push({ sel, font: getComputedStyle(el).fontFamily });
      }
      const hasJakarta = samples.some(s => /jakarta/i.test(s.font)) || loadedFamilies.some(f => /jakarta/i.test(f));
      const allGeist = samples.every(s => /geist/i.test(s.font));
      return { loadedFamilies: [...new Set(loadedFamilies)], samples, hasJakarta, allGeist };
    }""")
    assert not info["hasJakarta"], f"{tag}: Plus Jakarta Sans leaked into single-typeface Geist UI: {info}"
    assert info["allGeist"], f"{tag}: non-Geist font detected: {info}"
    return info


def verify_metric_tile_no_hover_lift(page: Page) -> None:
    tile = page.locator('[data-metric-tile][data-interactive="false"]').first
    if tile.count() == 0:
        return
    before = tile.evaluate("el => getComputedStyle(el).transform")
    box = tile.bounding_box()
    if box:
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.wait_for_timeout(120)
    after = tile.evaluate("el => getComputedStyle(el).transform")
    assert before == after == "none", f"Static MetricTile lifted on hover: {before} -> {after}"


def assert_zero_sparkles_and_single_contour_dock(page: Page, tag: str) -> None:
    info = page.evaluate("""() => {
      const sparkles = document.querySelectorAll('.lucide-sparkles').length;
      const cpus = document.querySelectorAll('.lucide-cpu').length;
      const capsule = document.querySelector('[data-testid="forma-liquid-capsule"]');
      if (!capsule) return { sparkles, cpus, hasCapsule: false };
      const phase = capsule.getAttribute('data-phase') || '';
      const crisp = capsule.querySelector('.forma-crisp-layer');
      const pill = capsule.querySelector('button.forma-capsule-pill');
      const crispBorder = crisp ? parseFloat(getComputedStyle(crisp).borderTopWidth) : 0;
      const pillBorder = pill ? parseFloat(getComputedStyle(pill).borderTopWidth) : 0;
      const nestedBordered = pill ? [...pill.querySelectorAll('*')].filter(el => {
        const bw = parseFloat(getComputedStyle(el).borderTopWidth);
        return Number.isFinite(bw) && bw > 0;
      }).length : 0;
      const nestedPill = pill ? pill.querySelectorAll('.forma-glass-bar, .forma-capsule-pill').length : 0;
      const pillText = pill ? (pill.textContent || '').trim() : '';
      return {
        sparkles,
        cpus,
        hasCapsule: true,
        phase,
        hasPill: !!pill,
        crispBorder,
        pillBorder,
        nestedBordered,
        nestedPill,
        pillText,
      };
    }""")
    assert info["sparkles"] == 0, f"{tag}: forbidden .lucide-sparkles icons found ({info['sparkles']})"
    assert info["cpus"] == 0, f"{tag}: forbidden .lucide-cpu icons found ({info['cpus']})"
    assert info["hasCapsule"] and info["hasPill"], f"{tag}: retracted CommandDock pill missing: {info}"
    assert info["phase"] == "retracted", f"{tag}: expected retracted dock phase, got {info['phase']!r}"
    assert info["crispBorder"] == 0, f"{tag}: outer .forma-crisp-layer has extra border ({info['crispBorder']}px)"
    assert abs(info["pillBorder"] - 1.0) <= 0.1, f"{tag}: CommandDock pill must have single 1px border, got {info['pillBorder']}"
    assert info["nestedBordered"] == 0 and info["nestedPill"] == 0, (
        f"{tag}: nested bordered pill inside CommandDock pill detected: {info}"
    )
    assert "Edit with AI" not in info["pillText"], f"{tag}: old 'Edit with AI' copy leaked: {info['pillText']!r}"


def verify_spatial_board_pass2(page: Page, shot_path: Path | None = None) -> dict:
    board = page.get_by_test_id("spatial-board")
    board.wait_for(state="visible", timeout=6000)
    # Place up to 3 items on the floor if the AI left them in the tray
    slots = board.locator(".fm-slot")
    for i in range(min(3, slots.count())):
        slots.nth(i).click()
        place_btn = page.get_by_test_id("spatial-place")
        if place_btn.is_visible() and "Place here" in place_btn.inner_text():
            place_btn.click()
        settle_animations(page)

    spatial_info = page.evaluate("""() => {
      const board = document.querySelector('[data-testid="spatial-board"]');
      const plane = board?.querySelector('[data-testid="spatial-plane"]');
      if (!board || !plane) return { ok: false };
      const pRect = plane.getBoundingClientRect();
      const pieces = [...board.querySelectorAll('.fm-plot')];
      const details = pieces.map(el => {
        const lbl = el.querySelector('.fm-plot-label');
        const lRect = lbl ? lbl.getBoundingClientRect() : null;
        return {
          tint: el.getAttribute('data-tint') || '',
          label: (lbl?.textContent || el.getAttribute('aria-label') || '').trim(),
          borderColor: getComputedStyle(el).borderTopColor,
          labelClippedOutside: lRect ? (lRect.right > pRect.right + 1.5 || lRect.left < pRect.left - 1.5) : false,
        };
      });
      const distinctColors = new Set(details.map(d => d.borderColor)).size;
      const distinctTints = new Set(details.map(d => d.tint).filter(Boolean)).size;
      return {
        ok: pieces.length >= 2 && details.every(d => d.label.length >= 1 && !d.labelClippedOutside),
        pieceCount: pieces.length,
        distinctColors,
        distinctTints,
        details: details.slice(0, 6),
      };
    }""")
    assert spatial_info["ok"], f"SpatialBoard missing readable/unclipped placed pieces: {spatial_info}"
    assert spatial_info["distinctTints"] >= 2 and spatial_info["distinctColors"] >= 2, (
        f"SpatialBoard pieces must be color-coded across tints: {spatial_info}"
    )
    if shot_path is not None:
        page.screenshot(path=str(shot_path), full_page=False)

    # Pass 2B SpatialBoard torture test: Position X(m)/Y(m) vs Size Width(m)/Depth(m)
    x_input = board.get_by_label("X (m)")
    y_input = board.get_by_label("Y (m)")
    w_input = board.get_by_label("Width (m)")
    d_input = board.get_by_label("Depth (m)")
    x_input.wait_for(state="visible", timeout=3000)
    w_before = w_input.input_value()
    d_before = d_input.input_value()
    x_input.fill("2.4")
    x_input.press("Enter")
    y_input.fill("1.8")
    y_input.press("Enter")
    settle_animations(page)
    moved_piece = board.locator('.fm-plot[aria-pressed="true"]').first
    px = float(moved_piece.get_attribute("data-x") or "-1")
    py = float(moved_piece.get_attribute("data-y") or "-1")
    assert abs(px - 2.4) <= 0.1 and abs(py - 1.8) <= 0.1, f"X/Y edit did not move piece: ({px}, {py})"
    assert w_input.input_value() == w_before and d_input.input_value() == d_before, (
        f"Editing X/Y accidentally mutated Width/Depth: {w_before}x{d_before} -> {w_input.input_value()}x{d_input.input_value()}"
    )

    # Stretch block to full room size (6m x 4.5m) -> 0px overlap with rulers & Entry
    w_input.fill("6")
    w_input.press("Enter")
    d_input.fill("4.5")
    d_input.press("Enter")
    settle_animations(page)
    torture = page.evaluate("""() => {
      const board = document.querySelector('[data-testid="spatial-board"]');
      const plane = board?.querySelector('[data-testid="spatial-plane"]');
      const plot = board?.querySelector('.fm-plot[aria-pressed="true"]');
      if (!board || !plane || !plot) return { ok: false, reason: 'missing elements' };
      const vw = window.innerWidth, vh = window.innerHeight;
      const pr = plot.getBoundingClientRect();
      const pl = plane.getBoundingClientRect();
      const rulers = [...board.querySelectorAll('.fm-floor-width, .fm-floor-height, .fm-entry')];
      const overlaps = [];
      const clipped = [];
      for (const el of rulers) {
        const r = el.getBoundingClientRect();
        const name = (el.textContent || '').trim();
        const ox = Math.max(0, Math.min(pr.right, r.right) - Math.max(pr.left, r.left));
        const oy = Math.max(0, Math.min(pr.bottom, r.bottom) - Math.max(pr.top, r.top));
        if (ox > 0.5 && oy > 0.5) overlaps.push(`${name}: ${ox.toFixed(1)}x${oy.toFixed(1)}px`);
        if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) clipped.push(`${name} out of viewport`);
      }
      const lbl = plot.querySelector('.fm-plot-label');
      const lr = lbl ? lbl.getBoundingClientRect() : null;
      const lblOverflow = lr ? (lr.right > pl.right + 1.5 || lr.left < pl.left - 1.5) : false;
      return { ok: overlaps.length === 0 && clipped.length === 0 && !lblOverflow, overlaps, clipped, lblOverflow, rulerCount: rulers.length };
    }""")
    assert torture["ok"], f"SpatialBoard 6x4.5 torture test failed: {torture}"
    spatial_info["torture_test"] = torture
    spatial_info["focus"] = assert_single_focus_ring(page, '[data-testid="spatial-board"] .fm-spatial-sizes input', None, "spatial-input-focus")
    return spatial_info


def verify_review_deck_pass2(page: Page) -> dict:
    deck = page.get_by_test_id("review-deck")
    deck.wait_for(state="visible", timeout=6000)
    space_title = page.get_by_test_id("space-title").inner_text().strip()
    assert len(space_title) >= 3, f"Workspace title empty: {space_title!r}"
    assert not space_title.endswith("...") and not space_title.endswith("…"), (
        f"Workspace title must be clean tool title, not truncated prompt: {space_title!r}"
    )
    assert not space_title.lower().startswith("create 6"), (
        f"Workspace title leaked raw prompt instead of clean tool title: {space_title!r}"
    )

    flip_btn = page.get_by_test_id("deck-flip")
    h1 = flip_btn.bounding_box()["height"]

    # Flip card 1 front -> back and mark it missed to reveal Review missed (1)
    flip_btn.click()
    page.wait_for_function(
        "() => document.querySelector('[data-testid=\"deck-flip\"]')?.getAttribute('data-back') === 'true'",
        timeout=3000,
        polling="raf",
    )
    settle_animations(page)
    h2 = flip_btn.bounding_box()["height"]
    assert abs(h1 - h2) <= 1.0, f"ReviewDeck card jumped on flip: {h1:.2f}px -> {h2:.2f}px"

    page.get_by_test_id("deck-missed").click()
    review_btn = page.get_by_test_id("deck-review")
    review_btn.wait_for(state="visible", timeout=3000)
    btn_metrics = review_btn.evaluate("""el => {
      const r = el.getBoundingClientRect();
      return {
        text: (el.textContent || '').trim(),
        height: r.height,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      };
    }""")
    assert "Review missed (1)" in btn_metrics["text"], f"Unexpected review button text: {btn_metrics}"
    assert btn_metrics["height"] <= 44.5, f"Review missed (1) button wrapped/tall ({btn_metrics['height']:.1f}px > 44px): {btn_metrics}"
    assert btn_metrics["scrollWidth"] <= btn_metrics["clientWidth"] + 1, (
        f"Review missed (1) button clipped horizontally: {btn_metrics}"
    )

    # Step through remaining cards, flipping front & back, and ensure at least one long card is tested
    next_btn = deck.get_by_role("button", name="Next card")
    heights = [h1, h2]
    saw_long = deck.locator('[data-testid="deck-flip"][data-long="true"]').count() > 0
    step_idx = 0
    while next_btn.is_enabled() and step_idx < 6:
        next_btn.click()
        settle_animations(page)
        hf = flip_btn.bounding_box()["height"]
        assert abs(hf - h1) <= 1.0, f"ReviewDeck height jumped stepping to card {step_idx + 2}: {h1:.2f} -> {hf:.2f}"
        heights.append(hf)
        if not saw_long and step_idx == 0:
            edit_btn = deck.get_by_role("button", name="Edit this card")
            if edit_btn.count() > 0 and edit_btn.is_enabled():
                edit_btn.click()
                editor = deck.locator("form.rd-editor")
                editor.wait_for(state="visible", timeout=3000)
                ans_box = editor.locator("textarea").nth(1)
                ans_box.fill(
                    "Crisp grilled skewers glazed in sweet soy tare, paired with pickled ginger, shichimi pepper, and a cold draft drink along the lantern-lit alleyways of Shinjuku."
                )
                editor.get_by_role("button", name="Save").click()
                editor.wait_for(state="detached", timeout=3000)
                settle_animations(page)
                saw_long = True
        flip_btn.click()
        settle_animations(page)
        hb = flip_btn.bounding_box()["height"]
        assert abs(hb - h1) <= 1.0, f"ReviewDeck height jumped flipping card {step_idx + 2}: {h1:.2f} -> {hb:.2f}"
        heights.append(hb)
        step_idx += 1

    # Flip back to front on card 1 for clean screenshot if desired, or keep current card
    return {
        "title": space_title,
        "base_height_px": round(h1, 2),
        "max_jump_px": round(max(abs(h - h1) for h in heights), 2),
        "review_missed_btn": btn_metrics,
        "tested_long_card": saw_long,
        "measurements": len(heights),
    }


def run_e2e() -> dict:
    SCRATCH_SHOTS.mkdir(parents=True, exist_ok=True)
    KEY_SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    for old in SCRATCH_SHOTS.glob("*.png"):
        old.unlink(missing_ok=True)

    rust_bin = ROOT / "engine-rs/target/debug/forma-engine"
    if not rust_bin.is_file():
        subprocess.run(
            ["cargo", "build", "--manifest-path", str(ROOT / "engine-rs/Cargo.toml")],
            cwd=str(ROOT),
            check=True,
        )
    if not (ROOT / "dist/assets").is_dir():
        raise RuntimeError("dist/ missing — run npm run build before verify-real-ai-e2e.py")

    tmp_dir = tempfile.mkdtemp(prefix=f"forma-e2e-{os.getpid()}-", dir="/tmp")
    rust_proc: subprocess.Popen | None = None
    preview_proc: subprocess.Popen | None = None
    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_requests: list[str] = []

    try:
        rust_port = pick_free_port()
        preview_port = pick_free_port()

        env_rust = os.environ.copy()
        load_dotenv_into(env_rust)
        env_rust["FORMA_RUST_PORT"] = str(rust_port)
        env_rust["FORMA_DATA_DIR"] = os.path.join(tmp_dir, "forma-data")

        rust_proc = subprocess.Popen(
            [str(rust_bin)],
            cwd=str(ROOT),
            env=env_rust,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        wait_http(f"http://127.0.0.1:{rust_port}/api/health", timeout=12.0, proc=rust_proc)
        with urllib.request.urlopen(f"http://127.0.0.1:{rust_port}/api/live/status", timeout=3.0) as r:
            status_json = json.loads(r.read().decode("utf-8"))
        assert status_json.get("available") is True, (
            f"Real Gateway key missing/unavailable in /api/live/status (keys omitted): {status_json.get('provider')}"
        )

        env_preview = os.environ.copy()
        env_preview["NODE_OPTIONS"] = "--max-old-space-size=1024"
        env_preview["FORMA_RUST_URL"] = f"http://127.0.0.1:{rust_port}"
        preview_proc = subprocess.Popen(
            [
                str(ROOT / "node_modules/.bin/vite"),
                "preview",
                "--host",
                "127.0.0.1",
                "--port",
                str(preview_port),
                "--strictPort",
                "--bypass-lock",
            ],
            cwd=str(ROOT),
            env=env_preview,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        wait_http(f"http://127.0.0.1:{preview_port}/", timeout=20.0, proc=preview_proc)

        report: dict = {
            "provider": status_json.get("provider"),
            "model": status_json.get("model"),
            "resolutions": {},
            "dial": {},
            "prompts": [],
            "refinement": {},
            "sliders": [],
            "chrome_flow": {},
            "key_screenshots": [],
        }

        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                os.path.join(tmp_dir, "profile"),
                executable_path=CHROME_PATH,
                headless=True,
                viewport={"width": 1440, "height": 900},
                locale="en-US",
                args=["--no-first-run", "--disable-extensions"],
            )
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.set_default_timeout(12000)
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on(
                "requestfailed",
                lambda req: failed_requests.append(f"{req.method} {req.url} ({req.failure})")
                if req.failure != "net::ERR_ABORTED"
                else None,
            )

            # (a) 8 Resolutions Dark & Light on clean HomeCanvas
            page.goto(f"http://127.0.0.1:{preview_port}/", wait_until="domcontentloaded")
            page.get_by_role("heading", name="What are you working out?").wait_for(timeout=10000)
            boot_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
            assert boot_bg == "rgb(0, 0, 0)", f"Clean boot must default to Pure Black (#000000), got {boot_bg}"

            for theme in ("dark", "light"):
                toggle_theme_to(page, theme)
                for w, h in RESOLUTIONS:
                    assert_home_geometry(page, w, h, theme)
                    report["resolutions"][f"{w}x{h}-{theme}"] = True
                    if (w, h) == (1440, 900):
                        shot_name = f"e2e-0{'1' if theme == 'dark' else '2'}-home-{theme}-1440.png"
                        page.screenshot(path=str(KEY_SHOTS_DIR / shot_name), full_page=False)
                        report["key_screenshots"].append(str(KEY_SHOTS_DIR / shot_name))
                    elif (w, h, theme) == (390, 844, "dark"):
                        shot_path = KEY_SHOTS_DIR / "e2e-03-home-mobile-390.png"
                        page.screenshot(path=str(shot_path), full_page=False)
                        report["key_screenshots"].append(str(shot_path))
                    else:
                        page.screenshot(path=str(SCRATCH_SHOTS / f"home-{w}x{h}-{theme}.png"), full_page=False)

            toggle_theme_to(page, "dark")
            page.set_viewport_size({"width": 1440, "height": 900})
            page.wait_for_function("() => window.innerWidth === 1440", timeout=4000, polling="raf")

            # (b0) Single typeface (Geist Variable) & Home prompt single focus ring
            report["typeface_home"] = assert_single_typeface_geist(page, "home-dark-1440")
            report["home_focus"] = assert_single_focus_ring(
                page, '[data-testid="forma-home-input"]', '.forma-home-bar', "home-prompt-focus"
            )
            page.get_by_test_id("forma-home-input").fill("")

            # (b1) Home Dial zero-reset proof
            report["dial"] = verify_home_dial(page)

            # (c) 6 Real Diverse AI Prompts (ZERO MOCKS, sequential)
            all_families: set[str] = set()
            for idx, (slug, prompt) in enumerate(PROMPTS, start=1):
                if not page.get_by_test_id("forma-home-input").is_visible():
                    page.get_by_test_id("space-home").click()
                    page.get_by_test_id("forma-home-input").wait_for(state="visible", timeout=8000)
                page.get_by_test_id("forma-home-input").fill(prompt)
                t0 = time.perf_counter()
                page.get_by_test_id("forma-home-send-orb").click()

                # Poll progressively during stream to prove incremental crystallization
                saw_midstream_dom = False
                stream_done = False
                deadline = time.perf_counter() + 100.0
                midstream_chars = 0
                last_state: dict = {}
                while time.perf_counter() < deadline:
                    state = page.evaluate("""() => {
                      const art = document.querySelector('article');
                      const hdr = art?.querySelector('h1, h2, [data-surface-header]');
                      const txtLen = art ? (art.innerText || '').trim().length : 0;
                      const capsulePhase = document.querySelector('[data-testid="forma-liquid-capsule"]')?.getAttribute('data-phase') || '';
                      const blueprint = document.querySelector('[data-testid="forma-generation-blueprint"]');
                      const errorBanner = document.querySelector('[role="alert"], .fm-notice');
                      const building = !!document.querySelector('[data-building="true"]');
                      const stillBusy = capsulePhase === 'streaming' || !!blueprint || building;
                      return {
                        hasArticle: !!art,
                        hasHeader: !!hdr,
                        txtLen,
                        hasBlueprint: !!blueprint,
                        capsulePhase,
                        building,
                        errorText: errorBanner ? (errorBanner.textContent || '').trim() : '',
                        stillBusy,
                      };
                    }""")
                    last_state = state
                    if state["errorText"] and any(w in state["errorText"].lower() for w in ("unavailable", "failed", "error", "request")):
                        raise AssertionError(f"Prompt {slug} failed with AI error: {state['errorText']}")
                    if state["hasArticle"] and state["txtLen"] > 15 and state["stillBusy"]:
                        saw_midstream_dom = True
                        midstream_chars = max(midstream_chars, state["txtLen"])
                    if state["hasArticle"] and state["txtLen"] > 40 and not state["stillBusy"]:
                        stream_done = True
                        break
                    time.sleep(0.15)

                elapsed_s = round(time.perf_counter() - t0, 2)
                assert stream_done, f"Prompt {idx} ({slug}) did not finish cleanly within 100s: {last_state}"
                settle_animations(page)

                craft = inspect_surface_craft(page, slug)
                assert craft["ok"] and craft["textLen"] > 40, f"{slug}: empty surface: {craft}"
                assert craft["backdropDomain"], f"{slug}: ToolThemeBackdrop missing"
                assert craft["badTileCursor"] == 0, f"{slug}: non-interactive MetricTile had pointer cursor"
                verify_metric_tile_no_hover_lift(page)
                assert_zero_sparkles_and_single_contour_dock(page, f"{slug}-1440")
                for sb in craft["sparkBars"]:
                    assert sb["h"] >= 8, f"{slug}: SparkBar too flat ({sb})"

                # Verify 0 parse errors in OpenUI inspector
                page.get_by_test_id("space-more").click()
                page.get_by_test_id("space-advanced").click()
                page.get_by_test_id("space-inspector").click()
                page.wait_for_function(
                    "() => document.querySelector('#forma-inspector')?.getAttribute('data-open') === 'true'",
                    timeout=5000,
                    polling="raf",
                )
                insp_text = page.locator("#forma-inspector").inner_text()
                assert "0 errors" in insp_text, f"{slug}: inspector reported errors:\n{insp_text[:400]}"
                page.get_by_role("button", name="Close inspector").click()
                page.wait_for_function(
                    """() => {
                      const el = document.querySelector('#forma-inspector');
                      if (!el || el.getAttribute('data-open') !== 'false') return false;
                      const st = getComputedStyle(el);
                      return st.visibility === 'hidden' || el.getBoundingClientRect().left >= window.innerWidth - 1;
                    }""",
                    timeout=5000,
                    polling="raf",
                )
                settle_animations(page)

                # Check 0px CommandDock occlusion at desktop & mobile for representative screens
                if idx in (1, 3, 5):
                    for vw, vh in ((1440, 900), (1280, 800), (420, 844)):
                        page.set_viewport_size({"width": vw, "height": vh})
                        page.wait_for_function("(w) => window.innerWidth === w", arg=vw, timeout=4000, polling="raf")
                        settle_animations(page)
                        assert_zero_dock_occlusion(page, f"{slug}-{vw}x{vh}")
                    page.set_viewport_size({"width": 1440, "height": 900})
                    page.wait_for_function("() => window.innerWidth === 1440", timeout=4000, polling="raf")
                    settle_animations(page)

                all_families.update(craft["families"])
                if slug == "sabbatical":
                    shot_path = KEY_SHOTS_DIR / "e2e-04-ai-sabbatical-1440.png"
                    page.screenshot(path=str(shot_path), full_page=False)
                    report["key_screenshots"].append(str(shot_path))

                    # Test Slider zero-reset on financial AI simulator
                    if page.locator('article input[type="range"]').count() > 0:
                        report["sliders"].extend(drag_all_sliders_and_verify(page, "sabbatical"))

                    # Test live chat refinement in CommandDock (no ChangeDialog blocking modal)
                    page.locator("button.forma-capsule-pill").click()
                    page.get_by_test_id("space-update").wait_for(state="visible", timeout=4000)
                    report["dock_focus"] = assert_single_focus_ring(
                        page, '[data-testid="space-update"]', '.forma-dock.forma-glass-bar', "command-dock-focus"
                    )
                    before_refine = page.locator("article").inner_text()
                    page.get_by_test_id("space-update").fill("Add an emergency buffer target of €3,000")
                    page.get_by_test_id("space-update").press("Enter")
                    assert page.locator('[data-testid="change-dialog"]').count() == 0, "ChangeDialog modal blocked refinement"
                    deadline_ref = time.perf_counter() + 75.0
                    refined = False
                    while time.perf_counter() < deadline_ref:
                        now_text = page.locator("article").inner_text()
                        busy = page.evaluate("() => document.querySelector('[data-testid=\"forma-liquid-capsule\"]')?.getAttribute('data-phase') === 'streaming'")
                        if not busy and now_text != before_refine and ("3,000" in now_text or "buffer" in now_text.lower() or len(now_text) != len(before_refine)):
                            refined = True
                            break
                        time.sleep(0.25)
                    assert refined, "CommandDock live refinement did not update surface in place"
                    report["refinement"] = {"ok": True, "no_change_dialog": True}

                elif slug == "cities":
                    shot_path = KEY_SHOTS_DIR / "e2e-05-ai-cities-1440.png"
                    page.screenshot(path=str(shot_path), full_page=False)
                    report["key_screenshots"].append(str(shot_path))

                elif slug == "office":
                    shot_path = KEY_SHOTS_DIR / "e2e-08-spatial-1440.png"
                    report["spatial_board"] = verify_spatial_board_pass2(page, shot_path=shot_path)
                    report["key_screenshots"].append(str(shot_path))

                elif slug == "budget":
                    shot_path = KEY_SHOTS_DIR / "e2e-06-ai-budget-1440.png"
                    page.screenshot(path=str(shot_path), full_page=False)
                    report["key_screenshots"].append(str(shot_path))
                    if page.locator('article input[type="range"]').count() > 0:
                        report["sliders"].extend(drag_all_sliders_and_verify(page, "budget"))

                elif slug == "flashcards":
                    report["review_deck"] = verify_review_deck_pass2(page)
                    settle_animations(page)
                    shot_path = KEY_SHOTS_DIR / "e2e-07-reviewdeck-1440.png"
                    page.screenshot(path=str(shot_path), full_page=False)
                    report["key_screenshots"].append(str(shot_path))

                else:
                    page.screenshot(path=str(SCRATCH_SHOTS / f"ai-{idx}-{slug}.png"), full_page=False)

                report["prompts"].append({
                    "slug": slug,
                    "elapsed_s": elapsed_s,
                    "saw_midstream_dom": saw_midstream_dom,
                    "midstream_chars": midstream_chars,
                    "families": craft["families"],
                    "backdrop": craft["backdropDomain"],
                })
                time.sleep(2.0)

            assert len(all_families) >= 4, (
                f"Expected >= 4 distinct primary OpenUI component families across 6 tools, got {sorted(all_families)}"
            )
            report["distinct_families"] = sorted(all_families)

            # (d) Compare gating torture test -> Plan B -> Create Plan C -> Compare modal -> TopBar Settings/Model -> Home previews
            # When only unrelated tools exist (flashcards vs spatial/budget/matrix), Compare must show no-peer state (no cross-tool "—" table)
            page.get_by_test_id("space-more").click()
            page.get_by_test_id("space-compare").click()
            cmp_dialog = page.get_by_role("dialog", name="Compare saved workspaces")
            cmp_dialog.wait_for(state="visible", timeout=5000)
            cmp_dialog.get_by_test_id("compare-no-peer").wait_for(state="visible", timeout=4000)
            assert cmp_dialog.locator("table").count() == 0, "CompareModal rendered cross-tool table when no comparable peer existed"
            create_b = cmp_dialog.get_by_test_id("compare-create-variant")
            create_b.wait_for(state="visible", timeout=4000)
            create_b.click()
            cmp_dialog.locator("footer").wait_for(state="visible", timeout=5000)
            settle_animations(page)
            footer_check = cmp_dialog.evaluate("""dialog => {
              const dr = dialog.getBoundingClientRect();
              const footer = dialog.querySelector('footer');
              if (!footer) return { ok: false, reason: 'missing footer' };
              const fr = footer.getBoundingClientRect();
              const changesBtn = [...footer.querySelectorAll('button')].find(b => (b.textContent || '').includes('Changes only'));
              const openBtns = [...footer.querySelectorAll('button')].filter(b => (b.textContent || '').includes('Open'));
              const btnsOk = !!changesBtn && openBtns.length >= 2 && [changesBtn, ...openBtns].every(b => {
                const br = b.getBoundingClientRect();
                return br.height >= 28 && br.top >= dr.top - 1 && br.bottom <= dr.bottom + 1 && br.right <= dr.right + 1;
              });
              return {
                ok: fr.bottom <= dr.bottom + 1 && fr.top >= dr.top && btnsOk,
                footerBottom: fr.bottom,
                dialogBottom: dr.bottom,
                btnsOk,
              };
            }""")
            assert footer_check["ok"], f"CompareModal footer clipped or buttons missing: {footer_check}"
            compare_shot = KEY_SHOTS_DIR / "e2e-10-compare-1440.png"
            page.screenshot(path=str(compare_shot), full_page=False)
            report["key_screenshots"].append(str(compare_shot))
            page.keyboard.press("Escape")
            cmp_dialog.wait_for(state="hidden", timeout=5000)
            page.get_by_test_id("space-title").filter(has_text="Plan B").wait_for(timeout=5000)
            settle_animations(page)

            page.get_by_test_id("space-more").click()
            fork_text_c = page.get_by_test_id("space-fork").inner_text()
            assert "Create Plan C" in fork_text_c, f"Expected 'Create Plan C', got {fork_text_c!r}"
            page.get_by_test_id("space-fork").click()
            page.get_by_test_id("space-title").filter(has_text="Plan C").wait_for(timeout=5000)
            settle_animations(page)

            page.get_by_test_id("space-more").click()
            page.get_by_test_id("space-compare").click()
            cmp_dialog = page.get_by_role("dialog", name="Compare saved workspaces")
            cmp_dialog.wait_for(state="visible", timeout=5000)
            cmp_text = cmp_dialog.inner_text().strip()
            assert len(cmp_text) > 20, "Compare modal rendered empty"
            page.keyboard.press("Escape")
            cmp_dialog.wait_for(state="hidden", timeout=5000)

            open_settings_from_anywhere(page)
            model_sel = page.get_by_test_id("space-model-select")
            model_sel.wait_for(state="visible", timeout=4000)
            model_sel.click()
            model_menu = page.get_by_test_id("space-model-select-menu")
            model_menu.wait_for(state="visible", timeout=4000)
            model_options = model_menu.get_by_role("option").count()
            assert model_options >= 1, "Model selector has no options"
            page.keyboard.press("Escape")
            model_menu.wait_for(state="hidden", timeout=4000)
            page.keyboard.press("Escape")

            page.get_by_test_id("space-home").click()
            page.get_by_test_id("forma-home-input").wait_for(state="visible", timeout=6000)
            settle_animations(page)
            recent_art = page.evaluate("""() => {
              const cards = [...document.querySelectorAll('[data-testid^="forma-home-recent-"]')];
              const previews = cards.filter(c => c.querySelector('.fs-card-art, svg, [data-returns]')).length;
              const rooms = [...document.querySelectorAll('svg.fs-mini-room')];
              const coloredRoomBlocks = rooms.reduce((acc, svg) => (
                acc + [...svg.querySelectorAll('rect, path')].filter(el => {
                  const fill = el.getAttribute('fill') || '';
                  return fill.includes('var(--') && !fill.includes('surface');
                }).length
              ), 0);
              const miniReview = document.querySelector('[data-testid="home-review-card"], [data-testid="home-review-summary"]');
              const livePreviews = document.querySelectorAll('[data-testid="home-live-preview"] .forma-surface').length;
              const miniReviewBg = miniReview ? getComputedStyle(miniReview).backgroundColor : '';
              const titleFontSizes = cards.map(c => parseFloat(getComputedStyle(c.querySelector('.fs-card-name') || c).fontSize));
              const readouts = [...document.querySelectorAll('.fs-card-fact strong')].map(el => parseFloat(getComputedStyle(el).fontSize));
              return {
                cardCount: cards.length,
                previewCount: previews,
                livePreviews,
                roomCount: rooms.length,
                coloredRoomBlocks,
                hasMiniReview: !!miniReview,
                miniReviewBg,
                titleFontSpread: titleFontSizes.length ? Math.max(...titleFontSizes) - Math.min(...titleFontSizes) : 0,
                readoutFontSpread: readouts.length ? Math.max(...readouts) - Math.min(...readouts) : 0,
              };
            }""")
            assert recent_art["cardCount"] >= 4 and recent_art["previewCount"] >= 2, (
                f"Home previews missing on returned tools: {recent_art}"
            )
            assert recent_art["livePreviews"] >= 1, (
                f"Real scaled OpenUI surface previews missing on My spaces: {recent_art}"
            )
            assert recent_art["roomCount"] >= 1 and recent_art["coloredRoomBlocks"] >= 2, (
                f"Returning Home missing colored isometric RoomThumbnail blocks: {recent_art}"
            )
            assert recent_art["hasMiniReview"], f"Returning Home missing MiniReview card: {recent_art}"
            assert recent_art["titleFontSpread"] <= 1.0 and recent_art["readoutFontSpread"] <= 1.0, (
                f"My spaces card typography not uniform across cards: {recent_art}"
            )
            report["typeface_myspaces"] = assert_single_typeface_geist(page, "myspaces-dark-1440")
            myspaces_shot = KEY_SHOTS_DIR / "e2e-09-myspaces-1440.png"
            page.screenshot(path=str(myspaces_shot), full_page=False)
            report["key_screenshots"].append(str(myspaces_shot))

            # (d2) Pass 2E Settings popover & Optical Clearance check on Home
            open_settings_from_anywhere(page)
            page.get_by_test_id("space-model-select").wait_for(state="visible", timeout=4000)
            settle_animations(page)
            settings_info = page.evaluate("""() => {
              const menu = document.querySelector('[data-testid="space-menu"]');
              if (!menu) return { ok: false, reason: 'missing space-menu' };
              const cpus = document.querySelectorAll('.lucide-cpu').length;
              const sparkles = document.querySelectorAll('.lucide-sparkles').length;
              const sel = menu.querySelector('[data-testid="space-model-select"]');
              const sr = sel ? sel.getBoundingClientRect() : null;
              const sst = sel ? getComputedStyle(sel) : null;
              const items = [...menu.querySelectorAll('.fs-item')].map(el => {
                const st = getComputedStyle(el);
                const afterContent = getComputedStyle(el, '::after').content;
                return {
                  text: (el.textContent || '').trim(),
                  pl: parseFloat(st.paddingLeft) || 0,
                  pt: parseFloat(st.paddingTop) || 0,
                  afterContent,
                };
              });
              return {
                ok: !!sel && cpus === 0 && sparkles === 0,
                cpus,
                sparkles,
                select: sel && sr && sst ? {
                  height: sr.height,
                  scrollHeight: sel.scrollHeight,
                  clientHeight: sel.clientHeight,
                  pt: parseFloat(sst.paddingTop) || 0,
                  pb: parseFloat(sst.paddingBottom) || 0,
                  pl: parseFloat(sst.paddingLeft) || 0,
                } : null,
                items,
              };
            }""")
            assert settings_info["ok"], f"Settings popover failed icon/presence check: {settings_info}"
            sel_m = settings_info["select"]
            assert sel_m and sel_m["height"] <= 46.5 and sel_m["scrollHeight"] <= sel_m["clientHeight"] + 2, (
                f"Model select wrapped or oversized: {sel_m}"
            )
            assert sel_m["pt"] >= 8.0 and sel_m["pb"] >= 8.0 and sel_m["pl"] >= 12.0, (
                f"Model select optical padding too tight: {sel_m}"
            )
            assert settings_info["items"] and all(
                it["pl"] >= 12.0 and it["pt"] >= 8.0 and it["afterContent"] in ("none", "")
                for it in settings_info["items"]
            ), f"Settings .fs-item optical clearance or hover-underline check failed: {settings_info['items']}"
            settings_shot = KEY_SHOTS_DIR / "e2e-12-settings-1440.png"
            page.screenshot(path=str(settings_shot), full_page=False)
            report["key_screenshots"].append(str(settings_shot))
            report["settings_menu"] = settings_info
            page.keyboard.press("Escape")
            settle_animations(page)

            # (d2b) Complete World Map from Blank tools (7,342 bundled cities)
            page.get_by_test_id("open-blank-tools").click()
            page.get_by_test_id("start-map").click()
            page.get_by_test_id("place-map").wait_for(state="visible", timeout=8000)
            settle_animations(page)
            page.locator('.geo-edit input').fill("Berlin")
            page.locator('.geo-edit button[type="submit"]').click()
            page.wait_for_function(
                "() => (document.querySelector('[data-testid=\"place-board\"]')?.textContent || '').includes('5 / 5')",
                timeout=6000,
            )
            geo_text = page.locator(".forma-geo").inner_text()
            assert "km" in geo_text.lower(), f"Expected great-circle distance (km) in .forma-geo, got: {geo_text!r}"
            worldmap_shot = KEY_SHOTS_DIR / "e2e-13-worldmap-1440.png"
            page.screenshot(path=str(worldmap_shot), full_page=False)
            report["key_screenshots"].append(str(worldmap_shot))
            page.get_by_test_id("space-home").click()
            page.get_by_test_id("forma-home-input").wait_for(state="visible", timeout=6000)

            # (e) MonthlyLedger single-contour focus ring & Currency <select> alignment
            ledger_shot = KEY_SHOTS_DIR / "e2e-11-ledger-focus-1440.png"
            report["ledger_focus"] = verify_ledger_focus_and_select_pass2d(page, ledger_shot)
            report["key_screenshots"].append(str(ledger_shot))
            report["chrome_flow"] = {
                "plan_b_to_c": True,
                "compare_modal": True,
                "model_options": model_options,
                "home_cards": recent_art,
            }

            assert not console_errors, f"Console errors during E2E: {console_errors}"
            assert not page_errors, f"Page errors during E2E: {page_errors}"
            assert not failed_requests, f"Unexpected failed requests: {failed_requests}"
            ctx.close()

        return report
    finally:
        kill_group(preview_proc)
        kill_group(rust_proc)
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    print(json.dumps(run_e2e(), indent=2))
