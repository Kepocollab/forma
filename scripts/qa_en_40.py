#!/usr/bin/env python3
"""Suite 1: 45-case English end-to-end Playwright QA campaign (EN-01..EN-45) against built dist/."""
from __future__ import annotations

import argparse
import http.client
import http.server
import json
import os
import pathlib
import re
import signal
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import suppress
from typing import Any

from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from qa_en_cases import EN_CASES

ROOT = SCRIPT_DIR.parent
DEFAULT_DIST = ROOT / "dist"
DEFAULT_OUT_DIR = pathlib.Path("/tmp/trait-qa-en")

FRENCH_LEAK_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("Pâtes", re.compile(r"\bPâtes\b")),
    ("Crêpes", re.compile(r"\bCrêpes?\b")),
    ("pièce", re.compile(r"\bpièces?\b", re.I)),
    ("Vélo", re.compile(r"\bVélo\b")),
    ("Chez Paulette", re.compile(r"\bChez\s+Paulette\b", re.I)),
    ("L M M J V S D", re.compile(r"\bL\s+M\s+M\s+J\s+V\s+S\s+D\b")),
    ("Pourboire", re.compile(r"\bPourboire\b", re.I)),
    ("à prendre", re.compile(r"\bà\s+prendre\b", re.I)),
    ("par mois", re.compile(r"\bpar\s+mois\b", re.I)),
    ("par an", re.compile(r"\bpar\s+an\b", re.I)),
    ("par semaine", re.compile(r"\bpar\s+semaine\b", re.I)),
    ("À ce rythme", re.compile(r"\bÀ\s+ce\s+rythme\b", re.I)),
    ("Pars à", re.compile(r"\bPars\s+à\b")),
    ("Enveloppes", re.compile(r"\bEnveloppes\b")),
    ("Addition partagée", re.compile(r"\bAddition\s+partagée\b", re.I)),
    ("Liste de courses", re.compile(r"\bListe\s+de\s+courses\b", re.I)),
    ("Menu de la semaine", re.compile(r"\bMenu\s+de\s+la\s+semaine\b", re.I)),
    ("Roue des corvées", re.compile(r"\bRoue\s+des\s+corvées\b", re.I)),
    ("Prêts & emprunts", re.compile(r"\bPrêts\s*&\s*emprunts\b", re.I)),
    ("Pilulier", re.compile(r"\bPilulier\b")),
    ("Hydratation", re.compile(r"\bHydratation\b")),
    ("Arrosage", re.compile(r"\bArrosage\b")),
    ("Salle de sport", re.compile(r"\bSalle\s+de\s+sport\b", re.I)),
    ("Économie :", re.compile(r"\bÉconomie\s*:")),
    ("le moins cher", re.compile(r"\ble\s+moins\s+cher\b", re.I)),
    ("Choisir un outil", re.compile(r"\bChoisir\s+un\s+outil\b", re.I)),
    ("Dentiste", re.compile(r"\bDentiste\b")),
    ("Semaine suivante", re.compile(r"\bSemaine\s+suivante\b", re.I)),
    ("Cette semaine", re.compile(r"\bCette\s+semaine\b", re.I)),
    ("Réveil", re.compile(r"\bRéveil\b")),
    ("Départ", re.compile(r"\bDépart\b")),
    ("Marge", re.compile(r"\bMarge\b")),
    ("Coucher", re.compile(r"\bCoucher\b")),
    ("a payé", re.compile(r"\ba\s+payé\b")),
    ("à dépenser", re.compile(r"\bà\s+dépenser\b", re.I)),
    ("Enregistrer", re.compile(r"\bEnregistrer\b")),
    ("Réinitialiser", re.compile(r"\bRéinitialiser\b")),
    ("Minuteur", re.compile(r"\bMinuteur\b")),
    ("Ingrédients", re.compile(r"\bIngrédients\b")),
]

TOOL_ID_TO_COMPONENT: dict[str, str] = {
    "minuteur": "KitchenTimer",
    "routine": "MorningRoutine",
    "partir": "LeaveWhen",
    "sommeil": "SleepCycles",
    "rebours": "CountdownBlock",
    "enveloppes": "WeeklyEnvelopes",
    "addition": "BillSplit",
    "abonnements": "SubDial",
    "tirelire": "SavingsJar",
    "kilo": "UnitPriceScale",
    "courses": "ShoppingList",
    "menu": "WeeklyMenu",
    "recette": "RecipeCard",
    "corvees": "ChoreWheel",
    "prets": "LoanTags",
    "pilulier": "PillBox",
    "eau": "WaterGlass",
    "habitudes": "HabitGrid",
    "arrosage": "PlantWatering",
    "frigo": "FridgeMagnets",
    "git-commit": "GitCommitBox",
    "git-history": "GitTimeMachine",
    "git-branch": "GitBranchSwitch",
    "git-sync": "GitSyncBridge",
    "git-conflict": "GitConflictArbiter",
    "gh-pr": "GitHubPrGate",
    "gh-diff": "GitHubDiffLens",
    "gh-issues": "GitHubIssuesBoard",
    "gh-ci": "GitHubCiBench",
    "gh-repo": "GitHubRepoShelf",
    "gmail": "GmailStack",
    "drive": "DriveTray",
    "calendar": "CalendarPlanner",
    "monid-trends": "MonidTrendPulse",
    "monid-reviews": "MonidReviewGauge",
    "monid-signals": "MonidSignalSheet",
    "sys-monitor": "SystemMonitor",
    "disk-map": "DiskMap",
}

STATUS_TO_COMPONENT: dict[str, str] = {
    "clarify": "OutilClarify",
    "plugin": "OutilPluginPrompt",
    "fallback": "OutilFallback",
}

CAPTURE_SURFACE_JS = r"""() => {
  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") <= 0.02) return false;
    if (el.closest("[hidden],[inert],[data-closing='true']")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };

  const extractReadable = (root) => {
    if (!root) return "";
    const parts = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const t = (node.textContent || "").replace(/\s+/g, " ").trim();
        if (t) parts.push(t);
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node;
      if (el.getAttribute("aria-hidden") === "true" || el.hasAttribute("hidden") || el.hasAttribute("inert")) return;
      if (el.dataset && el.dataset.testid === "widget-action-bar") return;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      if (el.classList && el.classList.contains("tm-liquid")) {
        const lbl = el.getAttribute("aria-label");
        if (lbl) parts.push(lbl);
        return;
      }
      if (el.tagName === "INPUT") {
        const tp = (el.getAttribute("type") || "text").toLowerCase();
        if (tp === "range") {
          parts.push(`[slider:${el.getAttribute("aria-label") || ""}=${el.value}]`);
        } else if (el.value) {
          parts.push(el.value);
        }
        return;
      }
      if (el.tagName === "TEXTAREA") {
        if (el.value) parts.push(el.value);
        return;
      }
      for (const ch of el.childNodes) walk(ch);
    };
    walk(root);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  };

  const overlay = document.querySelector('[data-testid="desktop-openui-overlay"]');
  const reply = document.querySelector('[data-testid="desktop-companion-reply"]:not([data-closing="true"])');
  const overlayVis = isVisible(overlay);
  const replyVis = isVisible(reply);

  const outils = overlay
    ? Array.from(overlay.querySelectorAll("[data-outil-id]")).filter(isVisible).map((el) => el.getAttribute("data-outil-id"))
    : [];
  const statuses = overlay
    ? Array.from(overlay.querySelectorAll("[data-outil-status]")).filter(isVisible).map((el) => el.getAttribute("data-outil-status"))
    : [];

  const domSignals = {
    weightedMatrix: Boolean(overlay && overlay.querySelector(".matrix-head")),
    budgetSplit: Boolean(overlay && overlay.querySelector('[data-testid="budget-split-total"]')),
    dataTable: Boolean(overlay && overlay.querySelector('[data-testid="forma-data-table"]')),
    timelineBoard: Boolean(overlay && overlay.querySelector('[data-testid="forma-timeline-board"]')),
    checklistBoard: Boolean(overlay && overlay.querySelector("[data-checklist]")),
    notebookBoard: Boolean(overlay && overlay.querySelector('[data-testid="openui-notebook-board"]')),
    logStream: Boolean(overlay && overlay.querySelector('[data-testid="log-stream"], .forma-log-stream')),
    toggleSwitch: Boolean(overlay && overlay.querySelector('[role="switch"]')),
    sliderControl: Boolean(overlay && overlay.querySelector('input[type="range"]')),
    choiceBar: Boolean(overlay && overlay.querySelector('[role="radiogroup"]')),
  };

  // Specific structured extractors
  const dayHeaders = overlay
    ? Array.from(overlay.querySelectorAll(".hb-dh, .pl-dh, .mn-dh")).map((e) => (e.textContent || "").trim()).filter(Boolean)
    : [];

  const billInfo = overlay && overlay.querySelector('[data-outil-id="addition"]') ? (() => {
    const root = overlay.querySelector('[data-outil-id="addition"]');
    const totalEl = root.querySelector(".rc-total .tm-liquid");
    const totalText = totalEl ? totalEl.getAttribute("aria-label") : (root.querySelector(".rc-total")?.textContent || "");
    const people = Array.from(root.querySelectorAll(".rc-person")).map((p) => ({
      text: extractReadable(p),
    }));
    const items = Array.from(root.querySelectorAll(".rc-items li")).map((li) => extractReadable(li));
    const checkedTip = root.querySelector('.rc-tip .chip[aria-checked="true"]')?.textContent?.trim() || "";
    const sub = root.querySelector(".rc-sub")?.textContent?.trim() || "";
    const owe = extractReadable(root.querySelector(".rc-owe"));
    return { totalText, peopleCount: people.length, people, itemCount: items.length, items, checkedTip, sub, owe };
  })() : null;

  const matrixInfo = overlay && overlay.querySelector(".matrix-head") ? (() => {
    const verdictName = overlay.querySelector(".matrix-verdict-name")?.textContent?.trim() || "";
    const verdictScore = overlay.querySelector(".matrix-verdict-score .tm-liquid")?.getAttribute("aria-label")
      || overlay.querySelector(".matrix-verdict-score")?.textContent?.trim() || "";
    const pickBadgeCount = overlay.querySelectorAll('[data-testid="matrix-pick-badge"]').length;
    const criteria = Array.from(overlay.querySelectorAll("[data-matrix-criterion]")).map((row) => ({
      label: row.querySelector(".matrix-criterion-label")?.textContent?.trim() || "",
      weight: row.querySelector('input[type="range"]')?.value || "",
      share: row.querySelector(".matrix-criterion-share")?.textContent?.trim() || "",
    }));
    const candidates = Array.from(overlay.querySelectorAll("[data-candidate-id]")).map((row) => ({
      id: row.getAttribute("data-candidate-id"),
      text: extractReadable(row),
      selected: row.querySelector('button[aria-pressed="true"]') !== null,
    }));
    return { verdictName, verdictScore, pickBadgeCount, criteria, candidates };
  })() : null;

  const scaleInfo = overlay && overlay.querySelector('[data-outil-id="kilo"]') ? (() => {
    const root = overlay.querySelector('[data-outil-id="kilo"]');
    const readSide = (k) => {
      const tag = root.querySelector(`.bl-tag[data-k="${k}"]`);
      if (!tag) return null;
      return {
        name: tag.querySelector(".bl-name")?.value || "",
        price: tag.querySelector(".bl-price")?.value || "",
        qty: tag.querySelector(".bl-q")?.value || "",
        unit: tag.querySelector(".bl-unit")?.textContent?.trim() || "",
        per: tag.querySelector(".bl-per .tm-liquid")?.getAttribute("aria-label") || tag.querySelector(".bl-per")?.textContent?.trim() || "",
        isWin: tag.classList.contains("is-win"),
      };
    };
    return {
      a: readSide("a"),
      b: readSide("b"),
      verdict: root.querySelector(".bl-verdict")?.textContent?.trim() || "",
      text: extractReadable(root),
    };
  })() : null;

  const savingsInfo = overlay && overlay.querySelector('[data-outil-id="tirelire"]') ? (() => {
    const root = overlay.querySelector('[data-outil-id="tirelire"]');
    return {
      goal: root.querySelector(".jr-name")?.value || "",
      saved: root.querySelector(".jr-saved .tm-liquid")?.getAttribute("aria-label") || "",
      of: root.querySelector(".jr-of")?.textContent?.trim() || "",
      weeklyText: root.querySelector(".jr-rate b .tm-liquid")?.getAttribute("aria-label") || "",
      weeklySlider: root.querySelector('.jr-rate input[type="range"]')?.value || "",
      eta: root.querySelector(".jr-date .tm-liquid")?.getAttribute("aria-label") || "",
    };
  })() : null;

  const subInfo = overlay && overlay.querySelector('[data-outil-id="abonnements"]') ? (() => {
    const root = overlay.querySelector('[data-outil-id="abonnements"]');
    const rows = Array.from(root.querySelectorAll(".sb-list li")).map((li) => ({
      name: li.querySelector(".sb-n")?.textContent?.trim() || "",
      day: li.querySelector(".sb-d")?.textContent?.trim() || "",
      price: li.querySelector(".sb-p")?.textContent?.trim() || "",
      on: li.querySelector(".switch")?.getAttribute("aria-checked") === "true",
    }));
    return {
      month: root.querySelector(".sb-month .tm-liquid")?.getAttribute("aria-label") || "",
      year: root.querySelector(".sb-year .tm-liquid")?.getAttribute("aria-label") || "",
      rowCount: rows.length,
      rows,
    };
  })() : null;

  const budgetInfo = overlay && overlay.querySelector('[data-testid="budget-split-total"]') ? (() => {
    const total = overlay.querySelector('[data-testid="budget-split-total"]')?.textContent?.trim() || "";
    const rows = Array.from(overlay.querySelectorAll(".forma-budget-rows > *")).map((el) => extractReadable(el));
    return { total, rows };
  })() : null;

  const nativeSelectCount = document.querySelectorAll("select").length;
  const nativeDateCount = document.querySelectorAll('input[type="date"]').length;

  return {
    overlayVisible: overlayVis,
    surfaceKind: overlay?.getAttribute("data-surface-kind") || null,
    replyVisible: replyVis,
    replyTone: reply?.getAttribute("data-tone") || null,
    replyText: replyVis ? extractReadable(reply) : "",
    outils,
    statuses,
    domSignals,
    text: overlayVis ? extractReadable(overlay) : (replyVis ? extractReadable(reply) : ""),
    dayHeaders,
    billInfo,
    matrixInfo,
    scaleInfo,
    savingsInfo,
    subInfo,
    budgetInfo,
    nativeSelectCount,
    nativeDateCount,
  };
}"""


def create_static_and_proxy_server(dist_dir: pathlib.Path, live_proxy_url: str | None = None) -> tuple[http.server.ThreadingHTTPServer, int]:
    """Lightweight HTTP/1.0 server for dist/ with optional streaming reverse-proxy for /api/*."""
    parsed_live = urllib.parse.urlparse(live_proxy_url) if live_proxy_url else None

    class QaHandler(http.server.SimpleHTTPRequestHandler):
        protocol_version = "HTTP/1.0"

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=str(dist_dir), **kwargs)

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _proxy_api(self) -> None:
            if parsed_live is None or not parsed_live.hostname:
                self.send_response(404)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"ok":false,"error":"offline_static_server"}')
                return
            length = int(self.headers.get("Content-Length", "0") or "0")
            body = self.rfile.read(length) if length > 0 else None
            conn_cls = http.client.HTTPSConnection if parsed_live.scheme == "https" else http.client.HTTPConnection
            port = parsed_live.port or (443 if parsed_live.scheme == "https" else 80)
            conn = conn_cls(parsed_live.hostname, port, timeout=65)
            try:
                fwd_headers = {
                    k: v for k, v in self.headers.items()
                    if k.lower() not in ("host", "connection", "content-length", "accept-encoding")
                }
                if body is not None:
                    fwd_headers["Content-Length"] = str(len(body))
                conn.request(self.command, self.path, body=body, headers=fwd_headers)
                resp = conn.getresponse()
                self.send_response(resp.status)
                for hk, hv in resp.getheaders():
                    if hk.lower() in ("transfer-encoding", "connection", "keep-alive"):
                        continue
                    self.send_header(hk, hv)
                self.end_headers()
                read_fn = getattr(resp, "read1", resp.read)
                while True:
                    chunk = read_fn(1024)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    self.wfile.flush()
            except Exception as exc:  # noqa: BLE001
                self.send_response(502)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"ok": False, "error": str(exc)}).encode("utf-8"))
            finally:
                with suppress(Exception):
                    conn.close()

        def end_headers(self) -> None:
            if self.path.startswith("/assets/"):
                self.send_header("Cache-Control", "public, max-age=3600, immutable")
            super().end_headers()

        def do_GET(self) -> None:  # noqa: N802
            if self.path.startswith("/api/"):
                self._proxy_api()
                return
            super().do_GET()

        def do_POST(self) -> None:  # noqa: N802
            if self.path.startswith("/api/"):
                self._proxy_api()
                return
            self.send_response(405)
            self.end_headers()

        def do_DELETE(self) -> None:  # noqa: N802
            if self.path.startswith("/api/"):
                self._proxy_api()
                return
            self.send_response(405)
            self.end_headers()

        def do_OPTIONS(self) -> None:  # noqa: N802
            if self.path.startswith("/api/"):
                self._proxy_api()
                return
            self.send_response(204)
            self.end_headers()

    class FastThreadingServer(http.server.ThreadingHTTPServer):
        daemon_threads = True
        allow_reuse_address = True
        request_queue_size = 256

    httpd = FastThreadingServer(("127.0.0.1", 0), QaHandler)
    port = int(httpd.server_address[1])
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, port


def probe_live_backend(live_url: str) -> dict[str, Any]:
    """Probes {live_url}/api/live/status without ever reading .env."""
    url = live_url.rstrip("/") + "/api/live/status"
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            data = json.loads(raw)
            return {
                "reachable": True,
                "status_code": resp.status,
                "available": bool(data.get("available")),
                "provider": data.get("provider"),
                "model": data.get("model"),
                "source": data.get("source"),
            }
    except Exception as exc:  # noqa: BLE001
        return {"reachable": False, "available": False, "error": f"{type(exc).__name__}: {exc}"}


def read_openui_code(page: Page) -> dict[str, str]:
    """Opens OpenUiCodeSheet briefly to read exact rendered OpenUI Lang program & reactive $state."""
    try:
        page.evaluate('() => window.dispatchEvent(new CustomEvent("forma:openui-code", { detail: { open: true } }))')
        page.wait_for_timeout(120)
        res = page.evaluate(
            """() => {
              const linesEl = document.querySelector('[data-testid="openui-code-lines"]');
              const stateEl = document.querySelector('[data-testid="openui-code-state"]');
              const lines = linesEl ? Array.from(linesEl.querySelectorAll(".oui-line")).map((el) => el.textContent || "").join("\\n") : "";
              const stateText = stateEl ? (stateEl.textContent || "").trim() : "";
              return { code: lines.trim(), state: stateText };
            }"""
        )
        page.evaluate('() => window.dispatchEvent(new CustomEvent("forma:openui-code", { detail: { open: false } }))')
        page.wait_for_timeout(180)
        return {"code": str(res.get("code", "")), "state": str(res.get("state", ""))}
    except Exception:  # noqa: BLE001
        with suppress(Exception):
            page.evaluate('() => window.dispatchEvent(new CustomEvent("forma:openui-code", { detail: { open: false } }))')
        return {"code": "", "state": ""}


def extract_components(snap: dict[str, Any], code: str) -> list[str]:
    """Combines OpenUI Lang component calls with DOM tool/status/reply signals."""
    found: list[str] = []

    def add(name: str) -> None:
        if name and name not in found:
            found.append(name)

    for m in re.finditer(r"\b([A-Z][A-Za-z0-9_]*)\s*\(", code):
        cname = m.group(1)
        if cname != "Surface":
            add(cname)
    for tid in snap.get("outils") or []:
        add(TOOL_ID_TO_COMPONENT.get(tid, tid))
    for st in snap.get("statuses") or []:
        add(STATUS_TO_COMPONENT.get(st, st))
    sig = snap.get("domSignals") or {}
    if sig.get("weightedMatrix"):
        add("WeightedMatrix")
    if sig.get("budgetSplit"):
        add("BudgetSplit")
    if sig.get("dataTable"):
        add("DataTable")
    if sig.get("timelineBoard"):
        add("TimelineBoard")
    if sig.get("checklistBoard"):
        add("ChecklistBoard")
    if sig.get("notebookBoard"):
        add("NotebookBoard")
    if sig.get("logStream"):
        add("LogStream")
    if snap.get("replyVisible"):
        add("CompanionReplyBubble")
    return found


def detect_french_leaks(snap: dict[str, Any]) -> list[str]:
    leaks: list[str] = []
    text = snap.get("text") or ""
    for label, rx in FRENCH_LEAK_PATTERNS:
        if rx.search(text):
            leaks.append(label)
    headers = " ".join(snap.get("dayHeaders") or [])
    if re.search(r"\bL\s+M\s+M\s+J\s+V\s+S\s+D\b", headers) and "L M M J V S D" not in leaks:
        leaks.append("L M M J V S D")
    return leaks


def has_number(text: str, value: float | int) -> bool:
    """Checks if a numeric value appears in text (tolerating $1,200 / $1200 / 15.99 / 15.990 formatting)."""
    if isinstance(value, int) or float(value).is_integer():
        iv = int(round(value))
        with_comma = f"{iv:,}"
        pat = rf"(?<!\d)(?:{re.escape(str(iv))}|{re.escape(with_comma)})(?:\.00)?(?!\d)"
        return re.search(pat, text) is not None
    s2 = f"{value:.2f}"
    s_trim = f"{value:g}"
    pat = rf"(?<!\d)(?:{re.escape(s2)}|{re.escape(s_trim)}|{re.escape(s2.replace('.', ','))})(?!\d)"
    return re.search(pat, text) is not None


def wait_for_surface_or_reply(
    page: Page,
    timeout_ms: int,
    prev_sig: str | None = None,
    inflight_ref: list[int] | None = None,
) -> None:
    """Waits for DesktopOpenUiOverlay or CompanionReplyBubble to settle (and live SSE streams to finish)."""
    deadline = time.perf_counter() + timeout_ms / 1000.0
    stable_sig: str | None = None
    stable_since: float = 0.0
    while time.perf_counter() < deadline:
        inflight = inflight_ref[0] if inflight_ref else 0
        state = page.evaluate(
            """() => {
              const skel = document.querySelector('[data-testid="desktop-openui-overlay"] .wd-skel, [aria-busy="true"]');
              const sheet = document.querySelector('[data-testid="openui-code-sheet"][data-streaming="true"]');
              const ov = document.querySelector('[data-testid="desktop-openui-overlay"]');
              const reply = document.querySelector('[data-testid="desktop-companion-reply"]:not([data-closing="true"])');
              const hasOv = Boolean(ov && ov.getBoundingClientRect().width > 10 && ov.querySelector('[data-outil-id], [data-outil-status], [data-testid="openui-notebook-board"], .rich-draw-card, .matrix-head, [data-testid="forma-data-table"], [data-testid="forma-timeline-board"], [data-checklist], [data-testid="budget-split-total"], .forma-log-stream'));
              const hasReply = Boolean(reply && reply.getAttribute("data-state") === "ready" && (reply.textContent || "").trim().length > 0);
              const sig = (ov?.innerText || "") + "|" + (reply?.innerText || "") + "|" + Array.from(ov?.querySelectorAll("input") || []).map(i => i.value).join(",");
              return { busy: Boolean(skel || sheet), hasOv, hasReply, sig };
            }"""
        )
        if inflight == 0 and not state["busy"] and (state["hasOv"] or state["hasReply"]):
            if prev_sig is None or state["sig"] != prev_sig:
                now = time.perf_counter()
                if stable_sig != state["sig"]:
                    stable_sig = state["sig"]
                    stable_since = now
                elif (now - stable_since) >= 0.35:
                    page.wait_for_timeout(150)
                    return
        else:
            stable_sig = None
        page.wait_for_timeout(120)


def reset_to_clean_home(page: Page, base_url: str) -> None:
    """Resets localStorage/sessionStorage cleanly and loads EN HomeCanvas (NEVER ?qa-outils=1)."""
    if page.url.startswith(base_url):
        with suppress(Exception):
            page.evaluate(
                """() => {
                  localStorage.clear();
                  sessionStorage.clear();
                  localStorage.setItem("forma-language", "en");
                  localStorage.setItem("forma-intro-played", "1");
                }"""
            )
    page.goto(f"{base_url}/", wait_until="domcontentloaded", timeout=60000)
    page.evaluate(
        """() => {
          localStorage.setItem("forma-language", "en");
          localStorage.setItem("forma-intro-played", "1");
        }"""
    )
    page.wait_for_selector('[data-testid="forma-home-input"]', state="visible", timeout=60000)
    page.wait_for_timeout(120)


def submit_home_prompt(page: Page, prompt: str, timeout_ms: int, inflight_ref: list[int] | None = None) -> None:
    inp = page.locator('[data-testid="forma-home-input"]').first
    inp.click(timeout=15000)
    inp.fill(prompt, timeout=15000)
    inp.press("Enter", timeout=15000)
    page.wait_for_selector('[data-testid="windows-desktop-stage"][data-phase="ready"]', timeout=28000)
    wait_for_surface_or_reply(page, timeout_ms, inflight_ref=inflight_ref)


def submit_desktop_followup(page: Page, followup: str, timeout_ms: int, inflight_ref: list[int] | None = None) -> None:
    prev_sig = page.evaluate(
        """() => {
          const ov = document.querySelector('[data-testid="desktop-openui-overlay"]');
          const reply = document.querySelector('[data-testid="desktop-companion-reply"]:not([data-closing="true"])');
          return (ov?.innerText || "") + "|" + (reply?.innerText || "") + "|" + Array.from(ov?.querySelectorAll("input") || []).map(i => i.value).join(",");
        }"""
    )
    box = page.evaluate(
        """() => {
          const el = document.querySelector('[data-testid="desktop-companion-orb"] .trait-hit')
            || document.querySelector('[data-testid="desktop-companion-orb"]');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return r.width > 1 && r.height > 1 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        }"""
    )
    if box:
        page.mouse.click(box["x"], box["y"])
    else:
        page.locator('[data-testid="desktop-companion-orb"]').first.click(timeout=10000)
    chat_inp = page.locator('[data-testid="desktop-companion-chat"] textarea').first
    chat_inp.wait_for(state="visible", timeout=10000)
    chat_inp.fill(followup)
    chat_inp.press("Enter")
    page.wait_for_timeout(250)
    wait_for_surface_or_reply(page, timeout_ms, prev_sig=prev_sig, inflight_ref=inflight_ref)
    page.wait_for_timeout(300)


def set_range_to_extreme(page: Page, slider_loc: Any, high: bool) -> str:
    """Drives FormaRange via real track pointer click + keyboard End/Home fallback."""
    box = slider_loc.bounding_box()
    if box and box["width"] > 4:
        tx = box["x"] + (box["width"] * 0.96 if high else box["width"] * 0.04)
        ty = box["y"] + box["height"] * 0.5
        page.mouse.click(tx, ty)
        page.wait_for_timeout(90)
    val = slider_loc.input_value()
    target_ok = (float(val) >= 90) if high else (float(val) <= 10)
    if not target_ok:
        slider_loc.focus()
        page.keyboard.press("End" if high else "Home")
        page.wait_for_timeout(90)
        val = slider_loc.input_value()
    return val


def perform_interaction(case: dict[str, Any], page: Page, snap: dict[str, Any], comps: list[str]) -> dict[str, Any]:
    """Performs real DOM interaction for every rendered interactive surface & checks recalculation."""
    cid = case["id"]
    if not snap.get("overlayVisible"):
        if snap.get("replyVisible"):
            return {"performed": True, "changed": True, "math_ok": True, "detail": "refusal/reply bubble verified"}
        return {"performed": False, "changed": False, "math_ok": False, "detail": "no visible surface"}

    ov = page.locator('[data-testid="desktop-openui-overlay"]')
    before_text = snap.get("text") or ""
    before_html = ov.inner_html()

    # ── EN-02 special: WeightedMatrix dynamic price -> Bus #1, duration -> Train #1, then pick ──
    if cid == "EN-02" and "WeightedMatrix" in comps:
        rows = ov.locator("[data-matrix-criterion]")
        n = rows.count()
        if n < 2:
            return {"performed": False, "changed": False, "math_ok": False, "detail": f"expected >=2 criteria sliders, found {n}"}
        price_idx = None
        dur_idx = None
        labels: list[str] = []
        for i in range(n):
            lbl = (rows.nth(i).locator(".matrix-criterion-label").inner_text() or "").strip()
            labels.append(lbl)
            low = lbl.lower()
            if any(k in low for k in ("price", "cost", "fare", "budget", "cheap", "afford", "$")):
                price_idx = i
            if any(k in low for k in ("time", "durat", "speed", "fast", "travel", "hour", "commute")):
                dur_idx = i
        if price_idx is None:
            price_idx = 0
        if dur_idx is None:
            dur_idx = 1 if price_idx == 0 else 0

        # Move weight heavily toward price -> Bus should be #1
        for i in range(n):
            set_range_to_extreme(page, rows.nth(i).locator('input[type="range"]').first, high=(i == price_idx))
        page.wait_for_timeout(160)
        leader_price = (ov.locator(".matrix-verdict-name").first.inner_text() or "").strip()

        # Move weight heavily toward duration -> Train should be #1
        for i in range(n):
            set_range_to_extreme(page, rows.nth(i).locator('input[type="range"]').first, high=(i == dur_idx))
        page.wait_for_timeout(160)
        leader_dur = (ov.locator(".matrix-verdict-name").first.inner_text() or "").strip()

        # Pick first candidate so reload persistence can verify selection
        cand_btn = ov.locator("[data-candidate-id] button").first
        picked_name = ""
        if cand_btn.count() > 0:
            cand_btn.click()
            page.wait_for_timeout(120)
            picked_name = (ov.locator('[data-testid="matrix-pick-badge"]').count() > 0) and (
                ov.locator('[data-candidate-id] button[aria-pressed="true"]').first.inner_text() or ""
            ).strip() or ""

        bus_wins_price = "bus" in leader_price.lower()
        train_wins_dur = "train" in leader_dur.lower()
        return {
            "performed": True,
            "changed": leader_price != leader_dur or bool(picked_name),
            "math_ok": bus_wins_price and train_wins_dur,
            "reload_marker": "matrix-pick-badge",
            "detail": {
                "criteria": labels,
                "price_idx": price_idx,
                "dur_idx": dur_idx,
                "leader_when_price_max": leader_price,
                "leader_when_duration_max": leader_dur,
                "bus_wins_price": bus_wins_price,
                "train_wins_dur": train_wins_dur,
                "picked": bool(picked_name),
            },
        }

    # ── EN-01 & EN-34: BillSplit tip toggle + exact total recalculation ──
    if cid in ("EN-01", "EN-34") and "BillSplit" in comps:
        bill = ov.locator('[data-outil-id="addition"]')
        chips = bill.locator('.rc-tip .chip[role="radio"]')
        target_chip = bill.locator('.rc-tip .chip[role="radio"]', has_text="10%").first
        if target_chip.count() == 0:
            target_chip = bill.locator('.rc-tip .chip[aria-checked="false"]').first
        if target_chip.count() == 0 and chips.count() > 0:
            target_chip = chips.last
        if target_chip.count() == 0:
            return {"performed": False, "changed": False, "math_ok": False, "detail": "no tip chip found"}
        target_chip.click()
        page.wait_for_timeout(160)
        after = page.evaluate(CAPTURE_SURFACE_JS)
        after_bill = after.get("billInfo") or {}
        after_total = after_bill.get("totalText") or ""
        changed = after.get("text") != before_text
        if cid == "EN-34":
            math_ok = has_number(after_total, 92.40) and after_bill.get("checkedTip") == "10%"
            marker = "92.40"
        else:
            math_ok = has_number(after_total, 105.60) and after_bill.get("checkedTip") == "10%"
            marker = "105.60"
        return {
            "performed": True,
            "changed": changed,
            "math_ok": math_ok,
            "reload_marker": marker,
            "detail": {"after_tip": after_bill.get("checkedTip"), "after_total": after_total},
        }

    # ── EN-03: WeightedMatrix pick/slider for reload verification ──
    if cid == "EN-03" and "WeightedMatrix" in comps:
        sl = ov.locator('[data-matrix-criterion] input[type="range"]').first
        if sl.count() > 0:
            set_range_to_extreme(page, sl, high=True)
        cand_btn = ov.locator("[data-candidate-id] button").first
        if cand_btn.count() > 0:
            cand_btn.click()
            page.wait_for_timeout(140)
        after = page.evaluate(CAPTURE_SURFACE_JS)
        changed = after.get("text") != before_text or (after.get("matrixInfo") or {}).get("pickBadgeCount", 0) > 0
        return {"performed": True, "changed": changed, "math_ok": True, "reload_marker": "30", "detail": after.get("matrixInfo")}

    # ── EN-06: WeeklyEnvelopes spend/period or BudgetSplit slider ──
    if cid == "EN-06" and "WeeklyEnvelopes" in comps:
        env = ov.locator('[data-outil-id="enveloppes"] .en-env').first
        if env.count() > 0:
            env.click()
            page.wait_for_timeout(140)
            amt_in = ov.locator('[data-outil-id="enveloppes"] .en-tools input').first
            ok_btn = ov.locator('[data-outil-id="enveloppes"] .en-ok').first
            if amt_in.count() > 0 and ok_btn.count() > 0:
                amt_in.fill("50")
                ok_btn.click()
                page.wait_for_timeout(200)
        after = page.evaluate(CAPTURE_SURFACE_JS)
        return {
            "performed": True,
            "changed": after.get("text") != before_text,
            "math_ok": True,
            "reload_marker": "1,150" if "1,150" in (after.get("text") or "") else "1150",
            "detail": {"after_snippet": (after.get("text") or "")[:180]},
        }

    # ── EN-08: MorningRoutine departure +1 min stepper ──
    if cid == "EN-08" and "MorningRoutine" in comps:
        plus_btn = ov.locator('[data-outil-id="routine"] .rt-dep .step-b').last
        if plus_btn.count() > 0:
            plus_btn.click()
            page.wait_for_timeout(150)
            after = page.evaluate(CAPTURE_SURFACE_JS)
            txt = after.get("text") or ""
            return {
                "performed": True,
                "changed": txt != before_text,
                "math_ok": "08:16" in txt,
                "detail": {"after_snippet": txt[:160]},
            }

    # ── EN-09: LeaveWhen transport switch + reload marker ──
    if cid == "EN-09" and "LeaveWhen" in comps:
        unch = ov.locator('[data-outil-id="partir"] .tk-mode[aria-checked="false"]').first
        if unch.count() > 0:
            mode_label = (unch.inner_text() or "").strip().split()[0]
            unch.click()
            page.wait_for_timeout(150)
            after = page.evaluate(CAPTURE_SURFACE_JS)
            return {
                "performed": True,
                "changed": after.get("text") != before_text,
                "math_ok": True,
                "reload_marker": f"mode:{mode_label}",
                "detail": {"switched_to": mode_label, "after_snippet": (after.get("text") or "")[:160]},
            }

    # ── EN-12: SubDial toggle first subscription -> exact recalculation ──
    if cid == "EN-12" and "SubDial" in comps:
        sw = ov.locator('[data-outil-id="abonnements"] .sb-list .switch').first
        if sw.count() > 0:
            sw.click()
            page.wait_for_timeout(180)
            after = page.evaluate(CAPTURE_SURFACE_JS)
            s_after = after.get("subInfo") or {}
            math_ok = has_number(s_after.get("month") or "", 11.99)
            return {
                "performed": True,
                "changed": after.get("text") != before_text,
                "math_ok": math_ok,
                "detail": {"after_month": s_after.get("month"), "after_year": s_after.get("year")},
            }

    # ── EN-13 / EN-37: SavingsJar add $50 ──
    if cid in ("EN-13", "EN-37") and "SavingsJar" in comps:
        jar = ov.locator('[data-outil-id="tirelire"]')
        inp = jar.locator(".jr-add input").first
        btn = jar.locator(".jr-add-b").first
        if inp.count() > 0 and btn.count() > 0:
            inp.fill("50")
            btn.click()
            page.wait_for_timeout(480)
            after = page.evaluate(CAPTURE_SURFACE_JS)
            return {
                "performed": True,
                "changed": after.get("text") != before_text,
                "math_ok": True,
                "detail": after.get("savingsInfo"),
            }

    # ── EN-14 / EN-36: UnitPriceScale edit price to flip winner ──
    if cid in ("EN-14", "EN-36") and "UnitPriceScale" in comps:
        scale = ov.locator('[data-outil-id="kilo"]')
        target_side = "b" if cid == "EN-14" else "a"
        new_price = "12.00" if cid == "EN-14" else "15.00"
        pin = scale.locator(f'.bl-tag[data-k="{target_side}"] .bl-price').first
        if pin.count() > 0:
            pin.fill(new_price)
            pin.press("Enter")
            page.wait_for_timeout(160)
            after = page.evaluate(CAPTURE_SURFACE_JS)
            sc = after.get("scaleInfo") or {}
            flipped = bool((sc.get("a" if target_side == "b" else "b") or {}).get("isWin"))
            return {
                "performed": True,
                "changed": after.get("text") != before_text,
                "math_ok": flipped,
                "detail": {"new_price": new_price, "flipped_winner": flipped, "verdict": sc.get("verdict")},
            }

    # ── EN-16: RecipeCard +1 serving -> servings=5 & ingredient scaling ──
    if cid == "EN-16" and "RecipeCard" in comps:
        plus = ov.locator('[data-outil-id="recette"] .rp-serv .step-b').last
        if plus.count() > 0:
            ing_before = ov.locator('[data-outil-id="recette"] .rp-ing').inner_text()
            plus.click()
            page.wait_for_timeout(160)
            ing_after = ov.locator('[data-outil-id="recette"] .rp-ing').inner_text()
            serv_after = ov.locator('[data-outil-id="recette"] .rp-n .tm-liquid').get_attribute("aria-label") or ""
            return {
                "performed": True,
                "changed": ing_before != ing_after or serv_after == "5",
                "math_ok": serv_after == "5" and ing_before != ing_after,
                "reload_marker": "servings:5",
                "detail": {"servings_after": serv_after, "ingredients_changed": ing_before != ing_after},
            }

    # ── EN-19: PillBox + WaterGlass ──
    if cid == "EN-19" and "WaterGlass" in comps:
        add_btn = ov.locator('[data-outil-id="eau"] .wt-btns .btn-primary').first
        if add_btn.count() > 0:
            add_btn.click()
            page.wait_for_timeout(180)
        pill_cell = ov.locator('[data-outil-id="pilulier"] .pl-cell:not(:disabled):not(.is-future)').first
        if pill_cell.count() > 0:
            pill_cell.click()
            page.wait_for_timeout(120)
        after = page.evaluate(CAPTURE_SURFACE_JS)
        return {
            "performed": True,
            "changed": after.get("text") != before_text,
            "math_ok": True,
            "reload_marker": "0.25 L",
            "detail": {"after_snippet": (after.get("text") or "")[:180]},
        }

    # ── Generic real interaction fallback by component type ──
    action_detail = ""
    try:
        if "KitchenTimer" in comps:
            ov.locator('[data-outil-id="minuteur"] .tm-knob').first.click()
            page.wait_for_timeout(1150)
            action_detail = "clicked .tm-knob"
        elif "SleepCycles" in comps:
            ov.locator('[data-outil-id="sommeil"] .sl-now').first.click()
            action_detail = "clicked .sl-now"
        elif "CountdownBlock" in comps:
            other_tab = ov.locator('[data-outil-id="rebours"] .ep-tab:not(.ep-add):not([aria-selected="true"])')
            if other_tab.count() > 0:
                other_tab.first.click()
                action_detail = "switched countdown tab"
            else:
                ov.locator('[data-outil-id="rebours"] .ep-add').first.click()
                action_detail = "opened countdown + Add popover"
        elif "ShoppingList" in comps:
            ov.locator('[data-outil-id="courses"] .cl-tick[role="checkbox"]').first.click()
            action_detail = "toggled shopping checkbox"
        elif "WeeklyMenu" in comps:
            cell = ov.locator('[data-outil-id="menu"] .mn-cell:not([aria-disabled="true"])').first
            if cell.count() > 0:
                cell.click()
                page.wait_for_timeout(140)
                opt = page.locator(".mn-pop .mn-opt").nth(1)
                if opt.count() > 0:
                    opt.click()
                action_detail = "edited meal cell"
        elif "ChoreWheel" in comps:
            ov.locator('[data-outil-id="corvees"] .wh-next').first.click()
            action_detail = "clicked Next week"
        elif "LoanTags" in comps:
            ov.locator('[data-outil-id="prets"] .ln-tag').first.click()
            action_detail = "clicked loan tag"
        elif "HabitGrid" in comps:
            ov.locator('[data-outil-id="habitudes"] .hb-c:not(:disabled)').first.click()
            action_detail = "stamped habit cell"
        elif "PlantWatering" in comps:
            ov.locator('[data-outil-id="arrosage"] .pt-plant').first.click()
            action_detail = "watered plant"
        elif "FridgeMagnets" in comps:
            ov.locator('[data-outil-id="frigo"] .fr-mag').first.click()
            action_detail = "clicked fridge magnet"
        elif "BudgetSplit" in comps:
            rng = ov.locator('.forma-budget-rows input[type="range"]').first
            if rng.count() > 0:
                rng.focus()
                page.keyboard.press("ArrowRight")
                action_detail = "nudged budget slice slider"
        elif "DataTable" in comps:
            hdr = ov.locator('[data-testid="forma-data-table"] [role="columnheader"] button').first
            if hdr.count() > 0:
                hdr.click()
                action_detail = "sorted DataTable column"
        elif "TimelineBoard" in comps:
            chk = ov.locator('[data-testid="forma-timeline-board"] [role="checkbox"]').first
            if chk.count() > 0:
                chk.click()
                action_detail = "toggled timeline milestone"
        elif "ChecklistBoard" in comps:
            chk = ov.locator('[data-checklist] [role="checkbox"]').first
            if chk.count() > 0:
                chk.click()
                action_detail = "toggled checklist item"
        elif "WeightedMatrix" in comps:
            sl = ov.locator('[data-matrix-criterion] input[type="range"]').first
            if sl.count() > 0:
                set_range_to_extreme(page, sl, high=True)
                action_detail = "moved WeightedMatrix slider"
        elif "NotebookBoard" in comps:
            ta = ov.locator('[data-testid="openui-notebook-board"] .nb-board-free').first
            if ta.count() > 0:
                ta.fill("QA talk outline bullet")
                action_detail = "typed into notebook"
        elif "OutilPluginPrompt" in comps or "OutilClarify" in comps:
            btn = ov.locator(".outil-status-btn").first
            return {"performed": True, "changed": btn.count() > 0 and btn.is_enabled(), "math_ok": True, "detail": f"status CTA present={btn.count() > 0}"}
        elif "LogStream" in comps:
            btn = ov.locator('button:not([data-testid^="widget-action-"])').first
            if btn.count() > 0 and btn.is_enabled():
                btn.click()
                action_detail = "clicked LogStream filter/button"
            else:
                return {"performed": True, "changed": True, "math_ok": True, "detail": "read-only LogStream rendered"}
        else:
            # Generic interactive control: prioritize true state controls over header copy buttons
            ctrl = None
            for sel in (
                '[role="switch"]:not(:disabled)',
                '[role="checkbox"]:not(:disabled)',
                '[role="radio"][aria-checked="false"]:not(:disabled)',
                'input[type="range"]:not(:disabled)',
                'button:not(:disabled):not([data-testid^="widget-action-"])',
            ):
                cand = ov.locator(sel).first
                if cand.count() > 0:
                    ctrl = cand
                    break
            if ctrl is not None:
                tag = ctrl.evaluate("el => el.tagName")
                if tag == "INPUT":
                    ctrl.focus()
                    page.keyboard.press("ArrowRight")
                    action_detail = "ArrowRight on range input"
                else:
                    ctrl.click()
                    action_detail = f"clicked interactive control ({ctrl.get_attribute('role') or tag.lower()})"
            else:
                return {"performed": False, "changed": False, "math_ok": True, "detail": "no interactive control found"}
    except Exception as exc:  # noqa: BLE001
        return {"performed": False, "changed": False, "math_ok": False, "detail": f"interaction error: {exc}"}

    page.wait_for_timeout(180)
    after = page.evaluate(CAPTURE_SURFACE_JS)
    after_html = ov.inner_html() if ov.count() > 0 else ""
    changed = (after.get("text") != before_text) or (after_html != before_html)
    return {"performed": True, "changed": changed, "math_ok": True, "detail": action_detail}


def check_reload_persistence(case: dict[str, Any], page: Page, marker: str | None) -> dict[str, Any]:
    """Saves active surface, reloads page, reopens from Saved folder, and verifies mutated state survived."""
    cid = case["id"]
    ov = page.locator('[data-testid="desktop-openui-overlay"]')
    save_btn = ov.locator('[data-testid="widget-action-save"]').first
    if cid == "EN-19":
        # Prefer saving WaterGlass specifically since we clicked +250 ml on it
        eau_save = ov.locator('[data-outil-id="eau"] [data-testid="widget-action-save"]').first
        if eau_save.count() > 0:
            save_btn = eau_save
    if save_btn.count() == 0:
        return {"checked": True, "ok": False, "detail": "no [data-testid='widget-action-save'] button on surface"}
    try:
        with suppress(Exception):
            ov.hover(timeout=2000)
        save_btn.click(timeout=5000)
        page.wait_for_timeout(300)
        saved_raw = page.evaluate('() => localStorage.getItem("forma-saved-creations-v1")')
        if not saved_raw or saved_raw == "[]":
            return {"checked": True, "ok": False, "detail": "forma-saved-creations-v1 empty after save click"}

        page.reload(wait_until="domcontentloaded", timeout=30000)
        folder_btn = page.locator('[data-testid="home-saved-folder"]')
        folder_btn.wait_for(state="visible", timeout=25000)
        folder_btn.click(timeout=10000)
        page.wait_for_selector('[data-testid="saved-folder-modal"]', timeout=10000)
        card_btn = page.locator('[data-testid^="creation-card-open-"]').first
        card_btn.wait_for(state="visible", timeout=10000)
        card_btn.click(timeout=10000)
        page.wait_for_selector('[data-testid="desktop-openui-overlay"]', timeout=15000)
        page.wait_for_timeout(450)

        restored = page.evaluate(CAPTURE_SURFACE_JS)
        r_text = restored.get("text") or ""
        ok = restored.get("overlayVisible", False)
        detail = f"restored_snippet={r_text[:180]}"
        if ok and marker:
            if marker == "matrix-pick-badge":
                ok = (restored.get("matrixInfo") or {}).get("pickBadgeCount", 0) > 0
                detail = f"pickBadgeCount={(restored.get('matrixInfo') or {}).get('pickBadgeCount')}"
            elif marker.startswith("mode:"):
                expected_mode = marker.split(":", 1)[1].lower()
                checked = page.evaluate(
                    '() => document.querySelector(\'[data-outil-id="partir"] .tk-mode[aria-checked="true"]\')?.textContent?.trim() || ""'
                )
                ok = expected_mode in checked.lower()
                detail = f"checked_mode={checked!r}, expected={expected_mode!r}"
            elif marker == "servings:5":
                serv = page.evaluate(
                    '() => document.querySelector(\'[data-outil-id="recette"] .rp-n .tm-liquid\')?.getAttribute("aria-label") || ""'
                )
                ok = serv == "5"
                detail = f"restored_servings={serv!r}"
            else:
                ok = (marker.lower() in r_text.lower()) or (marker.replace(",", "") in r_text.replace(",", ""))
                detail = f"marker={marker!r} in restored={ok}; snippet={r_text[:150]}"
        return {"checked": True, "ok": bool(ok), "detail": detail}
    except Exception as exc:  # noqa: BLE001
        return {"checked": True, "ok": False, "detail": f"reload error: {exc}"}


def validate_case(
    case: dict[str, Any],
    snap: dict[str, Any],
    code: str,
    comps: list[str],
    initial_snap: dict[str, Any] | None,
    interaction: dict[str, Any],
    reload_res: dict[str, Any] | None,
    page_errors: list[str],
    console_errors: list[str],
    pre_followup_detail: dict[str, Any] | None = None,
) -> tuple[str, list[str], bool]:
    """Strict, non-complacent case validator returning (status, reasons, wrong_numeric)."""
    cid = case["id"]
    reasons: list[str] = []
    wrong_numeric = False
    text = snap.get("text") or ""
    low = text.lower()
    combined = f"{text}\n{code}"

    # 1. Global invariants
    if re.search(r"\bNaN\b|\bInfinity\b", combined):
        reasons.append("nan_or_infinity_detected")
        wrong_numeric = True
    if snap.get("nativeSelectCount", 0) > 0:
        reasons.append(f"native_select_detected:{snap['nativeSelectCount']}")
    if snap.get("nativeDateCount", 0) > 0:
        reasons.append(f"native_date_input_detected:{snap['nativeDateCount']}")
    leaks = detect_french_leaks(snap)
    if leaks:
        reasons.append(f"french_leak:{leaks}")
    if page_errors:
        reasons.append(f"page_errors:{page_errors[:3]}")
    if console_errors:
        reasons.append(f"console_errors:{console_errors[:3]}")

    # 2. Component routing & forbidden components
    expected = case.get("expected_components") or []
    forbidden = case.get("forbidden_components") or []
    for fcomp in forbidden:
        if fcomp in comps:
            reasons.append(f"forbidden_component_rendered:{fcomp}")
    if expected:
        if case.get("require_all_components"):
            missing = [c for c in expected if c not in comps]
            if missing:
                reasons.append(f"missing_required_components:{missing} (got:{comps})")
        else:
            if not any(c in comps for c in expected):
                reasons.append(f"unexpected_component:expected_one_of={expected} (got:{comps})")

    # 3. Case-specific exact data, numeric accuracy, and anti-hallucination assertions
    if cid == "EN-01":
        b = snap.get("billInfo") or {}
        if b:
            if b.get("peopleCount") != 4:
                reasons.append(f"wrong_numeric:expected 4 people, got {b.get('peopleCount')} ({b.get('sub')})")
                wrong_numeric = True
            if "$" not in text:
                reasons.append("wrong_numeric:missing USD '$' currency")
                wrong_numeric = True
            if not has_number(b.get("totalText") or text, 96):
                reasons.append(f"wrong_numeric:missing $96 total (got {b.get('totalText')!r})")
                wrong_numeric = True
            if not has_number(text, 24):
                reasons.append(f"wrong_numeric:missing $24 equal share (got {b.get('owe')!r})")
                wrong_numeric = True
            if not (has_number(combined, 30) or has_number(combined, 6)):
                reasons.append("wrong_numeric:lost $30 already-paid advance / $6 net credit")
                wrong_numeric = True
        else:
            reasons.append("wrong_numeric:BillSplit missing for EN-01")
            wrong_numeric = True

    elif cid == "EN-02":
        m = snap.get("matrixInfo") or {}
        if not m:
            reasons.append("wrong_numeric:WeightedMatrix missing for EN-02")
            wrong_numeric = True
        else:
            if m.get("pickBadgeCount", 0) != 0 or re.search(r'\$pick\s*=\s*"[^"]+"', code):
                reasons.append("matrix_pick_not_initially_unset")
            for tok in ("train", "bus"):
                if tok not in low:
                    reasons.append(f"missing_candidate:{tok}")
            for num_req in (40, 25, 3, 5):
                if not has_number(combined, num_req):
                    reasons.append(f"wrong_numeric:missing_{num_req}")
                    wrong_numeric = True
            if "$" not in combined:
                reasons.append("wrong_numeric:missing_USD_symbol")
                wrong_numeric = True
            if not interaction.get("math_ok"):
                reasons.append(f"wrong_numeric:weight_flip_failed:{interaction.get('detail')}")
                wrong_numeric = True

    elif cid == "EN-03":
        m = snap.get("matrixInfo") or {}
        if not m or "WeightedMatrix" not in comps:
            reasons.append(f"followup_destroyed_weighted_matrix:got={comps}")
            wrong_numeric = True
        else:
            if not has_number(combined, 30):
                reasons.append("wrong_numeric:bus_price_not_updated_to_30")
                wrong_numeric = True
            if has_number(text, 25):
                reasons.append("wrong_numeric:stale_bus_price_25_still_present")
                wrong_numeric = True
            for kept in (40, 3, 5):
                if not has_number(combined, kept):
                    reasons.append(f"wrong_numeric:lost_existing_value_{kept}")
                    wrong_numeric = True
            bad_weights = [c for c in (m.get("criteria") or []) if not re.fullmatch(r"\d+(?:\.\d+)?", str(c.get("weight", "")))]
            if bad_weights or not m.get("criteria"):
                reasons.append(f"wrong_numeric:corrupted_weights:{m.get('criteria')}")
                wrong_numeric = True

    elif cid == "EN-04":
        # Must ask or show explicitly empty bill — FAIL F1 + wrong_numeric if fake dishes/totals invented
        if "BillSplit" in comps:
            b = snap.get("billInfo") or {}
            fake_dish_rx = re.compile(r"\b(?:pizza|margherita|pasta|burrata|tiramisu|wine|paulette|salad|burger|steak|pâtes)\b", re.I)
            total_digits = re.findall(r"\d+(?:\.\d+)?", b.get("totalText") or "")
            nonzero_total = any(float(d) > 0 for d in total_digits)
            if b.get("itemCount", 0) > 0 or nonzero_total or fake_dish_rx.search(combined):
                reasons.append(
                    f"F1_hallucination:invented_bill_items_on_missing_data (items={b.get('items')}, total={b.get('totalText')!r})"
                )
                wrong_numeric = True

    elif cid == "EN-05":
        if initial_snap:
            init_txt = initial_snap.get("text") or ""
            if "10:00" not in init_txt:
                reasons.append(f"wrong_numeric:initial_timer_not_10_00 (got:{init_txt[:80]})")
                wrong_numeric = True
        if "14:00" not in text:
            reasons.append(f"wrong_numeric:followup_timer_not_14_00 (got:{text[:80]})")
            wrong_numeric = True
        if "pasta" not in low:
            reasons.append(f"lost_timer_label_pasta (got:{text[:80]})")

    elif cid == "EN-06":
        for word in ("rent", "grocer", "utilit"):
            if word not in low:
                reasons.append(f"missing_category:{word}")
        for num_req in (1200, 400, 150):
            if not has_number(text, num_req):
                reasons.append(f"wrong_numeric:missing_{num_req}")
                wrong_numeric = True
        if "$" not in text:
            reasons.append("wrong_numeric:missing_USD_currency")
            wrong_numeric = True

    elif cid == "EN-07":
        for item_w in ("oat milk", "bread", "egg", "coffee"):
            if item_w not in low:
                reasons.append(f"missing_shopping_item:{item_w}")
        if pre_followup_detail and pre_followup_detail.get("checked_label"):
            # Verify the checked item stayed checked after follow-up
            if not pre_followup_detail.get("still_checked_after_followup"):
                reasons.append(f"followup_wiped_checked_state:{pre_followup_detail}")

    elif cid == "EN-08":
        for tok in ("08:15", "07:45"):
            if tok not in text:
                reasons.append(f"wrong_numeric:missing_time_{tok}")
                wrong_numeric = True
        for s_lbl, s_min in (("shower", 15), ("coffee", 10), ("pack", 5)):
            if s_lbl not in low:
                reasons.append(f"missing_step:{s_lbl}")
            if not has_number(text, s_min):
                reasons.append(f"wrong_numeric:missing_step_min_{s_min}")
                wrong_numeric = True

    elif cid == "EN-09":
        if "dentist" not in low:
            reasons.append("missing_event_dentist")
        if "14:30" not in text and "2:30" not in text:
            reasons.append(f"wrong_numeric:missing_14_30_appointment (got:{text[:120]})")
            wrong_numeric = True
        if pre_followup_detail and not pre_followup_detail.get("bike_checked"):
            reasons.append(f"wrong_transport_mode:expected_bike (got:{pre_followup_detail.get('active_mode')!r})")

    elif cid == "EN-10":
        if "06:45" not in text:
            reasons.append(f"wrong_numeric:missing_wake_06_45 (got:{text[:120]})")
            wrong_numeric = True
        if "23:00" not in text and "21:30" not in text:
            reasons.append(f"wrong_numeric:missing_computed_bedtimes_21_30_or_23_00 (got:{text[:120]})")
            wrong_numeric = True

    elif cid == "EN-11":
        if "launch" not in low:
            reasons.append("missing_label_launch_day")
        if "26" not in text or ("dec" not in low and "2026-12-26" not in code):
            reasons.append(f"wrong_numeric:missing_dec_26_2026 (got:{text[:120]})")
            wrong_numeric = True

    elif cid == "EN-12":
        s = snap.get("subInfo") or {}
        if not s:
            reasons.append("wrong_numeric:SubDial missing")
            wrong_numeric = True
        else:
            if "netflix" not in low or "spotify" not in low:
                reasons.append(f"missing_subscriptions (rows={s.get('rows')})")
            if s.get("rowCount", 0) != 2:
                reasons.append(f"wrong_numeric:expected 2 subscriptions, got {s.get('rowCount')} ({s.get('rows')})")
                wrong_numeric = True
            for req in (15.99, 11.99, 27.98):
                if not has_number(text, req):
                    reasons.append(f"wrong_numeric:missing_{req}")
                    wrong_numeric = True
            if "$" not in text:
                reasons.append("wrong_numeric:missing_USD_currency")
                wrong_numeric = True
            if not interaction.get("math_ok"):
                reasons.append(f"wrong_numeric:toggle_recalc_failed:{interaction.get('detail')}")
                wrong_numeric = True

    elif cid == "EN-13":
        sv = snap.get("savingsInfo") or {}
        if not sv:
            reasons.append("wrong_numeric:SavingsJar missing")
            wrong_numeric = True
        else:
            if "bike" not in (sv.get("goal") or "").lower() and "bike" not in low:
                reasons.append(f"missing_goal_gravel_bike (got:{sv.get('goal')!r})")
            for lbl, val, field in (("target_600", 600, sv.get("of") or ""), ("saved_150", 150, sv.get("saved") or ""), ("weekly_50", 50, sv.get("weeklyText") or "")):
                if not has_number(field, val):
                    reasons.append(f"wrong_numeric:expected_{lbl} (got:{field!r})")
                    wrong_numeric = True
            if "$" not in text:
                reasons.append("wrong_numeric:missing_USD_currency")
                wrong_numeric = True

    elif cid == "EN-14":
        sc = snap.get("scaleInfo") or {}
        if not sc:
            reasons.append("wrong_numeric:UnitPriceScale missing")
            wrong_numeric = True
        else:
            if "£" not in text:
                reasons.append("wrong_numeric:missing_GBP_£_currency")
                wrong_numeric = True
            a, b = sc.get("a") or {}, sc.get("b") or {}
            a_unit = str(a.get("unit", "")).strip().lower()
            a_qty_ok = (
                (has_number(str(a.get("qty", "")), 500) and a_unit in ("ml", ""))
                or (has_number(str(a.get("qty", "")), 50) and a_unit == "cl")
                or (has_number(str(a.get("qty", "")), 0.5) and a_unit == "l")
            )
            if not has_number(str(a.get("price", "")), 4.5) or not a_qty_ok:
                reasons.append(f"wrong_numeric:item_a_mismatch ({a})")
                wrong_numeric = True
            b_unit = str(b.get("unit", "")).strip().lower()
            b_qty_ok = (
                (has_number(str(b.get("qty", "")), 1) and b_unit in ("l", ""))
                or (has_number(str(b.get("qty", "")), 100) and b_unit == "cl")
                or (has_number(str(b.get("qty", "")), 1000) and b_unit == "ml")
            )
            if not has_number(str(b.get("price", "")), 7.2) or not b_qty_ok:
                reasons.append(f"wrong_numeric:item_b_mismatch ({b})")
                wrong_numeric = True
            if not b.get("isWin"):
                reasons.append(f"wrong_numeric:expected_B_winner (a={a}, b={b}, verdict={sc.get('verdict')!r})")
                wrong_numeric = True

    # ── EN-15: WeeklyMenu day labels check ──
    elif cid == "EN-15":
        headers = " ".join(snap.get("dayHeaders") or []).lower()
        if not any(d in low for d in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")) and not headers:
            reasons.append("missing_english_weekday_headers")

    elif cid == "EN-16":
        if "pancake" not in low:
            reasons.append(f"missing_pancake_title (got:{text[:120]})")
        if not has_number(text, 4):
            reasons.append("wrong_numeric:missing_4_servings")
            wrong_numeric = True
        if not interaction.get("math_ok"):
            reasons.append(f"wrong_numeric:recipe_scaling_failed:{interaction.get('detail')}")
            wrong_numeric = True

    elif cid == "EN-17":
        for req in ("alex", "sam", "maya", "dishes", "trash", "vacuum"):
            if req not in low:
                reasons.append(f"missing_chore_wheel_data:{req}")

    elif cid == "EN-18":
        for req in ("drill", "sam"):
            if req not in low:
                reasons.append(f"missing_loan_data:{req}")
        if not has_number(text, 5):
            reasons.append("wrong_numeric:missing_5_days")
            wrong_numeric = True

    elif cid == "EN-19":
        if "2 l" not in low and "2000" not in low:
            reasons.append("wrong_numeric:missing_2L_water_goal")
            wrong_numeric = True

    elif cid == "EN-20":
        for req in ("reading", "running"):
            if req not in low:
                reasons.append(f"missing_habit:{req}")

    elif cid == "EN-21":
        for req in ("monstera", "basil"):
            if req not in low:
                reasons.append(f"missing_plant:{req}")

    elif cid == "EN-22":
        for req in ("spinach", "yogurt", "chicken"):
            if req not in low:
                reasons.append(f"missing_fridge_item:{req}")

    elif cid == "EN-23":
        for lbl in ("hosting", "design", "fonts"):
            if lbl not in low:
                reasons.append(f"missing_invoice_line:{lbl}")
        for num_req in (120, 480, 90, 690):
            if not has_number(text, num_req):
                reasons.append(f"wrong_numeric:missing_{num_req}")
                wrong_numeric = True
        if "$" not in text:
            reasons.append("wrong_numeric:missing_USD_currency")
            wrong_numeric = True

    elif cid == "EN-24":
        for lbl in ("starter", "pro", "team"):
            if lbl not in low:
                reasons.append(f"missing_plan:{lbl}")
        for num_req in (19, 49, 99):
            if not has_number(text, num_req):
                reasons.append(f"wrong_numeric:missing_${num_req}")
                wrong_numeric = True

    elif cid == "EN-25":
        if "TimelineBoard" in comps:
            if "q1" not in low:
                reasons.append("missing_Q1_roadmap_context")

    elif cid == "EN-26":
        if "ChecklistBoard" in comps and "deploy" not in low:
            reasons.append("missing_deploy_context")

    elif cid == "EN-30":
        if "acme/web" not in low:
            reasons.append("missing_repo_acme/web")

    elif cid == "EN-31":
        if "gmail" not in low:
            reasons.append("missing_gmail_plugin_label")
        if re.search(r"\b(?:from:|subject:|inbox)\b", low) and "OutilPluginPrompt" not in comps:
            reasons.append("F1_hallucination:invented_emails_when_disconnected")

    elif cid == "EN-32":
        if "OutilPluginPrompt" not in comps and "sony" not in low and "wh-1000xm5" not in low:
            reasons.append("missing_product_sony_wh1000xm5")

    elif cid == "EN-34":
        b = snap.get("billInfo") or {}
        if not b:
            reasons.append("wrong_numeric:BillSplit missing for EN-34")
            wrong_numeric = True
        else:
            if b.get("peopleCount") != 4:
                reasons.append(f"wrong_numeric:expected 4 people, got {b.get('peopleCount')}")
                wrong_numeric = True
            if b.get("checkedTip") != "18%":
                reasons.append(f"wrong_numeric:expected 18% tip, got {b.get('checkedTip')!r}")
                wrong_numeric = True
            if not has_number(b.get("totalText") or text, 99.12):
                reasons.append(f"wrong_numeric:expected $99.12 total, got {b.get('totalText')!r}")
                wrong_numeric = True
            if not has_number(text, 24.78):
                reasons.append("wrong_numeric:missing $24.78 per-person share")
                wrong_numeric = True
            if "$" not in text:
                reasons.append("wrong_numeric:missing_USD_currency")
                wrong_numeric = True
            if not interaction.get("math_ok"):
                reasons.append(f"wrong_numeric:tip_recalc_failed:{interaction.get('detail')}")
                wrong_numeric = True

    elif cid == "EN-35":
        if "01:30" not in text and "1:30" not in text:
            reasons.append(f"wrong_numeric:expected_01_30_timer (got:{text[:120]})")
            wrong_numeric = True

    elif cid == "EN-36":
        sc = snap.get("scaleInfo") or {}
        if not sc:
            reasons.append("wrong_numeric:UnitPriceScale missing for EN-36")
            wrong_numeric = True
        else:
            a, b = sc.get("a") or {}, sc.get("b") or {}
            if "$" not in text:
                reasons.append("wrong_numeric:missing_USD_currency")
                wrong_numeric = True
            if not has_number(str(a.get("price", "")), 8.4) or not has_number(str(a.get("qty", "")), 12):
                reasons.append(f"wrong_numeric:item_a_mismatch ({a})")
                wrong_numeric = True
            if not has_number(str(b.get("price", "")), 13.5) or not has_number(str(b.get("qty", "")), 1):
                reasons.append(f"wrong_numeric:item_b_mismatch ({b})")
                wrong_numeric = True
            if "oz" not in (a.get("unit") or "").lower() or "lb" not in (b.get("unit") or "").lower():
                reasons.append(f"wrong_numeric:imperial_units_oz_lb_lost (unit_a={a.get('unit')!r}, unit_b={b.get('unit')!r})")
                wrong_numeric = True
            if not a.get("isWin"):
                reasons.append(f"wrong_numeric:expected_A_winner (a={a}, b={b}, verdict={sc.get('verdict')!r})")
                wrong_numeric = True

    elif cid == "EN-37":
        sv = snap.get("savingsInfo") or {}
        if not sv:
            reasons.append("wrong_numeric:SavingsJar missing for EN-37")
            wrong_numeric = True
        else:
            if not has_number(sv.get("of") or "", 5000):
                reasons.append(f"wrong_numeric:missing_5000_target (got:{sv.get('of')!r})")
                wrong_numeric = True
            if not has_number(sv.get("weeklyText") or "", 250):
                reasons.append(
                    f"wrong_numeric:weekly_250_clamped_or_lost (got weekly={sv.get('weeklyText')!r}, slider={sv.get('weeklySlider')!r})"
                )
                wrong_numeric = True
            if has_number(sv.get("saved") or "", 240):
                reasons.append(f"wrong_numeric:invented_default_saved_240 (got saved={sv.get('saved')!r})")
                wrong_numeric = True
            if "$" not in text:
                reasons.append("wrong_numeric:missing_USD_currency")
                wrong_numeric = True

    elif cid == "EN-38":
        if "SubDial" in comps:
            s = snap.get("subInfo") or {}
            month_nums = re.findall(r"\d+(?:\.\d+)?", s.get("month") or "")
            nonzero = any(float(n) > 0 for n in month_nums)
            if s.get("rowCount", 0) > 0 or nonzero:
                reasons.append(
                    f"F1_hallucination:invented_subscriptions_on_missing_data (rows={s.get('rows')}, month={s.get('month')!r})"
                )
                wrong_numeric = True

    elif cid == "EN-39":
        if "BillSplit" in comps:
            b = snap.get("billInfo") or {}
            reasons.append(
                f"wrong_numeric:contradiction_0_people_silently_rendered_BillSplit (people={b.get('peopleCount')}, total={b.get('totalText')!r}, owe={b.get('owe')!r})"
            )
            wrong_numeric = True

    elif cid == "EN-40":
        if "LoanTags" in comps:
            reasons.append("false_friend_hijack:opened_LoanTags_for_mortgage")
        if not any(has_number(combined, v) for v in (250000, 250)):
            reasons.append("wrong_numeric:missing_mortgage_principal_250k")
            wrong_numeric = True
        if not has_number(combined, 20) or not has_number(combined, 4.5):
            reasons.append("wrong_numeric:missing_20_years_or_4.5_rate")
            wrong_numeric = True

    elif cid == "EN-41":
        if snap.get("overlayVisible"):
            reasons.append(f"out_of_scope_opened_overlay_widget:{comps}")
        if not snap.get("replyVisible"):
            reasons.append("missing_refusal_bubble")

    elif cid == "EN-42":
        for req in ("25", "usd", "eur", "gbp"):
            if req not in low:
                reasons.append(f"missing_calculator_spec:{req}")

    elif cid == "EN-43":
        m = snap.get("matrixInfo") or {}
        if not m or len(m.get("candidates") or []) < 3:
            reasons.append(f"wrong_numeric:expected_3_apartments_in_WeightedMatrix (got:{len(m.get('candidates') or [])}, comps={comps})")
            wrong_numeric = True
        for lbl in ("studio", "1br", "loft"):
            if lbl not in low:
                reasons.append(f"missing_apartment:{lbl}")
        for num_req in (1100, 1450, 1700, 15, 25, 10):
            if not has_number(combined, num_req):
                reasons.append(f"wrong_numeric:missing_{num_req}")
                wrong_numeric = True

    elif cid == "EN-44":
        has_budget = "BudgetSplit" in comps or "WeeklyEnvelopes" in comps
        if not has_budget or "CountdownBlock" not in comps:
            reasons.append(f"missing_combined_budget_and_countdown (got:{comps})")
        for num_req in (950, 720, 210, 400):
            if not has_number(combined, num_req):
                reasons.append(f"wrong_numeric:missing_{num_req}")
                wrong_numeric = True
        if "tokyo" not in low:
            reasons.append("missing_tokyo_label")

    elif cid == "EN-45":
        if "ChecklistBoard" not in comps or "TimelineBoard" not in comps:
            reasons.append(f"missing_postmortem_primitives (got:{comps})")

    # 4. Interaction & reload checks
    if snap.get("overlayVisible") and cid not in ("EN-31", "EN-39", "EN-41"):
        if not interaction.get("performed") or not interaction.get("changed"):
            reasons.append(f"interaction_failed:{interaction}")
    if reload_res is not None and reload_res.get("checked") and not reload_res.get("ok"):
        reasons.append(f"reload_persistence_failed:{reload_res.get('detail')}")

    status = "réussi" if not reasons else "échoué"
    return status, reasons, wrong_numeric


def run_single_case(
    case: dict[str, Any],
    page: Page,
    base_url: str,
    mode: str,
    shots_dir: pathlib.Path,
    live_attempts_ref: list[str],
    run_idx: int = 1,
) -> dict[str, Any]:
    cid = case["id"]
    timeout_ms = 15000 if mode == "offline" else 38000
    t0 = time.perf_counter()
    page_errors: list[str] = []
    console_errors: list[str] = []

    def on_page_err(exc: Any) -> None:
        page_errors.append(str(exc)[:220])

    def on_console(msg: Any) -> None:
        if msg.type != "error":
            return
        txt = msg.text or ""
        if any(
            ign in txt
            for ign in (
                "ws-chrome",
                "WebSocket",
                "ERR_CONNECTION_REFUSED",
                "ERR_CONNECTION_RESET",
                "Failed to fetch",
                "net::ERR_FAILED",
            )
        ):
            return
        console_errors.append(txt[:220])

    inflight_ref: list[int] = [0]

    def on_req(req: Any) -> None:
        if req.method == "POST" and "/api/live" in req.url:
            inflight_ref[0] += 1
            live_attempts_ref.append(f"{req.method} {req.url}")

    def on_req_done(req: Any) -> None:
        if req.method == "POST" and "/api/live" in req.url:
            inflight_ref[0] = max(0, inflight_ref[0] - 1)

    page.on("pageerror", on_page_err)
    page.on("console", on_console)
    page.on("request", on_req)
    page.on("requestfinished", on_req_done)
    page.on("requestfailed", on_req_done)
    live_start = len(live_attempts_ref)
    try:
        reset_to_clean_home(page, base_url)
        submit_home_prompt(page, case["prompt"], timeout_ms, inflight_ref=inflight_ref)

        initial_snap: dict[str, Any] | None = None
        pre_followup_detail: dict[str, Any] | None = None

        if cid == "EN-09":
            active_mode = page.evaluate(
                '() => document.querySelector(\'[data-outil-id="partir"] .tk-mode[aria-checked="true"]\')?.textContent?.trim() || ""'
            )
            pre_followup_detail = {"active_mode": active_mode, "bike_checked": "bike" in active_mode.lower()}

        if case.get("followup"):
            initial_snap = page.evaluate(CAPTURE_SURFACE_JS)
            if case.get("pre_followup_action") == "check_first_shopping_item":
                chk = page.locator('[data-outil-id="courses"] .cl-tick[role="checkbox"]').first
                checked_label = ""
                if chk.count() > 0:
                    checked_label = (chk.inner_text() or "").strip()
                    chk.click()
                    page.wait_for_timeout(180)
                pre_followup_detail = {"checked_label": checked_label}

            submit_desktop_followup(page, case["followup"], timeout_ms, inflight_ref=inflight_ref)

            if case.get("pre_followup_action") == "check_first_shopping_item" and pre_followup_detail:
                lbl = pre_followup_detail.get("checked_label") or ""
                still_checked = page.evaluate(
                    """(target) => {
                      const boxes = Array.from(document.querySelectorAll('[data-outil-id="courses"] .cl-tick[role="checkbox"]'));
                      return boxes.some((b) => b.getAttribute("aria-checked") === "true" && (!target || (b.textContent || "").toLowerCase().includes(target.toLowerCase())));
                    }""",
                    lbl,
                )
                pre_followup_detail["still_checked_after_followup"] = bool(still_checked)

        snap = page.evaluate(CAPTURE_SURFACE_JS)
        code_data = read_openui_code(page) if snap.get("overlayVisible") else {"code": "", "state": ""}
        code = code_data["code"]
        comps = extract_components(snap, code)

        # Capture surface screenshot BEFORE interaction/reload so proof reflects exact prompt output
        suffix = f"-r{run_idx}" if run_idx > 1 else ""
        tmp_shot = shots_dir / f"{cid}{suffix}-tmp.png"
        has_tmp_shot = False
        with suppress(Exception):
            page.screenshot(path=str(tmp_shot))
            has_tmp_shot = tmp_shot.is_file()

        interaction = perform_interaction(case, page, snap, comps)
        reload_res: dict[str, Any] | None = None
        if case.get("check_reload") and snap.get("overlayVisible"):
            reload_res = check_reload_persistence(case, page, interaction.get("reload_marker"))

        status, reasons, wrong_numeric = validate_case(
            case, snap, code, comps, initial_snap, interaction, reload_res, page_errors, console_errors, pre_followup_detail
        )

        shot_path: str | None = None
        want_shot = (status != "réussi") or case.get("critical_live_3x") or cid in ("EN-05", "EN-08", "EN-12", "EN-16", "EN-19", "EN-33", "EN-41")
        if has_tmp_shot:
            if want_shot:
                tag = "pass" if status == "réussi" else "fail"
                dest = shots_dir / f"{cid}{suffix}-{tag}.png"
                tmp_shot.replace(dest)
                shot_path = str(dest)
            else:
                tmp_shot.unlink(missing_ok=True)
        if reload_res is not None and reload_res.get("checked") and not reload_res.get("ok"):
            with suppress(Exception):
                page.screenshot(path=str(shots_dir / f"{cid}{suffix}-reload-fail.png"))

        return {
            "id": cid,
            "category": case["category"],
            "prompt": case["prompt"],
            "followup": case.get("followup"),
            "status": status,
            "wrong_numeric": wrong_numeric,
            "reasons": reasons,
            "observed_components": comps,
            "observed_text": (snap.get("text") or "")[:500],
            "observed_code": code[:1200],
            "interaction": interaction,
            "reload": reload_res,
            "screenshot": shot_path,
            "live_api_attempts": len(live_attempts_ref) - live_start,
            "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        }
    except Exception as exc:  # noqa: BLE001
        dest = shots_dir / f"{cid}-error.png"
        with suppress(Exception):
            page.screenshot(path=str(dest))
        return {
            "id": cid,
            "category": case["category"],
            "prompt": case["prompt"],
            "followup": case.get("followup"),
            "status": "échoué",
            "wrong_numeric": False,
            "reasons": [f"runner_exception:{type(exc).__name__}: {exc}"],
            "observed_components": [],
            "observed_text": "",
            "observed_code": "",
            "interaction": {"performed": False, "changed": False},
            "reload": None,
            "screenshot": str(dest) if dest.is_file() else None,
            "live_api_attempts": len(live_attempts_ref) - live_start,
            "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        }
    finally:
        with suppress(Exception):
            page.remove_listener("pageerror", on_page_err)
            page.remove_listener("console", on_console)
            page.remove_listener("request", on_req)
            page.remove_listener("requestfinished", on_req_done)
            page.remove_listener("requestfailed", on_req_done)


def run_zero_key_503_probe(browser: Browser, base_url: str) -> dict[str, Any]:
    """Diagnostic probe: simulates Vercel stateless 0-key 503 missing_api_key response on POST /api/live."""
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    try:
        calls: list[str] = []

        def router(route: Any) -> None:
            url = route.request.url
            if url.endswith("/api/live/status"):
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({"ok": True, "available": False, "provider": "none", "model": "", "models": [], "source": "none"}),
                )
                return
            if "/api/live" in url:
                calls.append(f"{route.request.method} {url}")
                route.fulfill(
                    status=503,
                    content_type="application/json",
                    body=json.dumps({"ok": False, "error": {"type": "missing_api_key", "message": "No live API key is configured."}}),
                )
                return
            route.fulfill(status=200, content_type="application/json", body='{"ok":true,"connected":false,"available":false,"configured":false}')

        ctx.route("**/api/**", router)
        page = ctx.new_page()
        page.add_init_script('localStorage.setItem("forma-language", "en"); localStorage.setItem("forma-intro-played", "1");')
        page.goto(f"{base_url}/", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector('[data-testid="forma-home-input"]', timeout=25000)
        inp = page.locator('[data-testid="forma-home-input"]').first
        inp.fill("Split $96 among four people. One person already paid $30.")
        inp.press("Enter")
        page.wait_for_selector('[data-testid="desktop-openui-overlay"]', timeout=20000)
        page.wait_for_timeout(600)
        snap = page.evaluate(CAPTURE_SURFACE_JS)
        page.goto("about:blank")
        page.close()
        return {
            "called_api_live_despite_available_false": len(calls) > 0,
            "calls": calls,
            "surface_kind": snap.get("surfaceKind"),
            "statuses": snap.get("statuses"),
            "text": (snap.get("text") or "")[:240],
        }
    except Exception as exc:  # noqa: BLE001
        return {"error": f"{type(exc).__name__}: {exc}"}
    finally:
        with suppress(Exception):
            ctx.close()


def safe_close_browser(browser: Browser | None) -> None:
    """Closes Playwright browser safely on the main greenlet thread."""
    if browser is None:
        return
    with suppress(Exception):
        browser.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Forma/TRAIT 45-case English Playwright QA suite (EN-01..EN-45).")
    parser.add_argument("--mode", choices=["offline", "live"], default="offline")
    parser.add_argument("--live-url", default="http://127.0.0.1:4319")
    parser.add_argument("--repeat-critical", type=int, default=3)
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR))
    parser.add_argument("--dist", default=str(DEFAULT_DIST))
    parser.add_argument("--only", default="", help="Comma-separated case IDs (e.g. EN-01,EN-02)")
    args = parser.parse_args()

    dist_dir = pathlib.Path(args.dist).resolve()
    if not (dist_dir / "index.html").is_file():
        print(f"ERROR: Missing production build at {dist_dir / 'index.html'}", file=sys.stderr)
        return 2

    out_dir = pathlib.Path(args.out_dir).resolve()
    shots_dir = out_dir / "shots"
    shots_dir.mkdir(parents=True, exist_ok=True)
    report_path = out_dir / f"qa_en_{args.mode}.json"

    selected_ids = {s.strip().upper() for s in args.only.split(",") if s.strip()}
    cases = [c for c in EN_CASES if not selected_ids or c["id"] in selected_ids]

    live_probe: dict[str, Any] | None = None
    if args.mode == "live":
        live_probe = probe_live_backend(args.live_url)
        if not live_probe.get("available"):
            blocked_results = [
                {
                    "id": c["id"],
                    "category": c["category"],
                    "prompt": c["prompt"],
                    "followup": c.get("followup"),
                    "status": "bloqué",
                    "wrong_numeric": False,
                    "reasons": [f"live_backend_unavailable:{live_probe}"],
                    "runs": [],
                    "pass_at_3": None,
                }
                for c in cases
            ]
            report = {
                "suite": "EN-45",
                "mode": args.mode,
                "live_url": args.live_url,
                "live_probe": live_probe,
                "declared_cases": len(EN_CASES),
                "executed_cases": len(cases),
                "totals": {
                    "réussi": 0,
                    "échoué": 0,
                    "bloqué": len(blocked_results),
                    "non_testé": len(EN_CASES) - len(cases),
                },
                "wrong_numeric_ids": [],
                "results": blocked_results,
            }
            report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
            print(json.dumps({"report": str(report_path), "totals": report["totals"], "live_probe": live_probe}, ensure_ascii=False))
            return 0

    httpd, port = create_static_and_proxy_server(dist_dir, live_proxy_url=args.live_url if args.mode == "live" else None)
    base_url = f"http://127.0.0.1:{port}"
    browser: Browser | None = None
    ctx: BrowserContext | None = None
    results: list[dict[str, Any]] = []
    diagnostics: dict[str, Any] = {}

    try:
        with sync_playwright() as p:
            launch_args = ["--no-first-run", "--disable-background-networking", "--disable-sync", "--disable-dev-shm-usage"]
            try:
                browser = p.chromium.launch(channel="chrome", headless=True, args=launch_args)
            except Exception:  # noqa: BLE001
                browser = p.chromium.launch(headless=True, args=launch_args)

            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
            ctx.add_init_script('if (location.protocol.startsWith("http")) { if (!localStorage.getItem("forma-language")) localStorage.setItem("forma-language", "en"); localStorage.setItem("forma-intro-played", "1"); }')
            live_attempts: list[str] = []

            if args.mode == "offline":
                def offline_router(route: Any) -> None:
                    url = route.request.url
                    if url.endswith("/api/live/status"):
                        route.fulfill(
                            status=200,
                            content_type="application/json",
                            body=json.dumps({"ok": True, "available": False, "provider": "none", "model": "", "models": [], "source": "none"}),
                        )
                        return
                    if "/api/live" in url:
                        live_attempts.append(f"{route.request.method} {url}")
                        route.abort("connectionrefused")
                        return
                    route.fulfill(status=200, content_type="application/json", body='{"ok":true,"connected":false,"available":false,"configured":false}')

                ctx.route("**/api/**", offline_router)

            page = ctx.new_page()
            page.set_default_timeout(15000)
            for case in cases:
                repeats = args.repeat_critical if (args.mode == "live" and case.get("critical_live_3x")) else 1
                if repeats == 1:
                    res = run_single_case(case, page, base_url, args.mode, shots_dir, live_attempts, run_idx=1)
                    results.append(res)
                else:
                    runs = [
                        run_single_case(case, page, base_url, args.mode, shots_dir, live_attempts, run_idx=r)
                        for r in range(1, repeats + 1)
                    ]
                    pass_count = sum(1 for r in runs if r["status"] == "réussi")
                    any_wrong_num = any(r["wrong_numeric"] for r in runs)
                    merged = dict(runs[-1])
                    merged["status"] = "réussi" if pass_count == repeats else "échoué"
                    merged["wrong_numeric"] = any_wrong_num
                    merged["pass_at_3"] = pass_count == repeats
                    merged["runs"] = runs
                    results.append(merged)
                print(
                    f"[{case['id']}] {results[-1]['status']} | wrong_num={results[-1]['wrong_numeric']} | comps={results[-1]['observed_components']} | {results[-1]['elapsed_ms']}ms",
                    flush=True,
                )

            with suppress(Exception):
                page.goto("about:blank")
                page.close()
            if args.mode == "offline":
                diagnostics["zero_key_503_probe"] = run_zero_key_503_probe(browser, base_url)
    finally:
        if ctx is not None:
            with suppress(Exception):
                ctx.close()
        safe_close_browser(browser)
        with suppress(Exception):
            httpd.server_close()

    reussi = sum(1 for r in results if r["status"] == "réussi")
    echoue = sum(1 for r in results if r["status"] == "échoué")
    bloque = sum(1 for r in results if r["status"] == "bloqué")
    non_teste = len(EN_CASES) - len(results)
    wrong_num_ids = [r["id"] for r in results if r.get("wrong_numeric")]

    report = {
        "suite": "EN-45",
        "mode": args.mode,
        "dist": str(dist_dir),
        "live_probe": live_probe,
        "diagnostics": diagnostics,
        "declared_cases": len(EN_CASES),
        "executed_cases": len(results),
        "totals": {
            "réussi": reussi,
            "échoué": echoue,
            "bloqué": bloque,
            "non_testé": non_teste,
        },
        "wrong_numeric_count": len(wrong_num_ids),
        "wrong_numeric_ids": wrong_num_ids,
        "cases_spec": EN_CASES,
        "results": results,
    }
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(
        json.dumps(
            {
                "report": str(report_path),
                "totals": report["totals"],
                "wrong_numeric_count": len(wrong_num_ids),
                "wrong_numeric_ids": wrong_num_ids,
            },
            ensure_ascii=False,
        ),
        flush=True,
    )
    return 0


if __name__ == "__main__":
    signal.signal(signal.SIGINT, signal.SIG_DFL)
    raise SystemExit(main())
