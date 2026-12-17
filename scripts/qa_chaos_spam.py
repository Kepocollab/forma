#!/usr/bin/env python3
"""Global chaos, button-spam, responsive overflow & real-AI link QA gate for Forma."""
import json
import os
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

FORMA_URL = os.environ.get("FORMA_URL", "http://127.0.0.1:5179").rstrip("/")
SHOT_DIR = Path(os.environ.get("FORMA_CHAOS_SHOTS", os.path.join(tempfile.gettempdir(), "forma-chaos-shots")))
SHOT_DIR.mkdir(parents=True, exist_ok=True)


def init_page(page, theme="light"):
    page.add_init_script(f"""
        sessionStorage.setItem('forma-intro-played', '1');
        sessionStorage.setItem('forma-api-prompt-dismissed', '1');
        localStorage.setItem('forma-lang', 'fr');
        localStorage.setItem('forma-theme', '{theme}');
    """)


def drag_trait_to_window(page, win_selector: str):
    orb = page.locator('[data-testid="desktop-companion-orb"] .trait-hit').first
    win = page.locator(win_selector).first
    orb.wait_for(state="visible", timeout=10000)
    win.wait_for(state="visible", timeout=10000)
    ob = orb.bounding_box()
    wb = win.bounding_box()
    assert ob and wb, f"Missing bbox for drag: orb={ob} win={wb}"
    sx, sy = ob["x"] + ob["width"] / 2, ob["y"] + ob["height"] / 2
    tx, ty = wb["x"] + min(wb["width"] * 0.42, 220), wb["y"] + 26
    page.mouse.move(sx, sy)
    page.mouse.down()
    for i in range(1, 14):
        t = i / 13
        page.mouse.move(sx + (tx - sx) * t, sy + (ty - sy) * t)
        page.wait_for_timeout(16)
    page.wait_for_timeout(110)
    page.mouse.up()
    page.locator(".rp-dock").first.wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(300)


def main() -> int:
    errors: list[str] = []
    report: dict = {"url": FORMA_URL, "viewports": {}}

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        try:
            # --- SUITE 1: Multi-Viewport Overflow & TopBar Fit (320, 390, 1280, 1440) ---
            for vw, vh in [(320, 844), (390, 844), (1280, 800), (1440, 900)]:
                ctx = browser.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=2, locale="fr-FR")
                page = ctx.new_page()
                page.on("pageerror", lambda e, w=vw: errors.append(f"vp{w} pageerror: {e}"))
                page.on("console", lambda m, w=vw: errors.append(f"vp{w} console.error: {m.text}") if m.type == "error" and "429" not in m.text else None)
                init_page(page, "light")
                page.goto(f"{FORMA_URL}/?theme=light&lang=fr", wait_until="domcontentloaded", timeout=20000)
                page.locator('[data-testid="space-header"]').wait_for(state="visible", timeout=12000)
                page.wait_for_timeout(350)

                geom = page.evaluate("""() => {
                    const hdr = document.querySelector('[data-testid="space-header"]');
                    const btns = hdr ? Array.from(hdr.querySelectorAll('button')).filter(b => getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0) : [];
                    const maxRight = btns.reduce((acc, b) => Math.max(acc, b.getBoundingClientRect().right), 0);
                    const minLeft = btns.reduce((acc, b) => Math.min(acc, b.getBoundingClientRect().left), window.innerWidth);
                    return {
                        innerWidth: window.innerWidth,
                        scrollWidth: document.documentElement.scrollWidth,
                        btnCount: btns.length,
                        minLeft: Math.round(minLeft * 10) / 10,
                        maxRight: Math.round(maxRight * 10) / 10,
                    };
                }""")
                report["viewports"][f"{vw}x{vh}"] = geom
                assert geom["scrollWidth"] <= geom["innerWidth"] + 1, f"Horizontal overflow at {vw}px: {geom}"
                assert geom["minLeft"] >= -0.5 and geom["maxRight"] <= geom["innerWidth"] + 1, f"TopBar button clipped at {vw}px: {geom}"

                if vw == 390:
                    page.screenshot(path=str(SHOT_DIR / "chaos_home_390_light.png"))
                    page.locator('[data-testid="space-more"]').click()
                    page.locator('[data-testid="toggle-theme"]').wait_for(state="visible", timeout=5000)
                    page.locator('[data-testid="toggle-theme"]').click()
                    page.wait_for_timeout(200)
                    page.wait_for_function("!document.documentElement.hasAttribute('data-forma-aurora')", timeout=4000)
                    page.wait_for_timeout(250)
                    page.screenshot(path=str(SHOT_DIR / "chaos_home_390_dark.png"))
                ctx.close()

            # --- SUITE 2 & 3: Home Popover/Theme Spam + Desktop GitCommitBox & Creations Spam (1280x800) ---
            ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=2, locale="fr-FR")
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(f"s23 pageerror: {e}"))
            page.on("console", lambda m: errors.append(f"s23 console.error: {m.text}") if m.type == "error" and "429" not in m.text else None)
            init_page(page, "light")
            page.goto(f"{FORMA_URL}/?theme=light&lang=fr", wait_until="domcontentloaded", timeout=20000)
            page.locator('[data-testid="git-tools-trigger"]').wait_for(state="visible", timeout=12000)

            # Rapid popover spam
            for _ in range(4):
                page.locator('[data-testid="git-tools-trigger"]').click()
                page.wait_for_timeout(70)
                page.locator('[data-testid="git-tools-trigger"]').click()
                page.wait_for_timeout(70)
            for _ in range(3):
                page.locator('[data-testid="space-more"]').click()
                page.wait_for_timeout(70)
                page.keyboard.press("Escape")
                page.wait_for_timeout(70)
            # Rapid theme toggle spam (2 full round-trips = 4 toggles)
            for _ in range(4):
                page.locator('[data-testid="space-more"]').click()
                page.locator('[data-testid="toggle-theme"]').wait_for(state="visible", timeout=5000)
                page.locator('[data-testid="toggle-theme"]').click()
                page.wait_for_timeout(220)
            page.wait_for_timeout(750)
            assert page.locator('[data-testid="git-tools-popover"]').count() == 0, "Stuck GitTools popover after spam"
            report["homeSpamOk"] = True

            # Enter Desktop Mode
            page.locator('[data-testid="desktop-mode-trigger"]').first.click()
            page.locator('[data-testid="windows-desktop-stage"][data-phase="ready"]').wait_for(state="visible", timeout=15000)
            page.wait_for_timeout(450)

            # Spam open/close Creations folder 2x
            creations_icon = page.locator('.wd-icon:has-text("Créations")').first
            for _ in range(2):
                creations_icon.dblclick()
                page.wait_for_timeout(320)
                page.keyboard.press("Escape")
                page.wait_for_timeout(350)
            report["creationsSpamOk"] = True

            # Ask Trait for GitCommitBox + spam expand/move + right-click save (zero "Ouvrir" in toast!)
            page.locator('[data-testid="desktop-companion-orb"] .trait-hit').first.click()
            ta = page.locator(".wd-desktop-chat-slot textarea").first
            ta.wait_for(state="visible", timeout=8000)
            ta.fill("boîte à commit git")
            ta.press("Enter")
            card = page.locator('[data-testid="outil-git-commit"]').first
            card.wait_for(state="visible", timeout=15000)
            card.locator(".gcm-file").first.wait_for(state="visible", timeout=10000)
            page.wait_for_timeout(1200)

            h0 = card.evaluate("el => el.getBoundingClientRect().height")
            for _ in range(6):
                card.locator(".gcm-name").first.click()
                page.wait_for_timeout(45)
            for _ in range(4):
                card.locator(".gcm-move").first.click()
                page.wait_for_timeout(65)
            page.wait_for_timeout(300)
            h1 = card.evaluate("el => el.getBoundingClientRect().height")
            delta_h = round(abs(h1 - h0), 2)
            report["gitCommitSpamDeltaPx"] = delta_h
            assert delta_h <= 1.0, f"GitCommitBox height drifted under spam: {delta_h}px"

            # Right-click save -> check toast has NO "Ouvrir"
            card.click(button="right", position={"x": 40, "y": 14})
            save_btn = page.locator('.outil-ctx-menu button:has-text("Sauvegarder")').first
            save_btn.wait_for(state="visible", timeout=5000)
            save_btn.click()
            page.wait_for_timeout(300)
            toast_txt = page.evaluate("document.querySelector('.forma-toast-anchor, [role=\"status\"]')?.textContent?.trim() || ''")
            report["saveToastText"] = toast_txt
            assert "ouvrir" not in toast_txt.lower(), f"Toast still shows 'Ouvrir': {toast_txt}"
            page.screenshot(path=str(SHOT_DIR / "chaos_desktop_1280_light.png"))

            # Clean test creation from localStorage so workspace stays clean
            page.evaluate("localStorage.removeItem('forma:saved-creations:v1');")
            ctx.close()

            # --- SUITE 4: REAL LIVE AI Proactive Link + Dual-Chat Lock + Pin Spam + Mid-Stream Close (1280x800 Dark) ---
            ctx2 = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=2, locale="fr-FR")
            page2 = ctx2.new_page()
            page2.on("pageerror", lambda e: errors.append(f"s4 pageerror: {e}"))
            page2.on("console", lambda m: errors.append(f"s4 console.error: {m.text}") if m.type == "error" and "429" not in m.text else None)
            init_page(page2, "dark")
            page2.goto(f"{FORMA_URL}/?theme=dark&lang=fr", wait_until="domcontentloaded", timeout=20000)
            page2.locator('[data-testid="desktop-mode-trigger"]').first.click()
            page2.locator('[data-testid="windows-desktop-stage"][data-phase="ready"]').wait_for(state="visible", timeout=15000)
            page2.wait_for_timeout(450)

            # Open Terminal -> wait for WARN/ERROR lines -> Link Trait -> ZERO auto-scan on link!
            page2.locator('[data-testid="desktop-icon-terminal"], .wd-icon:has-text("Terminal")').first.dblclick()
            term = page2.locator('[data-link-window="terminal"]').first
            term.wait_for(state="visible", timeout=10000)
            page2.wait_for_timeout(1400)
            drag_trait_to_window(page2, '[data-link-window="terminal"]')

            # Verify ZERO automatic scan on link (stays idle, 0 pins, 0 lk-scan)
            page2.wait_for_timeout(1200)
            idle_after_link = page2.evaluate("""() => ({
                status: document.querySelector('.rp')?.getAttribute('data-status') || '',
                pins: document.querySelectorAll('.rp-pin').length,
                lkScan: document.querySelectorAll('.lk-scan').length,
                verdictBadge: document.querySelectorAll('.rp-verdict').length,
            })""")
            report["idleAfterLink"] = idle_after_link
            assert idle_after_link["status"] == "idle" and idle_after_link["pins"] == 0 and idle_after_link["lkScan"] == 0, f"Unexpected auto-scan on link: {idle_after_link}"

            # Explicitly ask in dock -> REAL LIVE AI answers with pins and ZERO verdict pill!
            dock_in = page2.locator(".rp-dock input").first
            dock_in.fill("Quelles erreurs vois-tu dans ce terminal ?")
            dock_in.press("Enter")

            t0 = time.time()
            real_ai_res = None
            while time.time() - t0 < 20:
                st = page2.evaluate("""() => ({
                    status: document.querySelector('.rp')?.getAttribute('data-status') || '',
                    pins: document.querySelectorAll('.rp-pin').length,
                    verdictBadge: document.querySelectorAll('.rp-verdict').length,
                })""")
                if st["status"] == "ready" and st["pins"] > 0:
                    real_ai_res = st
                    break
                time.sleep(0.25)
            report["realAiAskTerminal"] = real_ai_res
            assert real_ai_res is not None, "Real live AI ask did not complete within 20s"
            assert real_ai_res["verdictBadge"] == 0, f"Removed verdict pill reappeared: {real_ai_res}"

            # Verify single-chat lock while linked
            page2.locator('[data-testid="desktop-companion-orb"] .trait-hit').first.click()
            page2.wait_for_timeout(200)
            dual_chat = page2.locator('[data-testid="desktop-companion-chat"] textarea').is_visible()
            report["dualChatWhileLinked"] = dual_chat
            assert not dual_chat, "Dual chat opened while linked!"

            # Spam clicking available pins
            pin_n = page2.locator(".rp-pin").count()
            for idx in range(min(pin_n, 3) * 2):
                page2.locator(".rp-pin").nth(idx % max(1, pin_n)).click()
                page2.wait_for_timeout(80)
            page2.wait_for_timeout(250)
            page2.screenshot(path=str(SHOT_DIR / "chaos_desktop_1280_dark.png"))

            # Ask a real-AI follow-up and IMMEDIATELY close Terminal mid-stream -> 0 ghosts!
            dock_in = page2.locator(".rp-dock input").first
            dock_in.fill("Résume les erreurs en détail")
            dock_in.press("Enter")
            page2.wait_for_timeout(120)
            term.locator('button[aria-label*="Fermer" i], button[aria-label*="Close" i]').first.click()
            page2.wait_for_timeout(100)
            imm = page2.evaluate("() => ({ pins: document.querySelectorAll('.rp-pin').length, docks: document.querySelectorAll('.rp-dock').length, cards: document.querySelectorAll('.rp-card').length, linkActive: document.documentElement.dataset.linkActive || '' })")
            page2.wait_for_timeout(1200)
            later = page2.evaluate("() => ({ pins: document.querySelectorAll('.rp-pin').length, docks: document.querySelectorAll('.rp-dock').length, cards: document.querySelectorAll('.rp-card').length, linkActive: document.documentElement.dataset.linkActive || '' })")
            report["midStreamRealAiClose"] = {"immediate": imm, "after1200ms": later}
            assert imm["pins"] == 0 and imm["docks"] == 0 and later["pins"] == 0 and later["docks"] == 0 and later["linkActive"] == "", f"Orphan link UI after real-AI mid-stream close: {report['midStreamRealAiClose']}"
            ctx2.close()

        finally:
            browser.close()

    report["errors"] = errors
    print("CHAOS_REPORT:", json.dumps(report, ensure_ascii=False, indent=2))
    if errors:
        print("CHAOS_FAIL_ERRORS")
        return 1
    print("CHAOS_SPAM_PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
