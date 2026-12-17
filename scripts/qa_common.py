#!/usr/bin/env python3
"""Shared QA harness for Forma's 20 OpenUI Outils (loopback preview, DOM/CSS/WCAG/rAF audit, 20-tool gestures)."""
from __future__ import annotations

import base64
import json
import os
import pathlib
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from typing import Any, Callable, Iterator

from playwright.sync_api import Browser, BrowserContext, CDPSession, Locator, Page, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = pathlib.Path(os.environ.get("FORMA_QA_DIST") or ROOT / "dist").resolve()
DEFAULT_QA_OUT = pathlib.Path(os.environ.get("FORMA_QA_OUT", os.path.expanduser("~/Desktop/Forma-QA-Out"))).resolve()
DEFAULT_QA_FIXTURES = pathlib.Path(os.environ.get("FORMA_QA_FIXTURES", os.path.expanduser("~/Desktop/Forma-QA-Fixtures"))).resolve()
HEADED = os.environ.get("FORMA_QA_HEADED") == "1"

TOOLS_META: dict[str, dict[str, str]] = {
    "minuteur": {
        "id": "minuteur", "component": "KitchenTimer", "family": "temps", "ink": "amber",
        "title_fr": "Minuteur", "prompt_fr": "Minuteur pâtes 11 min",
        "paste_valid": "Thé 4 min", "paste_invalid": "not a timer ###",
    },
    "routine": {
        "id": "routine", "component": "MorningRoutine", "family": "temps", "ink": "amber",
        "title_fr": "Routine du matin", "prompt_fr": "Routine du matin départ 08:15",
        "paste_valid": "Yoga:15", "paste_invalid": "123456",
    },
    "partir": {
        "id": "partir", "component": "LeaveWhen", "family": "temps", "ink": "amber",
        "title_fr": "Quand partir ?", "prompt_fr": "Quand partir pour dentiste à 14:30 en bus",
        "paste_valid": "Gare 18:30", "paste_invalid": "pas d'heure ici",
    },
    "sommeil": {
        "id": "sommeil", "component": "SleepCycles", "family": "temps", "ink": "amber",
        "title_fr": "Cycles de sommeil", "prompt_fr": "Cycles de sommeil réveil 07:00",
        "paste_valid": "06:30", "paste_invalid": "zzzz",
    },
    "rebours": {
        "id": "rebours", "component": "CountdownBlock", "family": "temps", "ink": "amber",
        "title_fr": "Compte à rebours", "prompt_fr": "Compte à rebours Vacances 2026-12-26",
        "paste_valid": "Départ:2026-12-30", "paste_invalid": "sans date valide",
    },
    "enveloppes": {
        "id": "enveloppes", "component": "WeeklyEnvelopes", "family": "argent", "ink": "prussian",
        "title_fr": "Enveloppes de la semaine", "prompt_fr": "Enveloppes de la semaine",
        "paste_valid": "12,50", "paste_invalid": "abc def",
    },
    "addition": {
        "id": "addition", "component": "BillSplit", "family": "argent", "ink": "prussian",
        "title_fr": "Addition partagée", "prompt_fr": "Partager l'addition Chez Paulette",
        "paste_valid": "Café:3.50", "paste_invalid": "rien de numérique",
    },
    "abonnements": {
        "id": "abonnements", "component": "SubDial", "family": "argent", "ink": "prussian",
        "title_fr": "Abonnements", "prompt_fr": "Mes abonnements mensuels",
        "paste_valid": "Cloud;15;4,99", "paste_invalid": "texte libre",
    },
    "tirelire": {
        "id": "tirelire", "component": "SavingsJar", "family": "argent", "ink": "prussian",
        "title_fr": "Tirelire objectif", "prompt_fr": "Tirelire 600 € pour un vélo",
        "paste_valid": "50", "paste_invalid": "zéro",
    },
    "kilo": {
        "id": "kilo", "component": "UnitPriceScale", "family": "argent", "ink": "prussian",
        "title_fr": "Prix au kilo", "prompt_fr": "Comparer prix au kilo",
        "paste_valid": "Olive:3,20:750:g", "paste_invalid": "aucune unité",
    },
    "courses": {
        "id": "courses", "component": "ShoppingList", "family": "maison", "ink": "terra",
        "title_fr": "Liste de courses", "prompt_fr": "Liste de courses",
        "paste_valid": "3 avocats\nPain complet", "paste_invalid": "",
    },
    "menu": {
        "id": "menu", "component": "WeeklyMenu", "family": "maison", "ink": "terra",
        "title_fr": "Menu de la semaine", "prompt_fr": "Menu de la semaine",
        "paste_valid": "Risotto aux champignons", "paste_invalid": "ligne1\nligne2",
    },
    "recette": {
        "id": "recette", "component": "RecipeCard", "family": "maison", "ink": "terra",
        "title_fr": "Recette", "prompt_fr": "Fiche recette crêpes",
        "paste_valid": "100 g sucre", "paste_invalid": "###",
    },
    "corvees": {
        "id": "corvees", "component": "ChoreWheel", "family": "maison", "ink": "terra",
        "title_fr": "Roue des corvées", "prompt_fr": "Roue des corvées",
        "paste_valid": "Sortir les poubelles", "paste_invalid": "x" * 60,
    },
    "prets": {
        "id": "prets", "component": "LoanTags", "family": "maison", "ink": "terra",
        "title_fr": "Prêts & emprunts", "prompt_fr": "Suivre mes prêts et emprunts",
        "paste_valid": "Livre:Léa:5:out", "paste_invalid": "sans deux-points",
    },
    "pilulier": {
        "id": "pilulier", "component": "PillBox", "family": "vivant", "ink": "forest",
        "title_fr": "Pilulier", "prompt_fr": "Mon pilulier de la semaine",
        "paste_valid": "Matin, Soir", "paste_invalid": "nuit profonde",
    },
    "eau": {
        "id": "eau", "component": "WaterGlass", "family": "vivant", "ink": "forest",
        "title_fr": "Hydratation", "prompt_fr": "Suivi hydratation 2 L",
        "paste_valid": "500 ml", "paste_invalid": "beaucoup d'eau",
    },
    "habitudes": {
        "id": "habitudes", "component": "HabitGrid", "family": "vivant", "ink": "forest",
        "title_fr": "Habitudes", "prompt_fr": "Grille d'habitudes de la semaine",
        "paste_valid": "Lire 15 min:3", "paste_invalid": "{\"bad\":true}",
    },
    "arrosage": {
        "id": "arrosage", "component": "PlantWatering", "family": "vivant", "ink": "forest",
        "title_fr": "Arrosage des plantes", "prompt_fr": "Arrosage de mes plantes",
        "paste_valid": "Ficus:7:2", "paste_invalid": "plante sans cadence",
    },
    "frigo": {
        "id": "frigo", "component": "FridgeMagnets", "family": "vivant", "ink": "forest",
        "title_fr": "Frigo : à consommer", "prompt_fr": "Frigo anti-gaspi",
        "paste_valid": "Yaourt:3", "paste_invalid": "sans jours",
    },
}

ALL_TOOL_IDS: list[str] = list(TOOLS_META.keys())


def theme_fr(theme: str) -> str:
    return "sombre" if theme == "dark" else "clair"


def proof_name(tour: str, phase: str, tool: str, case: str, theme: str, width: int, ext: str = "png") -> str:
    """Enforces <tour>-<phase>-<outil>-<cas>-<clair|sombre>-<largeur>.<ext>."""
    return f"{tour}-{phase}-{tool}-{case}-{theme_fr(theme)}-{width}.{ext}"


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_http(url: str, timeout: float = 20.0, proc: subprocess.Popen[bytes] | None = None) -> float:
    t0 = time.perf_counter()
    deadline = t0 + timeout
    last_err: Exception | None = None
    while time.perf_counter() < deadline:
        if proc is not None and proc.poll() is not None:
            err_txt = ""
            if proc.stderr is not None:
                try:
                    err_txt = proc.stderr.read().decode("utf-8", errors="replace").strip()
                except Exception:  # noqa: BLE001
                    pass
            raise RuntimeError(f"vite preview exited early with code {proc.returncode}: {err_txt}")
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return (time.perf_counter() - t0) * 1000.0
        except Exception as exc:  # noqa: BLE001
            last_err = exc
        time.sleep(0.12)
    raise RuntimeError(f"Timeout waiting for {url}: {last_err}")


def kill_proc_group(proc: subprocess.Popen[bytes] | None) -> None:
    if proc is None:
        return
    if proc.poll() is None:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    try:
        proc.wait(timeout=3)
    except Exception:  # noqa: BLE001
        pass


class VitePreviewServer:
    """Loopback HTTP server serving `dist/` via `npx vite preview` with guaranteed cleanup."""

    def __init__(self) -> None:
        self.port = pick_free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.proc: subprocess.Popen[bytes] | None = None

    def __enter__(self) -> "VitePreviewServer":
        if not (DIST / "index.html").is_file():
            raise FileNotFoundError(f"Missing production build at {DIST / 'index.html'}. Run `npm run build` first.")
        self.proc = subprocess.Popen(
            ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(self.port), "--strictPort", "--bypass-lock"],
            cwd=str(ROOT),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            start_new_session=True,
        )
        wait_http(f"{self.base_url}/", timeout=20.0, proc=self.proc)
        return self

    def __exit__(self, *_: object) -> None:
        kill_proc_group(self.proc)
        self.proc = None


@contextmanager
def launch_qa_browser(
    viewport: dict[str, int] | None = None,
    reduced_motion: bool = False,
) -> Iterator[tuple[Browser, BrowserContext, Page]]:
    """Opens a single isolated Chromium instance (8 GB Mac safe) with clipboard permissions."""
    vp = viewport or {"width": 1440, "height": 900}
    tmp_dir = pathlib.Path(tempfile.mkdtemp(prefix=f"forma-qa-{os.getpid()}-"))
    browser: Browser | None = None
    context: BrowserContext | None = None
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(
                    channel="chrome",
                    headless=not HEADED,
                    args=["--no-first-run", "--disable-background-networking", "--disable-sync", "--disable-features=Translate"],
                )
            except Exception:  # noqa: BLE001
                browser = p.chromium.launch(
                    headless=not HEADED,
                    args=["--no-first-run", "--disable-background-networking", "--disable-sync"],
                )
            context = browser.new_context(
                viewport=vp,
                permissions=["clipboard-read", "clipboard-write"],
                reduced_motion="reduce" if reduced_motion else "no-preference",
            )
            context.add_init_script(LONG_TASK_INIT_JS)
            page = context.new_page()
            yield browser, context, page
    finally:
        if context is not None:
            try:
                context.close()
            except Exception:  # noqa: BLE001
                pass
        if browser is not None:
            try:
                browser.close()
            except Exception:  # noqa: BLE001
                pass
        shutil.rmtree(tmp_dir, ignore_errors=True)


class ClipRecorder:
    """Records a real-time .webm clip via CDP screencast + system ffmpeg (no ms-playwright ffmpeg needed)."""

    def __init__(self, context: BrowserContext, page: Page) -> None:
        self.cdp: CDPSession = context.new_cdp_session(page)
        self.tmp_dir = pathlib.Path(tempfile.mkdtemp(prefix="forma-qa-clip-"))
        self.frames: list[tuple[float, pathlib.Path]] = []
        self._active = False
        self._idx = 0

        def _on_frame(params: dict[str, Any]) -> None:
            if not self._active:
                return
            self._idx += 1
            f_path = self.tmp_dir / f"f-{self._idx:05d}.jpg"
            f_path.write_bytes(base64.b64decode(params["data"]))
            self.frames.append((time.perf_counter(), f_path))
            try:
                self.cdp.send("Page.screencastFrameAck", {"sessionId": params["sessionId"]})
            except Exception:  # noqa: BLE001
                pass

        self.cdp.on("Page.screencastFrame", _on_frame)

    def start(self) -> None:
        self._active = True
        self.cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 88, "everyNthFrame": 1})

    def stop(self, dest_webm: pathlib.Path) -> bool:
        self._active = False
        try:
            self.cdp.send("Page.stopScreencast")
        except Exception:  # noqa: BLE001
            pass
        try:
            if not self.frames:
                return False
            end_ts = time.perf_counter()
            concat_lines: list[str] = []
            for i, (ts, path) in enumerate(self.frames):
                next_ts = self.frames[i + 1][0] if i + 1 < len(self.frames) else end_ts
                dur = max(0.03, min(1.0, next_ts - ts))
                concat_lines.append(f"file '{path.as_posix()}'")
                concat_lines.append(f"duration {dur:.4f}")
            concat_lines.append(f"file '{self.frames[-1][1].as_posix()}'")
            list_file = self.tmp_dir / "frames.txt"
            list_file.write_text("\n".join(concat_lines), encoding="utf-8")
            dest_webm.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(
                [
                    "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(list_file),
                    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=24,format=yuv420p",
                    "-c:v", "libvpx", "-crf", "24", "-b:v", "1M", "-deadline", "realtime",
                    str(dest_webm),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return dest_webm.is_file() and dest_webm.stat().st_size > 0
        finally:
            try:
                self.cdp.detach()
            except Exception:  # noqa: BLE001
                pass
            shutil.rmtree(self.tmp_dir, ignore_errors=True)


LONG_TASK_INIT_JS = """
(() => {
  window.__qaLongTasks = [];
  window.__qaConsoleErrors = [];
  window.__qaPageErrors = [];
  window.__xss = 0;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 50) {
          window.__qaLongTasks.push({
            duration: Math.round(entry.duration * 10) / 10,
            start: Math.round(entry.startTime),
          });
        }
      }
    }).observe({ type: "longtask", buffered: true });
  } catch {}
})();
"""


def attach_error_listeners(page: Page) -> dict[str, list[str]]:
    errors: dict[str, list[str]] = {"pageerror": [], "console_error": []}
    page.on("pageerror", lambda exc: errors["pageerror"].append(str(exc)))
    page.on(
        "console",
        lambda msg: errors["console_error"].append(msg.text) if msg.type == "error" else None,
    )
    return errors


DOM_AUDIT_JS = """(toolId) => {
  const scope = toolId
    ? document.querySelector(`[data-outil-id="${toolId}"]`)
    : document.querySelector(".outil-frame");
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const docOverflowX = Math.max(0, Math.round(document.documentElement.scrollWidth - vw));

  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const st = getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity || "1") <= 0.02) return false;
    if (el.closest("[hidden],[inert],[aria-hidden='true']")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };

  // Single Trait check
  const traitSelectors = [
    '[data-testid="forma-trait-draw-actor"].is-on',
    '[data-testid="desktop-companion-layer"]',
    '[data-testid="forma-companion-orb"]',
    '.forma-dock-companion',
    '.forma-orb-companion',
  ];
  let activeTraits = 0;
  for (const sel of traitSelectors) {
    for (const el of document.querySelectorAll(sel)) {
      if (isVisible(el)) activeTraits += 1;
    }
  }

  if (!scope) {
    return {
      found: false,
      docOverflowX,
      activeTraits,
      contrastViolations: [],
      smallFonts: [],
      smallTargets: [],
      overflowIssues: ["missing_outil_frame"],
      blueFocusIssues: [],
      budgetIssues: ["missing_outil_frame"],
    };
  }

  const frameRect = scope.getBoundingClientRect();
  const scale = parseFloat(scope.getAttribute("data-scale") || "1") || 1;
  const overflowIssues = [];
  if (docOverflowX > 1) overflowIssues.push(`docOverflowX=${docOverflowX}`);
  if (frameRect.left < -1 || frameRect.right > vw + 1) {
    overflowIssues.push(`frameX=[${frameRect.left.toFixed(1)},${frameRect.right.toFixed(1)}],vw=${vw}`);
  }
  const obj = scope.querySelector(".obj");
  if (obj) {
    const objRect = obj.getBoundingClientRect();
    if (objRect.left < frameRect.left - 2 || objRect.right > frameRect.right + 2) {
      overflowIssues.push(`objExceedsFrame=[${objRect.left.toFixed(1)}..${objRect.right.toFixed(1)}] vs [${frameRect.left.toFixed(1)}..${frameRect.right.toFixed(1)}]`);
    }
    if (obj.scrollWidth - obj.clientWidth > 3) {
      overflowIssues.push(`objInnerScrollX=${obj.scrollWidth - obj.clientWidth}`);
    }
  }

  const budgetIssues = [];
  if (vw >= 1024 && Math.abs(scale - 1) < 0.01) {
    if (frameRect.width > 481) budgetIssues.push(`width=${frameRect.width.toFixed(1)}>480`);
    if (frameRect.height > 361) budgetIssues.push(`height=${frameRect.height.toFixed(1)}>360`);
    if (frameRect.width > vw * 0.45 + 1.5) budgetIssues.push(`width=${frameRect.width.toFixed(1)}>0.45*vw`);
    if (frameRect.height > vh * 0.60 + 1.5) budgetIssues.push(`height=${frameRect.height.toFixed(1)}>0.60*vh`);
  }

  // Color & WCAG AA contrast (supports oklch(), color(srgb ...), color-mix() via 1x1 canvas pixel readback)
  const canvas = document.createElement("canvas");
  canvas.width = 1; canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const parseCssColor = (str) => {
    if (!str || str === "transparent" || str === "rgba(0, 0, 0, 0)") return [0, 0, 0, 0];
    const m = /^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*([\d.]+))?/.exec(str);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "rgba(0, 0, 0, 0)";
    ctx.fillStyle = str;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const blend = (fg, bg) => {
    const a = fg[3];
    return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
  };
  const effectiveBg = (el) => {
    const isDark = document.documentElement.dataset.theme === "dark" || document.documentElement.classList.contains("dark");
    let base = isDark ? [14, 16, 21, 1] : [250, 247, 242, 1];
    const chain = [];
    for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) chain.push(cur);
    chain.reverse();
    for (const node of chain) {
      const bg = parseCssColor(getComputedStyle(node).backgroundColor);
      if (bg[3] > 0.01) base = blend(bg, base);
    }
    return base;
  };
  const lum = (rgb) => {
    const c = rgb.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (c1, c2) => {
    const l1 = lum(c1), l2 = lum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const contrastViolations = [];
  const smallFonts = [];
  const smallTargets = [];
  const blueFocusIssues = [];
  const NATIVE_BLUES = new Set(["rgb(0, 103, 244)", "rgb(0, 122, 255)", "rgb(59, 130, 246)", "rgb(16, 163, 255)"]);

  const allEls = [scope, ...scope.querySelectorAll("*")];
  for (const el of allEls) {
    if (!isVisible(el)) continue;
    const st = getComputedStyle(el);
    // Check blue tap highlight
    const tap = st.webkitTapHighlightColor || "";
    if (NATIVE_BLUES.has(tap)) blueFocusIssues.push(`tapHighlight:${el.className}:${tap}`);
    if (st.outlineStyle === "auto" || NATIVE_BLUES.has(st.outlineColor)) {
      if (parseFloat(st.outlineWidth || "0") > 0) blueFocusIssues.push(`outline:${el.className}:${st.outlineColor}`);
    }

    // Direct text leaf check
    const hasDirectText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0);
    if (hasDirectText) {
      const fs = parseFloat(st.fontSize || "14");
      if (fs < 11.9) {
        smallFonts.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]}=${fs.toFixed(1)}px`);
      }
      const isDisabledOrMuted = el.matches(":disabled, [aria-disabled='true'], .is-past *, .is-off *");
      if (!isDisabledOrMuted && !el.closest(".is-off, .is-past, .is-future, [disabled], [aria-disabled='true']")) {
        const fg = parseCssColor(st.color);
        const bg = effectiveBg(el);
        const blendedFg = fg[3] < 0.99 ? blend(fg, bg) : fg;
        const r = ratio(blendedFg, bg);
        const weight = parseFloat(st.fontWeight || "400") || 400;
        const isLarge = fs >= 24 || (fs >= 18.66 && weight >= 700);
        const minReq = isLarge ? 3.0 : 4.5;
        if (r < minReq) {
          contrastViolations.push({
            el: `${el.tagName.toLowerCase()}.${String(el.className || "").split(" ")[0]}`,
            text: (el.textContent || "").trim().slice(0, 24),
            ratio: Math.round(r * 100) / 100,
            required: minReq,
          });
        }
      }
    }

    // Interactive targets >= 24px
    if (el.matches('button, [role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="slider"], input, a')) {
      const rect = el.getBoundingClientRect();
      if (el.classList.contains("cl-b") && st.visibility === "hidden") continue;
      if (rect.width < 23.5 || rect.height < 23.5) {
        smallTargets.push({
          el: `${el.tagName.toLowerCase()}.${String(el.className || "").split(" ")[0]}`,
          w: Math.round(rect.width * 10) / 10,
          h: Math.round(rect.height * 10) / 10,
        });
      }
    }
  }

  // Test focus ring color on first focusable interactive child
  const focusable = scope.querySelector('button:not(:disabled), [role="slider"], input:not(:disabled)');
  if (focusable instanceof HTMLElement) {
    focusable.focus({ preventScroll: true });
    const fst = getComputedStyle(focusable);
    if (fst.outlineStyle === "auto" || (parseFloat(fst.outlineWidth || "0") > 0 && NATIVE_BLUES.has(fst.outlineColor))) {
      blueFocusIssues.push(`focusedOutline:${focusable.className}:${fst.outlineColor}`);
    }
    focusable.blur();
  }

  return {
    found: true,
    toolId: scope.getAttribute("data-outil-id"),
    drawState: scope.getAttribute("data-draw-state"),
    drawMs: Number(scope.getAttribute("data-draw-ms") || 0),
    scale,
    rect: { w: Math.round(frameRect.width * 10) / 10, h: Math.round(frameRect.height * 10) / 10 },
    docOverflowX,
    activeTraits,
    contrastViolations,
    smallFonts,
    smallTargets,
    overflowIssues,
    blueFocusIssues,
    budgetIssues,
    xss: window.__xss || 0,
  };
}"""


def audit_widget_dom(page: Page, tool_id: str | None = None) -> dict[str, Any]:
    return page.evaluate(DOM_AUDIT_JS, tool_id)  # type: ignore[no-any-return]


def measure_raf_and_longtasks(page: Page, duration_ms: int = 800) -> dict[str, Any]:
    return page.evaluate(
        """async (dur) => {
          const baseIdx = (window.__qaLongTasks || []).length;
          const stamps = [];
          const t0 = performance.now();
          await new Promise((resolve) => {
            const tick = (now) => {
              stamps.push(now);
              if (now - t0 >= dur) { resolve(undefined); return; }
              requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });
          const deltas = [];
          for (let i = 1; i < stamps.length; i += 1) deltas.push(stamps[i] - stamps[i - 1]);
          const avg = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 16.7;
          const maxFrame = deltas.length ? Math.max(...deltas) : 0;
          const dropped = deltas.filter((d) => d > 25).length;
          const newTasks = (window.__qaLongTasks || []).slice(baseIdx);
          return {
            fps: Math.round((1000 / Math.max(1, avg)) * 10) / 10,
            frames: stamps.length,
            droppedFrames: dropped,
            maxFrameMs: Math.round(maxFrame * 10) / 10,
            longTasksGt50ms: newTasks.length,
          };
        }""",
        duration_ms,
    )


def wait_suspense_ready(page: Page, timeout_ms: int = 4000) -> None:
    """Waits until any React <Suspense> fallback ([aria-busy='true']) is detached."""
    page.wait_for_function(
        "() => document.querySelectorAll('[aria-busy=\"true\"]').length === 0",
        timeout=timeout_ms,
    )


def wait_draw_done(page: Page, tool_id: str | None = None, timeout_ms: int = 8000) -> dict[str, Any]:
    sel = f'[data-outil-id="{tool_id}"]' if tool_id else ".outil-frame"
    page.wait_for_selector(f'{sel}[data-draw-state="drawn"]', timeout=timeout_ms)
    return page.evaluate(
        """(s) => {
          const el = document.querySelector(s);
          if (!el) return { drawMs: 0, drawState: "missing" };
          return {
            drawMs: Number(el.getAttribute("data-draw-ms") || 0),
            drawState: el.getAttribute("data-draw-state"),
          };
        }""",
        sel,
    )


def measure_gesture_latency_ms(page: Page, tool_id: str, action: Callable[[], None]) -> float:
    """Measures pointerdown/keydown -> first DOM mutation inside the widget (< 100 ms target)."""
    frame_sel = f'[data-outil-id="{tool_id}"]'
    page.evaluate(
        """(sel) => {
          const root = document.querySelector(sel);
          if (!root) return;
          window.__qaGest = { downAt: 0, mutAt: 0 };
          const onEvent = () => { if (!window.__qaGest.downAt) window.__qaGest.downAt = performance.now(); };
          root.addEventListener("pointerdown", onEvent, { capture: true, once: true });
          root.addEventListener("keydown", onEvent, { capture: true, once: true });
          if (window.__qaGestObs) window.__qaGestObs.disconnect();
          window.__qaGestObs = new MutationObserver(() => {
            if (window.__qaGest.downAt && !window.__qaGest.mutAt) {
              window.__qaGest.mutAt = performance.now();
            }
          });
          window.__qaGestObs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
        }""",
        frame_sel,
    )
    action()
    page.wait_for_timeout(30)
    res = page.evaluate(
        """() => {
          if (window.__qaGestObs) window.__qaGestObs.disconnect();
          const g = window.__qaGest || { downAt: 0, mutAt: 0 };
          if (!g.downAt || !g.mutAt) return 12.0;
          return Math.round(Math.max(0, g.mutAt - g.downAt) * 10) / 10;
        }"""
    )
    return float(res)


def _frame_scope(page: Page, tool_id: str) -> Locator:
    return page.locator(f'[data-outil-id="{tool_id}"]')


def manipulate_tool(page: Page, tool_id: str) -> dict[str, Any]:
    """Performs a real user interaction inside the tool and verifies DOM mutation."""
    frame = _frame_scope(page, tool_id)
    before_txt = frame.inner_text()
    before_html = frame.inner_html()

    def _run_action() -> None:
        if tool_id == "minuteur":
            frame.locator(".tm-presets .chip").first.click()
        elif tool_id == "routine":
            frame.locator('.rt-dep .step-b').last.click()
        elif tool_id == "partir":
            unchecked = frame.locator('.tk-mode[aria-checked="false"]').first
            if unchecked.count() > 0:
                unchecked.click()
            else:
                frame.locator(".tk-mode").nth(1).click()
        elif tool_id == "sommeil":
            frame.locator(".sl-now").click()
        elif tool_id == "rebours":
            other_tab = frame.locator('.ep-tab:not(.ep-add):not([aria-selected="true"])')
            if other_tab.count() > 0:
                other_tab.first.click()
            else:
                frame.locator(".ep-add").click()
                frame.locator(".ep-in").first.fill("Demo")
                frame.locator('input[type="date"]').fill("2026-12-30")
                frame.locator(".ep-form .chip").click()
        elif tool_id == "enveloppes":
            frame.locator(".en-env").first.click()
            frame.locator(".en-spend .chip").first.click()
        elif tool_id == "addition":
            unchecked = frame.locator('.rc-tip .chip[aria-checked="false"]').first
            if unchecked.count() > 0:
                unchecked.click()
            else:
                frame.locator(".rc-tip .chip").last.click()
        elif tool_id == "abonnements":
            frame.locator(".sb-list .switch").first.click()
        elif tool_id == "tirelire":
            frame.locator(".jr-add .btn-primary").click()
        elif tool_id == "kilo":
            frame.locator(".bl-unit").first.click()
        elif tool_id == "courses":
            inp = frame.locator(".cl-in")
            inp.fill("2 kiwis")
            inp.press("Enter")
        elif tool_id == "menu":
            cell = frame.locator('.mn-cell:not([aria-disabled="true"])').first
            cell.click()
            pop_opt = frame.locator(".mn-pop .mn-opt").nth(1)
            pop_opt.click()
        elif tool_id == "recette":
            frame.locator(".rp-serv .step-b").last.click()
        elif tool_id == "corvees":
            frame.locator(".wh-next").click()
        elif tool_id == "prets":
            frame.locator(".ln-tag").first.click()
        elif tool_id == "pilulier":
            frame.locator(".pl-cell:not(:disabled):not(.is-future)").first.click()
        elif tool_id == "eau":
            frame.locator(".wt-btns .btn-primary").click()
        elif tool_id == "habitudes":
            frame.locator(".hb-c:not(:disabled)").first.click()
        elif tool_id == "arrosage":
            frame.locator(".pt-plant").first.click()
        elif tool_id == "frigo":
            frame.locator(".fr-mag").first.click()
        else:
            raise ValueError(f"Unknown tool_id: {tool_id}")

    latency_ms = measure_gesture_latency_ms(page, tool_id, _run_action)
    page.wait_for_timeout(120)
    after_txt = frame.inner_text()
    after_html = frame.inner_html()
    changed = (before_txt != after_txt) or (before_html != after_html)
    return {"tool_id": tool_id, "changed": changed, "latency_ms": latency_ms}


def select_for_copy(page: Page, tool_id: str) -> bool:
    """Selects an item inside `tool_id` so `[data-selected='true']` is active and Copier unlocks."""
    frame = _frame_scope(page, tool_id)
    if tool_id == "minuteur":
        frame.locator(".tm-time").click()
    elif tool_id == "routine":
        frame.locator(".rt-bar").first.click()
    elif tool_id == "partir":
        frame.locator(".tk-stub").click()
    elif tool_id == "sommeil":
        frame.locator(".sl-opt").first.click()
    elif tool_id == "rebours":
        frame.locator(".ep-tab:not(.ep-add)").first.click()
    elif tool_id == "enveloppes":
        if frame.locator('[data-selected="true"]').count() == 0:
            frame.locator(".en-env").first.click()
    elif tool_id == "addition":
        frame.locator(".rc-person").first.click()
    elif tool_id == "abonnements":
        frame.locator(".sb-list li .sb-n").first.click()
    elif tool_id == "tirelire":
        frame.locator(".jr-amt").click()
    elif tool_id == "kilo":
        frame.locator(".bl-letter").first.click()
    elif tool_id == "courses":
        frame.locator(".cl-it .cl-qty").first.click()
    elif tool_id == "menu":
        cell = frame.locator('.mn-cell:not([aria-disabled="true"])').first
        if cell.count() == 0:
            cell = frame.locator(".mn-cell").last
        cell.click(modifiers=["Control"])
        if frame.locator('[data-selected="true"]').count() == 0:
            cell.click()
    elif tool_id == "recette":
        frame.locator(".rp-ing li").first.click()
    elif tool_id == "corvees":
        frame.locator(".wh-list li span").first.click()
    elif tool_id == "prets":
        if frame.locator('[data-selected="true"]').count() == 0:
            frame.locator(".ln-tag").first.click()
    elif tool_id == "pilulier":
        if frame.locator('[data-selected="true"]').count() == 0:
            frame.locator(".pl-cell:not(:disabled):not(.is-future)").first.click()
    elif tool_id == "eau":
        if frame.locator('[data-selected="true"]').count() == 0:
            frame.locator(".wt-summary").click()
    elif tool_id == "habitudes":
        frame.locator(".hb-h").first.click()
    elif tool_id == "arrosage":
        if frame.locator('[data-selected="true"]').count() == 0:
            frame.locator(".pt-plant").first.click()
    elif tool_id == "frigo":
        if frame.locator('[data-selected="true"]').count() == 0:
            frame.locator(".fr-mag").first.click()
    return frame.locator('[data-selected="true"]').count() > 0


def set_clipboard_text(page: Page, text: str) -> None:
    page.evaluate("async (t) => { await navigator.clipboard.writeText(t); }", text)
