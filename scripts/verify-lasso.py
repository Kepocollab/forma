#!/usr/bin/env python3
"""Headless Playwright E2E (live + real 0-key), 120Hz perf, Light/Dark multi-res & Red-Team gate for Forma Tracé."""
from __future__ import annotations
from contextlib import suppress
import json, math, os, sys, traceback
from pathlib import Path
from typing import Any, Dict, List, Tuple
from playwright.sync_api import sync_playwright

URL = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get("FORMA_LASSO_URL", "http://127.0.0.1:4179")).rstrip("/")
SHOTS = Path(os.environ.get("FORMA_LASSO_SHOTS", "/tmp/forma-lasso-shots"))

SINGLE_PROGRAM = "\n".join([
    "root = Surface([head, kpis, split])", "$s0 = 58", "$s1 = 42", 'head = SurfaceHeader("Budget Q4", "5 postes")',
    "kpis = MetricStrip([m0, m1])", 'm0 = MetricTile("Prévu", "890 €")', 'm1 = MetricTile("Réel", "905 €")',
    'split = BudgetSplit("Répartition", 905, "", [b0, b1], "€")',
    'b0 = BudgetSlice("s0", "Design", $s0, null, "signal")', 'b1 = BudgetSlice("s1", "Autres postes", $s1, null, "positive")',
])
PATCH_PROGRAM = 'root = Surface([head, kpis, split])\nkpis = MetricStrip([m0, m1, m2])\nm2 = MetricTile("Écart", "+15 €")'

PROBE_JS = r"""(() => {
  window.__lassoCls = 0; window.__lassoLongTasks = 0;
  window.__lassoPerf = { running: false, frames: [], works: [], last: 0, maxTraits: 0, actorSeen: false };
  const isVis = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") <= 0.05 || el.closest("[hidden],[inert]")) return false;
    const r = el.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5;
  };
  window.__countTraits = () => {
    const sels = ['[data-testid="forma-trait-draw-actor"].is-on', '.trait-draw-actor.is-on', '[data-testid="desktop-companion-layer"]', '[data-testid="forma-companion-orb"]'];
    const seen = new Set(); let count = 0;
    for (const s of sels) for (const el of document.querySelectorAll(s)) if (!seen.has(el)) { seen.add(el); if (isVis(el)) count += 1; }
    for (const el of document.querySelectorAll('.trait-draw-actor, [data-testid="desktop-companion-layer"]')) if (isVis(el)) { window.__lassoPerf.actorSeen = true; break; }
    return count;
  };
  const onShift = (l) => { for (const e of l) if (!e.hadRecentInput) window.__lassoCls += e.value || 0; };
  const onLong = (l) => { for (const e of l) if ((e.duration || 0) > 50) window.__lassoLongTasks += 1; };
  try { window.__clsObs = new PerformanceObserver((l) => onShift(l.getEntries())); window.__clsObs.observe({ type: "layout-shift", buffered: false }); } catch {}
  try { window.__ltObs = new PerformanceObserver((l) => onLong(l.getEntries())); window.__ltObs.observe({ type: "longtask", buffered: false }); } catch {}
  window.__startPerf = () => {
    try { window.__clsObs?.takeRecords(); window.__ltObs?.takeRecords(); } catch {}
    window.__lassoCls = 0; window.__lassoLongTasks = 0;
    const p = window.__lassoPerf; p.running = true; p.frames = []; p.works = []; p.last = 0; p.maxTraits = 0; p.actorSeen = false;
    const ch = new MessageChannel(); p.ch = ch;
    ch.port1.onmessage = (e) => { if (p.running) p.works.push(Math.max(0, performance.now() - e.data)); };
    const tick = (now) => {
      if (!p.running) return;
      const t0 = performance.now(); if (p.last > 0 && now >= p.last) p.frames.push(now - p.last); p.last = now;
      const tc = window.__countTraits(); if (tc > p.maxTraits) p.maxTraits = tc;
      ch.port2.postMessage(t0); requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  window.__stopPerf = () => {
    const p = window.__lassoPerf; p.running = false; if (p.ch) { p.ch.port1.onmessage = null; p.ch.port1.close(); p.ch.port2.close(); p.ch = null; }
    try { onShift(window.__clsObs?.takeRecords() || []); onLong(window.__ltObs?.takeRecords() || []); } catch {}
    const pct95 = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return Number(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))].toFixed(2)); };
    const raf = pct95(p.frames), work = pct95(p.works);
    return { frames: p.frames.length, raf_p95_ms: raf, work_p95_ms: work, within_120hz: p.frames.length >= 8 && p.works.length >= 8 && work <= 8.33 && raf > 0 && raf <= 34.0, max_traits: Math.max(p.maxTraits, window.__countTraits()), actor_seen: p.actorSeen, cls: Number(window.__lassoCls.toFixed(4)), longtasks_gt_50ms: window.__lassoLongTasks };
  };
})();"""

FLAT_FOCUS_JS = r"""() => {
  const el = document.querySelector('[data-testid="lasso-refine-input"]'); el.focus(); const cs = getComputedStyle(el);
  const isBlue = (c) => { const m = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(c || ""); return m ? (+m[3] > +m[1] + 35 && +m[3] > +m[2] + 15) : false; };
  const res = { flat: el.classList.contains('forma-field-flat'), shadow: cs.boxShadow, outline: cs.outlineStyle, blue: isBlue(cs.borderColor) || isBlue(cs.outlineColor) };
  el.blur(); return res;
}"""

AUDIT_GEOM_JS = r"""(loop) => {
  const vw = window.innerWidth, vh = window.innerHeight, surf = document.querySelector('[data-testid="lasso-result-surface"]');
  if (!surf) return { found: false, overflow_x: document.documentElement.scrollWidth - vw, occlusion_px: 9999, dup_title: false };
  const s = surf.getBoundingClientRect(), ov = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const loopBox = { left: loop.x, top: loop.y, right: loop.x + loop.w, bottom: loop.y + loop.h };
  const tb = document.querySelector('.wd-taskbar')?.getBoundingClientRect() || null, header = document.querySelector('[data-testid="space-header"]'), stage = document.querySelector('[data-testid="windows-desktop-stage"]');
  const topOv = header && !stage ? ov(s, header.getBoundingClientRect()) : 0, taskOv = tb && tb.height > 0 ? ov(s, tb) : 0;
  const norm = (t) => (t || '').replace(/\s+/g, ' ').trim().toLowerCase(), headT = norm(surf.querySelector('.lasso-surface-title')?.textContent);
  const visH = Array.from(surf.querySelectorAll('h1, h2')).filter((h) => { const cs = getComputedStyle(h); return cs.display !== 'none' && cs.visibility !== 'hidden' && h.getBoundingClientRect().height > 1; }).map((h) => norm(h.textContent));
  return { found: true, overflow_x: Math.max(0, Math.round(document.documentElement.scrollWidth - vw)), loop_ov: Math.round(ov(s, loopBox)), taskbar_ov: Math.round(taskOv), topbar_ov: Math.round(topOv), out_of_viewport: s.left < -1 || s.top < -1 || s.right > vw + 1 || s.bottom > vh + 1, surface_y: Number(s.top.toFixed(1)), occlusion_px: Math.round(ov(s, loopBox) + taskOv + topOv), dup_title: Boolean(headT && visH.filter((t) => t === headT).length > 1), traits: window.__countTraits ? window.__countTraits() : 0 };
}"""

def sse_body(code: str) -> str:
    step = max(1, len(code) // 3)
    return "".join(f"event: delta\ndata: {json.dumps({'delta': code[i:i + step]}, ensure_ascii=False)}\n\n" for i in range(0, len(code), step)) + 'event: done\ndata: {"ok":true}\n\n'

def make_api_router(live_calls: List[Dict[str, Any]], live_available: bool = True):
    headers = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS"}
    def route_api(route: Any) -> None:
        req = route.request
        if req.method == "OPTIONS":
            route.fulfill(status=204, headers=headers, body=""); return
        if req.url.endswith("/api/live/status"):
            body = {"ok": True, "available": live_available, "provider": "openui-gateway" if live_available else "none", "model": "mock-lasso" if live_available else "", "models": ["mock-lasso"] if live_available else [], "source": "session" if live_available else "none", "supportsApprovedVariant": live_available, "supportsApprovedField": live_available, "supportsApprovedEdit": live_available, "supportsCreationRevision": live_available}
            route.fulfill(status=200, headers={**headers, "Content-Type": "application/json"}, body=json.dumps(body)); return
        if req.url.endswith("/api/live"):
            mode = (json.loads(req.post_data or "{}") if req.post_data else {}).get("mode", "new")
            live_calls.append({"mode": mode, "bytes": len(req.post_data or "")})
            if not live_available:
                route.fulfill(status=503, headers={**headers, "Content-Type": "application/json"}, body='{"ok":false,"error":"offline"}'); return
            route.fulfill(status=200, headers={**headers, "Content-Type": "text/event-stream"}, body=sse_body(PATCH_PROGRAM if mode == "patch" else SINGLE_PROGRAM)); return
        route.fulfill(status=200, headers={**headers, "Content-Type": "application/json"}, body='{"ok":true,"connected":false,"available":false}')
    return route_api

def attach_errors(page: Any, errs: Dict[str, List[str]]) -> None:
    page.on("console", lambda m: errs["console_errors"].append(m.text[:240]) if m.type == "error" and "ws-chrome" not in (m.text or "") and "WebSocket" not in (m.text or "") else None)
    page.on("pageerror", lambda e: errs["page_errors"].append(str(e)[:240]))
    page.on("requestfailed", lambda r: errs["failed_requests"].append(f"{r.method} {r.url} ({r.failure})") if "ws-chrome" not in r.url else None)

def draw_ellipse(page: Any, cx: float, cy: float, rx: float, ry: float, steps: int = 24) -> Dict[str, float]:
    pts = [(cx + rx * math.cos(2 * math.pi * i / steps), cy + ry * math.sin(2 * math.pi * i / steps)) for i in range(steps + 1)]
    page.mouse.move(pts[0][0], pts[0][1]); page.mouse.down()
    for x, y in pts[1:]:
        page.mouse.move(x, y, steps=1)
    page.mouse.up()
    return {"x": cx - rx, "y": cy - ry, "w": rx * 2, "h": ry * 2}

def compute_loop(box: Dict[str, float], vw: int, mode: str = "full") -> Tuple[float, float, float, float]:
    cx = box["x"] + box["width"] * 0.5
    if vw <= 639:
        rx, ry = min(box["width"] * 0.44, 132.0), min(max(30.0, box["height"] * 0.20), 40.0)
        return cx, box["y"] + ry + 6.0, rx, ry
    rx = min(box["width"] * 0.48, 148.0)
    if mode == "full":
        return cx, box["y"] + box["height"] * 0.5, rx, max(38.0, min(box["height"] * 0.46, 110.0))
    ry = max(36.0, min(box["height"] * 0.21, 52.0))
    cy1 = box["y"] + ry + 4.0
    return (cx, cy1, rx, ry) if mode == "top" else (cx, min(box["y"] + box["height"] - ry - 4.0, cy1 + ry * 2.0 + 22.0), rx, ry)

def open_page(browser: Any, vw: int, vh: int, theme: str, errs: Dict[str, List[str]], calls: List[Dict[str, Any]], reduced: str = "no-preference", live: bool = True):
    ctx = browser.new_context(viewport={"width": vw, "height": vh}, reduced_motion=reduced)
    ctx.route("**/api/**", make_api_router(calls, live_available=live))
    page = ctx.new_page(); attach_errors(page, errs)
    page.add_init_script(f'localStorage.setItem("forma-theme", "{theme}"); localStorage.setItem("forma-language", "fr");')
    page.add_init_script(PROBE_JS)
    page.goto(f"{URL}/", wait_until="domcontentloaded", timeout=30000)
    page.wait_for_selector('[data-testid="source-attach-btn"]', timeout=12000)
    with suppress(Exception): page.wait_for_load_state("networkidle", timeout=2500)
    return ctx, page

def close_clean(page: Any, ctx: Any) -> None:
    with suppress(Exception): page.wait_for_load_state("networkidle", timeout=2500)
    with suppress(Exception): page.wait_for_timeout(120)
    try: page.close()
    finally: ctx.close()

def trigger_plus_lasso(page: Any) -> Tuple[bool, Dict[str, float]]:
    page.locator('[data-testid="source-attach-btn"]').click()
    page.wait_for_selector('[data-testid="source-attach-lasso"]', timeout=4000)
    is_first = page.evaluate('() => { const items = Array.from(document.querySelectorAll(\'[data-testid="source-attach-menu"] [role="menuitem"]\')); return items.length > 0 && items[0].getAttribute("data-testid") === "source-attach-lasso"; }')
    page.locator('[data-testid="source-attach-lasso"]').click()
    page.wait_for_selector('[data-testid="explorer-preview-pane"]', timeout=8000)
    page.wait_for_selector('.lasso-ink-canvas[data-armed="true"]', timeout=6000)
    page.wait_for_selector('[data-testid="lasso-capture-bar"]', timeout=6000)
    page.wait_for_timeout(320)
    tbl = page.locator('[data-testid="explorer-preview-pane"] .wd-ex-table').first.bounding_box()
    box = tbl or page.locator('[data-testid="explorer-preview-pane"]').bounding_box() or {"x": 80, "y": 140, "width": 300, "height": 220}
    return bool(is_first), box

def run_suite(browser: Any, check: Any, errs: Dict[str, List[str]], report: Dict[str, Any]) -> None:
    # 1b. Real 0-key offline test on Budget_Q4.csv (NO /api/live mock -> real DataTable/BudgetSplit, NEVER ChecklistBoard)
    off_calls: List[Dict[str, Any]] = []
    oc, op = open_page(browser, 1440, 900, "light", errs, off_calls, live=False)
    try:
        _, otbl = trigger_plus_lasso(op)
        oloop = draw_ellipse(op, *compute_loop(otbl, 1440, "full"), steps=20)
        op.wait_for_selector('[data-testid="lasso-result-surface"]', timeout=8000)
        op.wait_for_timeout(480)
        og = op.evaluate(AUDIT_GEOM_JS, oloop)
        off_info = op.evaluate('() => { const s = document.querySelector(\'[data-testid="lasso-result-surface"]\'), txt = s ? s.textContent || "" : ""; return { table: Boolean(s && s.querySelector(\'[data-testid="forma-data-table"]\')), budget: Boolean(s && s.querySelector(\'[data-testid="budget-split-total"]\')), checkboxes: s ? s.querySelectorAll(\'[role="checkbox"]\').length : -1, hasCsv: txt.includes("Hébergement") || txt.includes("Design") }; }')
        check("s1b_real_zero_key_table", len(off_calls) == 0 and (off_info["table"] or off_info["budget"]) and off_info["checkboxes"] == 0 and off_info["hasCsv"] and og["occlusion_px"] == 0 and not og["out_of_viewport"] and not og["dup_title"], {"calls": len(off_calls), **off_info, **og})
    finally:
        close_clean(op, oc)

    calls: List[Dict[str, Any]] = []
    ctx, page = open_page(browser, 1440, 900, "light", errs, calls)
    try:
        # 1. Home + -> Tracé (D1)
        is_first, tbl = trigger_plus_lasso(page)
        check("s1_attach_first_and_d1_armed", is_first and page.locator('.lasso-ink-canvas[data-armed="true"]').count() == 1 and page.locator('[data-testid="lasso-capture-bar"]').count() == 1, {"first": is_first, "tbl": tbl})
        page.screenshot(path=str(SHOTS / "01-light-1440-armed.png"))

        # 2. Empty scribble (< 24px) -> 0 /api/live calls
        n0 = len(calls)
        page.mouse.move(260, 260); page.mouse.down(); page.mouse.move(265, 263, steps=2); page.mouse.move(270, 266, steps=2); page.mouse.up()
        page.wait_for_timeout(350)
        check("s2_empty_scribble_zero_live", len(calls) == n0 and page.locator('[data-testid="lasso-result-surface"]').count() == 0 and page.locator('.lasso-ink-canvas[data-armed="true"]').count() == 1, {"calls": len(calls) - n0})

        # 3. 120Hz trace + Trait + OpenUI BudgetSplit (zero dead slider) + $state + flat focus
        page.evaluate("window.__startPerf()")
        loop1 = draw_ellipse(page, *compute_loop(tbl, 1440, "top"), steps=24)
        page.wait_for_selector('[data-testid="budget-split-total"]', timeout=8000)
        page.wait_for_timeout(480)
        perf, geom1 = page.evaluate("window.__stopPerf()"), page.evaluate(AUDIT_GEOM_JS, loop1)
        rng = page.locator('[data-testid="lasso-result-surface"] .forma-budget-rows input[type="range"]').first
        amt = page.locator('[data-testid="budget-slice-amount-s0"]').first
        v0, a0 = rng.input_value(), amt.inner_text()
        rng.focus(); page.keyboard.press("ArrowRight"); page.wait_for_timeout(60)
        v1, a1 = rng.input_value(), amt.inner_text()
        flat = page.evaluate(FLAT_FOCUS_JS)
        report["perf_1440"] = perf
        check("s3_perf_cls_traits", perf["within_120hz"] and perf["longtasks_gt_50ms"] == 0 and perf["cls"] == 0 and perf["max_traits"] <= 1 and perf["actor_seen"], perf)
        check("s3_openui_zero_occlusion", geom1["found"] and geom1["occlusion_px"] == 0 and not geom1["out_of_viewport"] and geom1["overflow_x"] == 0 and not geom1["dup_title"], geom1)
        check("s3_state_and_flat_focus", v0 != v1 and a0 != a1 and flat["flat"] and flat["shadow"] == "none" and not flat["blue"], {"slider": [v0, v1], "amount": [a0, a1], "flat": flat})
        page.screenshot(path=str(SHOTS / "02-light-1440-result.png"))

        # 4. Double Lasso (Dark 1440) + SVG wire + mergeStatements 0px jump + settled Trait perch + Undo
        page.evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { key: "t", altKey: true, bubbles: true, cancelable: true }))')
        page.wait_for_function('document.documentElement.dataset.theme === "dark"', timeout=4000)
        page.wait_for_timeout(280)
        y0 = page.evaluate(AUDIT_GEOM_JS, loop1)["surface_y"]
        page.locator('[data-testid="lasso-surface-cross"]').click()
        page.wait_for_selector('.lasso-ink-canvas[data-armed="true"][data-cross="true"]', timeout=4000)
        draw_ellipse(page, *compute_loop(tbl, 1440, "bottom"), steps=20)
        page.wait_for_selector(".lasso-wire", timeout=6000)
        page.wait_for_function('document.querySelector(\'[data-testid="lasso-result-surface"]\')?.textContent?.includes("+15 €")', timeout=6000)
        page.wait_for_timeout(500)
        g_dbl = page.evaluate(AUDIT_GEOM_JS, loop1)
        v_kept, a_kept = rng.input_value(), amt.inner_text()
        page.screenshot(path=str(SHOTS / "03-dark-1440-double.png"))
        page.locator('[data-testid="lasso-undo-btn"]').click()
        page.wait_for_function('!document.querySelector(\'[data-testid="lasso-result-surface"]\')?.textContent?.includes("+15 €")', timeout=4000)
        page.wait_for_timeout(240)
        w_undo = page.locator(".lasso-wire").count()
        v_undo, a_undo = rng.input_value(), amt.inner_text()
        check("s4_double_wire_patch_undo", abs(g_dbl["surface_y"] - y0) <= 1.5 and not g_dbl["dup_title"] and v_kept == v1 and a_kept == a1 and w_undo == 0 and v_undo == v1 and a_undo == a1, {"y": [y0, g_dbl["surface_y"]], "v": [v1, v_kept, v_undo], "a": [a1, a_kept, a_undo], "wire_after_undo": w_undo})

        # 5a. GPU exits (data-closing="true", 0 hard-unmount)
        page.evaluate('(() => { window.__closingSeen = []; const scan = () => document.querySelectorAll(\'[data-closing="true"]\').forEach((el) => { const k = el.getAttribute("data-testid") || el.className; if (!window.__closingSeen.includes(k)) window.__closingSeen.push(k); }); new MutationObserver(scan).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-closing"] }); })()')
        page.locator('[data-testid="lasso-surface-close"]').click()
        page.locator('[data-testid="lasso-result-surface"]').wait_for(state="detached", timeout=2000)
        shortcut = "Meta+Shift+L" if page.evaluate('/mac/i.test(navigator.platform || navigator.userAgent)') else "Control+Shift+L"
        page.keyboard.press(shortcut); page.wait_for_selector('[data-testid="lasso-capture-bar"]', timeout=3000)
        page.keyboard.press("Escape"); page.locator('[data-testid="lasso-capture-bar"]').wait_for(state="detached", timeout=2000)
        closing = page.evaluate("window.__closingSeen")
        check("s5_gpu_exit_closing", any("lasso-result-surface" in s or "lasso-surface-wrap" in s for s in closing) and any("lasso-capture-bar" in s for s in closing), closing)

        # 7a. Red-Team: spam 5 arm / Escape cycles
        for _ in range(5):
            page.keyboard.press(shortcut); page.wait_for_timeout(45); page.keyboard.press("Escape"); page.wait_for_timeout(45)
        page.wait_for_timeout(320)
        check("s7_redteam_5_cycles", page.locator('.lasso-ink-canvas[data-armed="true"]').count() == 0 and page.locator('[data-testid="lasso-capture-bar"]').count() == 0 and page.evaluate("window.__countTraits()") <= 1)
    finally:
        close_clean(page, ctx)

    # 5b. prefers-reduced-motion: reduce parity
    rc, rp = open_page(browser, 1280, 800, "light", errs, calls, reduced="reduce")
    try:
        _, rtbl = trigger_plus_lasso(rp)
        draw_ellipse(rp, *compute_loop(rtbl, 1280, "full"), steps=16)
        rp.wait_for_selector('[data-testid="lasso-result-surface"]', timeout=6000)
        rp.keyboard.press("Escape"); rp.locator('[data-testid="lasso-result-surface"]').wait_for(state="detached", timeout=800)
        check("s5_reduced_motion_parity", rp.locator('[data-testid="lasso-result-surface"]').count() == 0)
    finally:
        close_clean(rp, rc)

    # 6. Multi-res Light & Dark (1280x800, 420x844) framed on real CSV table + settled Trait perch
    for vw, vh, theme, shot in [(1280, 800, "light", "04-light-1280-result.png"), (1280, 800, "dark", "05-dark-1280-result.png"), (420, 844, "light", "06-light-420-result.png"), (420, 844, "dark", "07-dark-420-result.png")]:
        mc, mp = open_page(browser, vw, vh, theme, errs, calls)
        try:
            _, mtbl = trigger_plus_lasso(mp)
            mloop = draw_ellipse(mp, *compute_loop(mtbl, vw, "full"), steps=18)
            mp.wait_for_selector('[data-testid="budget-split-total"]', timeout=8000)
            mp.wait_for_timeout(500)
            mg = mp.evaluate(AUDIT_GEOM_JS, mloop)
            mp.screenshot(path=str(SHOTS / shot))
            check(f"s6_{theme}_{vw}x{vh}", mg["found"] and mg["overflow_x"] == 0 and mg["occlusion_px"] == 0 and not mg["out_of_viewport"] and not mg["dup_title"] and mg["traits"] <= 1 and mloop["y"] >= mtbl["y"] - 8, {**mg, "loop_y": round(mloop["y"], 1), "tbl_y": round(mtbl["y"], 1)})
        finally:
            close_clean(mp, mc)

def main() -> int:
    SHOTS.mkdir(parents=True, exist_ok=True)
    report: Dict[str, Any] = {"url": URL, "shots": str(SHOTS), "checks": {}}
    errs: Dict[str, List[str]] = {"console_errors": [], "page_errors": [], "failed_requests": []}
    failed: List[str] = []
    def check(name: str, cond: bool, detail: Any = None) -> None:
        report["checks"][name] = {"ok": bool(cond), "detail": detail}
        if not cond: failed.append(name)
    try:
        with sync_playwright() as p:
            try: browser = p.chromium.launch(headless=True)
            except Exception: browser = p.chromium.launch(channel="chrome", headless=True)
            try: run_suite(browser, check, errs, report)
            finally: browser.close()
    except Exception as exc:  # noqa: BLE001
        check("script_completed", False, f"{type(exc).__name__}: {exc}")
        report["traceback"] = traceback.format_exc()[-1800:]
    check("s7_zero_errors", not errs["console_errors"] and not errs["page_errors"] and not errs["failed_requests"], errs)
    report.update({"ok": len(failed) == 0, "failed": failed, **errs})
    print(json.dumps(report, ensure_ascii=False))
    return 0 if report["ok"] else 1

if __name__ == "__main__": sys.exit(main())
