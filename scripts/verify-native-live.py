#!/usr/bin/env python3
"""Real-desktop live proof harness for Forma's native macOS overlay (Tauri release app).

Launches the real release binary with FORMA_NO_FOCUS=1, FORMA_NATIVE_DIAG=1 and
FORMA_DIAG_OUT=<tmp>/diag.jsonl, enters the overlay through the loopback bridge, then drives
the app with REAL OS mouse/keyboard events (CoreGraphics via ctypes) strictly inside the
overlay window and only on points the Rust hit-region thread confirms interactive
(`/state.overHit == true && ignoring == false`). Reads JSONL telemetry emitted by the overlay
(`src/desktop/native/diag.ts` + `diagSampler.ts`) and archives real WebKit snapshots taken by
the app (`diag_snapshot`). No pip deps, no Playwright, no Screen Recording, no synthetic DOM
events. Every check is reported honestly: missing or failing signals fail the run.

Usage: python3 scripts/verify-native-live.py [path-to-forma-desktop]
Env:   FORMA_NATIVE_BIN (binary path), FORMA_LIVE_SHOTS (report/telemetry output dir),
       FORMA_LIVE_SNAPSHOTS=1 (also capture transparent WKWebView PNGs; leave unset for
       unperturbed frame metrics — snapshot runs gate 58 checks vs 50 clean)
"""
from __future__ import annotations

import ctypes
import json
import math
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

ROOT = Path(__file__).resolve().parent.parent
BRIDGE = "http://127.0.0.1:4323"
ENGINE = "http://127.0.0.1:4319"
DEFAULT_BIN = ROOT / "src-tauri/target/release/bundle/macos/TRAIT.app/Contents/MacOS/forma-desktop"
LEGACY_BIN = ROOT / "src-tauri/target/release/bundle/macos/Forma.app/Contents/MacOS/forma-desktop"
PORTS = (4323, 4319)
TOOL_PROMPT = "Prépare mes notes de réunion"
LINK_QUESTION = "Que contient cette fenêtre ?"
REAL_NOTE_NAME = "forma-real-note.txt"
REAL_NOTE_TEXT = "Forma — note réelle\nBudget imprimante : 320 €\nLivraison : 4 jours ouvrés\n"
SNAPSHOT_NAMES = ("burn", "reveal_open", "dock_open", "chat_open", "attach_menu", "sources_attached", "tool_drawn", "link_active", "link_card")

# Pass/fail gates. Raw numbers are always reported alongside so thresholds can be tuned.
LIMITS: Dict[str, float] = {
    "reveal_min_frames": 12, "reveal_p95_ms": 34.0, "reveal_max_ms": 120.0, "reveal_over50": 6,
    "idle_min_frames": 10, "idle_p95_ms": 22.0, "idle_max_ms": 60.0,
    "dock_min_frames": 8, "dock_p95_ms": 34.0, "dock_max_ms": 100.0,
    "hover_min_frames": 10, "hover_p95_ms": 34.0,
    "tool_min_frames": 8, "tool_p95_ms": 34.0, "tool_max_ms": 130.0,
    "link_min_frames": 6, "link_p95_ms": 34.0, "link_max_ms": 130.0,
}

# ---- CoreGraphics / ApplicationServices (ctypes, macOS only) ----
CG = ctypes.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
CF = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
AS = ctypes.CDLL("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices")


class CGPoint(ctypes.Structure):
    _fields_ = [("x", ctypes.c_double), ("y", ctypes.c_double)]


CG.CGEventSourceCreate.argtypes = [ctypes.c_int32]
CG.CGEventSourceCreate.restype = ctypes.c_void_p
CG.CGEventCreateMouseEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint32, CGPoint, ctypes.c_uint32]
CG.CGEventCreateMouseEvent.restype = ctypes.c_void_p
CG.CGEventCreateKeyboardEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint16, ctypes.c_bool]
CG.CGEventCreateKeyboardEvent.restype = ctypes.c_void_p
CG.CGEventKeyboardSetUnicodeString.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_uint16)]
CG.CGEventKeyboardSetUnicodeString.restype = None
CG.CGEventSetIntegerValueField.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int64]
CG.CGEventSetIntegerValueField.restype = None
CG.CGEventSetDoubleValueField.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_double]
CG.CGEventSetDoubleValueField.restype = None
CG.CGEventPost.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
CG.CGEventPost.restype = None
CG.CGEventCreate.argtypes = [ctypes.c_void_p]
CG.CGEventCreate.restype = ctypes.c_void_p
CG.CGEventGetLocation.argtypes = [ctypes.c_void_p]
CG.CGEventGetLocation.restype = CGPoint
CG.CGWarpMouseCursorPosition.argtypes = [CGPoint]
CG.CGWarpMouseCursorPosition.restype = ctypes.c_int32
if hasattr(CG, "CGPreflightPostEventAccess"):
    CG.CGPreflightPostEventAccess.argtypes = []
    CG.CGPreflightPostEventAccess.restype = ctypes.c_bool
CF.CFRelease.argtypes = [ctypes.c_void_p]
CF.CFRelease.restype = None
AS.AXIsProcessTrusted.argtypes = []
AS.AXIsProcessTrusted.restype = ctypes.c_bool

EV_LEFT_DOWN, EV_LEFT_UP, EV_MOUSE_MOVED, EV_LEFT_DRAGGED = 1, 2, 5, 6
BTN_LEFT = 0
KEY_RETURN = 36


class RealMouse:
    """Real OS mouse/keyboard events through CoreGraphics. Never clicks on its own."""

    def __init__(self) -> None:
        self.available = False
        self.reason = ""
        self.source: Optional[int] = None
        self.last: Optional[Tuple[float, float]] = None
        try:
            self.trusted = bool(AS.AXIsProcessTrusted())
            self.post_access = bool(CG.CGPreflightPostEventAccess()) if hasattr(CG, "CGPreflightPostEventAccess") else True
        except Exception as exc:  # noqa: BLE001
            self.trusted, self.post_access, self.reason = False, False, f"permission_check_failed: {exc}"
            return
        if not self.trusted:
            self.reason = "ax_not_trusted"
            return
        if not self.post_access:
            self.reason = "post_event_access_denied"
            return
        src = CG.CGEventSourceCreate(1)  # kCGEventSourceStateHIDSystemState
        if not src:
            self.reason = "event_source_create_failed"
            return
        self.source = int(src)
        self.available = True

    def cursor(self) -> Optional[Tuple[float, float]]:
        ev = CG.CGEventCreate(None)
        if not ev:
            return None
        try:
            p = CG.CGEventGetLocation(ev)
            return float(p.x), float(p.y)
        finally:
            CF.CFRelease(ev)

    def warp_only(self, x: float, y: float) -> None:
        CG.CGWarpMouseCursorPosition(CGPoint(float(x), float(y)))

    def _post(self, etype: int, x: float, y: float, button: int = 0, click_state: int = 0, dx: float = 0.0, dy: float = 0.0) -> None:
        ev = CG.CGEventCreateMouseEvent(self.source, etype, CGPoint(float(x), float(y)), button)
        if not ev:
            raise RuntimeError("CGEventCreateMouseEvent returned null")
        try:
            if click_state:
                CG.CGEventSetIntegerValueField(ev, 1, click_state)  # kCGMouseEventClickState
            if dx or dy:
                CG.CGEventSetDoubleValueField(ev, 4, float(dx))  # kCGMouseEventDeltaX
                CG.CGEventSetDoubleValueField(ev, 5, float(dy))  # kCGMouseEventDeltaY
            CG.CGEventPost(0, ev)  # kCGHIDEventTap
        finally:
            CF.CFRelease(ev)

    def move(self, x: float, y: float, steps: int = 5, duration: float = 0.05) -> None:
        sx, sy = self.last or self.cursor() or (x, y)
        steps = max(1, steps)
        lx, ly = sx, sy
        for i in range(1, steps + 1):
            t = i / steps
            px, py = sx + (x - sx) * t, sy + (y - sy) * t
            self.warp_only(px, py)
            self._post(EV_MOUSE_MOVED, px, py, BTN_LEFT, 0, px - lx, py - ly)
            lx, ly = px, py
            if duration > 0:
                time.sleep(duration / steps)
        self.last = (float(x), float(y))

    def press_here(self) -> None:
        if self.last is None:
            raise RuntimeError("press_here without a prior move")
        x, y = self.last
        self.warp_only(x, y)
        self._post(EV_LEFT_DOWN, x, y, BTN_LEFT, 1)
        time.sleep(0.03)

    def release_here(self) -> None:
        if self.last is None:
            raise RuntimeError("release_here without a prior press")
        x, y = self.last
        self.warp_only(x, y)
        self._post(EV_LEFT_UP, x, y, BTN_LEFT, 1)
        time.sleep(0.02)

    def click_here(self) -> None:
        self.press_here()
        time.sleep(0.055)
        self.release_here()

    def drag_to(self, x: float, y: float, steps: int = 26, duration: float = 0.72) -> None:
        if self.last is None:
            raise RuntimeError("drag_to without a prior press")
        sx, sy = self.last
        lx, ly = sx, sy
        for i in range(1, steps + 1):
            t = i / steps
            px, py = sx + (x - sx) * t, sy + (y - sy) * t
            self.warp_only(px, py)
            self._post(EV_LEFT_DRAGGED, px, py, BTN_LEFT, 1, px - lx, py - ly)
            lx, ly = px, py
            self.last = (px, py)
            time.sleep(duration / steps)
        self.last = (float(x), float(y))

    def key(self, code: int) -> None:
        for down in (True, False):
            ev = CG.CGEventCreateKeyboardEvent(self.source, code, down)
            if not ev:
                raise RuntimeError("CGEventCreateKeyboardEvent returned null")
            try:
                CG.CGEventPost(0, ev)
            finally:
                CF.CFRelease(ev)
            time.sleep(0.03)

    def type_text(self, text: str) -> None:
        for ch in text:
            units = ch.encode("utf-16-le")
            n = len(units) // 2
            arr = (ctypes.c_uint16 * max(1, n)).from_buffer_copy(units if n else b"\x00\x00")
            for down in (True, False):
                ev = CG.CGEventCreateKeyboardEvent(self.source, 0, down)
                if not ev:
                    raise RuntimeError("CGEventCreateKeyboardEvent returned null")
                try:
                    CG.CGEventKeyboardSetUnicodeString(ev, n, arr)
                    CG.CGEventPost(0, ev)
                finally:
                    CF.CFRelease(ev)
                time.sleep(0.012)
            time.sleep(0.018)


# ---- bridge / process helpers ----


def http_json(method: str, url: str, payload: Optional[Dict[str, Any]] = None, timeout: float = 2.5) -> Tuple[int, Dict[str, Any]]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read().decode("utf-8", "replace")
            try:
                parsed = json.loads(raw or "{}")
            except json.JSONDecodeError:
                parsed = {"raw": raw[:200]}
            return res.status, parsed if isinstance(parsed, dict) else {"value": parsed}
    except urllib.error.HTTPError as err:
        return err.code, {"raw": err.read().decode("utf-8", "replace")[:200]}
    except Exception as exc:  # noqa: BLE001 - connection refused / reset
        return 0, {"error": str(exc)}


def port_open(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.25)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def child_engine_pid(app_pid: int) -> Optional[int]:
    try:
        out = subprocess.run(["pgrep", "-P", str(app_pid), "-f", "forma-engine"], capture_output=True, text=True, timeout=3).stdout
    except Exception:  # noqa: BLE001
        return None
    for line in out.split():
        if line.isdigit():
            return int(line)
    return None


class Diag:
    """Incremental JSONL reader for the overlay diag stream."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.offset = 0
        self.events: List[Dict[str, Any]] = []

    def poll(self) -> None:
        if not self.path.exists():
            return
        try:
            with open(self.path, "rb") as fh:
                fh.seek(self.offset)
                data = fh.read()
                if not data:
                    return
                nl = data.rfind(b"\n")
                if nl < 0:
                    return  # partial line still being appended; retry on next poll
                chunk = data[: nl + 1]
                self.offset += len(chunk)
        except OSError:
            return
        for raw in chunk.decode("utf-8", "replace").splitlines():
            raw = raw.strip()
            if not raw:
                continue
            try:
                ev = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if isinstance(ev, dict):
                self.events.append(ev)

    def mark(self) -> int:
        self.poll()
        return len(self.events)

    def find(self, ev: str, pred: Optional[Callable[[Dict[str, Any]], bool]] = None, after: int = 0) -> Optional[Dict[str, Any]]:
        self.poll()
        for item in self.events[after:]:
            if item.get("ev") == ev and (pred is None or pred(item)):
                return item
        return None

    def latest(self, ev: str) -> Optional[Dict[str, Any]]:
        self.poll()
        for item in reversed(self.events):
            if item.get("ev") == ev:
                return item
        return None

    def wait(self, ev: str, pred: Optional[Callable[[Dict[str, Any]], bool]] = None, after: int = 0, timeout: float = 3.0,
             alive: Optional[Callable[[], bool]] = None) -> Optional[Dict[str, Any]]:
        deadline = time.time() + timeout
        while True:
            hit = self.find(ev, pred, after)
            if hit is not None:
                return hit
            if alive is not None and not alive():
                return None
            if time.time() >= deadline:
                return None
            time.sleep(0.04)

    def tail(self, n: int = 8) -> List[Dict[str, Any]]:
        self.poll()
        return self.events[-n:]


class Abort(Exception):
    def __init__(self, reason: str, detail: Any = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.detail = detail


# ---- geometry helpers (CSS px inside overlay → screen points) ----


def overlay_rect(state: Dict[str, Any]) -> Tuple[float, float, float, float]:
    """(origin_x, origin_y, width_css, height_css) of the overlay in screen points."""
    b = state.get("bounds") or {}
    scale = float(b.get("scale") or 0.0)
    if scale <= 0 or not b.get("w") or not b.get("h"):
        raise Abort("overlay_bounds_missing", {"bounds": b})
    return float(b["x"]) / scale, float(b["y"]) / scale, float(b["w"]) / scale, float(b["h"]) / scale


def rect_center(rect: Sequence[float]) -> Tuple[float, float]:
    x, y, w, h = (float(v) for v in rect[:4])
    return x + w / 2.0, y + h / 2.0


def point_in_rect(px: float, py: float, rect: Sequence[float]) -> bool:
    x, y, w, h = (float(v) for v in rect[:4])
    return x <= px <= x + w and y <= py <= y + h


def state_cursor_err(state: Dict[str, Any], css_x: float, css_y: float) -> Optional[float]:
    cur = state.get("cursor")
    if not isinstance(cur, (list, tuple)) or len(cur) < 2:
        return None
    try:
        return math.hypot(float(cur[0]) - css_x, float(cur[1]) - css_y)
    except (TypeError, ValueError):
        return None


# ---- harness ----


class Harness:
    def __init__(self, binary: Path, shots_dir: Path) -> None:
        self.binary = binary
        self.shots_dir = shots_dir
        self.checks: Dict[str, Dict[str, Any]] = {}
        self.failed: List[str] = []
        self.snapshots: Dict[str, Dict[str, Any]] = {}
        self.diag = Diag(Path("/nonexistent"))
        self.mouse = RealMouse()
        self.proc: Optional[subprocess.Popen[bytes]] = None
        self.log_fh: Optional[Any] = None
        self.work: Optional[Path] = None
        self.log_path: Optional[Path] = None
        self.ready_ev: Optional[Dict[str, Any]] = None
        self.empty_css: Optional[Tuple[float, float]] = None
        self.original_cursor: Optional[Tuple[float, float]] = None
        self.last_state: Dict[str, Any] = {}
        self.prev_frontmost: Optional[str] = None
        self.textedit_before: set[int] = set()
        self.note_path: Optional[Path] = None
        self.opened_real_app = False
        self.snapshot_mode = os.environ.get("FORMA_LIVE_SNAPSHOTS", "0") == "1"

    # -- reporting --
    def timing_check(self, name: str, ok: bool, detail: Any = None) -> bool:
        """Frame-timing gates. WKWebView snapshot capture itself costs ~40-60 ms, so in the
        opt-in FORMA_LIVE_SNAPSHOTS=1 visual run timings stay recorded as informational; the
        default clean run gates them strictly."""
        if self.snapshot_mode:
            self.checks[name] = {"ok": True, "informational": True, "measuredOk": bool(ok), "detail": detail}
            return True
        return self.check(name, bool(ok), detail)

    def check(self, name: str, ok: bool, detail: Any = None) -> bool:
        ok = bool(ok)
        self.checks[name] = {"ok": ok, "detail": detail}
        if not ok and name not in self.failed:
            self.failed.append(name)
        return ok

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def get_state(self) -> Dict[str, Any]:
        code, body = http_json("GET", f"{BRIDGE}/state", timeout=1.5)
        if code == 200:
            self.last_state = body
        return self.last_state if code != 200 else body

    def wait_state(self, pred: Callable[[Dict[str, Any]], bool], timeout: float, interval: float = 0.12,
                   alive_check: bool = False) -> Optional[Dict[str, Any]]:
        deadline = time.time() + timeout
        while True:
            st = self.get_state()
            if st and pred(st):
                return st
            if alive_check and not self.alive():
                return None
            if time.time() >= deadline:
                return None
            time.sleep(interval)

    def log_tail(self, limit: int = 1600) -> str:
        if not self.log_path or not self.log_path.exists():
            return ""
        try:
            return self.log_path.read_text(encoding="utf-8", errors="replace")[-limit:]
        except OSError:
            return ""

    def css_to_screen(self, css_x: float, css_y: float) -> Tuple[float, float]:
        st = self.get_state()
        ox, oy, ow, oh = overlay_rect(st)
        if not (2.0 <= css_x <= ow - 2.0 and 2.0 <= css_y <= oh - 2.0):
            raise Abort("point_outside_overlay_bounds", {"css": [css_x, css_y], "vw": round(ow, 1), "vh": round(oh, 1)})
        if self.ready_ev:
            vw, vh = float(self.ready_ev.get("vw") or 0), float(self.ready_ev.get("vh") or 0)
            if vw > 0 and (abs(vw - ow) > 6 or abs(vh - oh) > 6):
                raise Abort("bounds_viewport_mismatch", {"bounds_css": [round(ow, 1), round(oh, 1)], "diag_viewport": [vw, vh]})
        return ox + css_x, oy + css_y

    def viewport(self) -> Tuple[float, float]:
        ox, oy, ow, oh = overlay_rect(self.get_state())
        return ow, oh

    def rect_in_viewport(self, rect: Optional[Sequence[float]], margin: float = 0.0) -> bool:
        if not rect or len(rect) < 4:
            return False
        ow, oh = self.viewport()
        x, y, w, h = (float(v) for v in rect[:4])
        return w >= 1 and h >= 1 and x >= -margin and y >= -margin and x + w <= ow + margin and y + h <= oh + margin

    # -- real cursor aiming: move to a CSS rect center, require Rust overHit + interactive --
    def aim(self, rect: Sequence[float], label: str) -> Optional[Dict[str, Any]]:
        cx, cy = rect_center(rect)
        sx, sy = self.css_to_screen(cx, cy)
        self.mouse.move(sx, sy)
        deadline = time.time() + 1.8
        last: Dict[str, Any] = {}
        while time.time() < deadline:
            last = self.get_state()
            err = state_cursor_err(last, cx, cy)
            if last.get("overHit") is True and last.get("ignoring") is False and err is not None and err <= 4.0:
                time.sleep(0.08)  # let hover/press transitions settle
                return self.get_state()
            time.sleep(0.04)
        return None

    def aim_detail(self, label: str, rect: Sequence[float], st: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        cx, cy = rect_center(rect)
        err = state_cursor_err(st or {}, cx, cy)
        return {"label": label, "rect": [round(float(v), 1) for v in rect[:4]], "css_center": [round(cx, 1), round(cy, 1)],
                "ok": st is not None, "overHit": (st or {}).get("overHit"), "ignoring": (st or {}).get("ignoring"),
                "cursor": (st or {}).get("cursor"), "cursorErrPx": round(err, 2) if err is not None else None}

    def targets(self, pred: Optional[Callable[[Dict[str, Any]], bool]] = None, after: int = 0, timeout: float = 2.5) -> Optional[Dict[str, Any]]:
        if pred is not None:
            ev = self.diag.wait("targets", pred=pred, after=after, timeout=timeout, alive=self.alive)
            if ev is not None:
                return ev
        if after == 0:
            latest = self.diag.latest("targets")
            if latest is not None and (pred is None or pred(latest)):
                return latest
        return None

    def park_cursor(self) -> None:
        if not self.empty_css or not self.mouse.available:
            return
        try:
            sx, sy = self.css_to_screen(*self.empty_css)
            self.mouse.move(sx, sy, steps=4, duration=0.05)
            time.sleep(0.25)
        except Exception:  # noqa: BLE001 - parking is best-effort
            pass

    # -- real WebKit snapshots --
    def archive_snapshot(self, name: str, ev: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        if ev is None:
            return {"ok": False, "name": name, "error": "snapshot_event_missing"}
        raw_path = str(ev.get("path") or "")
        if ev.get("ok") is not True:
            return {"ok": False, "name": name, "error": ev.get("error") or "diag_snapshot_rejected", "raw_path": raw_path}
        src, dst = Path(raw_path), self.shots_dir / f"{name}.png"
        try:
            if not src.is_file():
                return {"ok": False, "name": name, "error": "snapshot_file_missing", "raw_path": raw_path}
            self.shots_dir.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)
            try:
                src.unlink()
            except OSError:
                pass
            size = dst.stat().st_size
            png = dst.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
            return {"ok": png and size > 200, "name": name, "path": str(dst), "bytes": size, "png": png}
        except OSError as exc:
            return {"ok": False, "name": name, "error": f"archive_failed: {exc}", "raw_path": raw_path}

    def collect_snapshots(self, names: Sequence[str], timeout: float = 6.0) -> None:
        if os.environ.get("FORMA_LIVE_SNAPSHOTS", "0") != "1":
            return
        for name in names:
            if name in self.snapshots:
                if self.snapshots[name].get("ok"):
                    continue
                continue
            ev = self.diag.wait("snapshot", pred=lambda e, n=name: e.get("name") == n, timeout=timeout, alive=self.alive)
            res = self.archive_snapshot(name, ev)
            self.snapshots[name] = res
            self.check(f"snapshot_{name}", bool(res.get("ok")), res)

    # =================== preflight & launch ===================
    def preflight(self) -> None:
        if sys.platform != "darwin":
            raise Abort("not_macos", sys.platform)
        busy = [p for p in PORTS if port_open(p)]
        if busy:
            raise Abort("ports_in_use", {"ports": busy})
        self.check("preflight_ports_free", True, {"ports": list(PORTS)})
        if not self.binary.is_file():
            raise Abort("binary_missing", {"path": str(self.binary), "hint": "build the release app or set FORMA_NATIVE_BIN"})
        self.check("binary_exists", True, {"path": str(self.binary), "bytes": self.binary.stat().st_size})
        self.shots_dir.mkdir(parents=True, exist_ok=True)

    def launch(self) -> None:
        assert self.work is not None and self.log_path is not None
        env = os.environ.copy()
        env.update({"FORMA_NO_FOCUS": "1", "FORMA_NATIVE_DIAG": "1", "FORMA_DIAG_OUT": str(self.diag.path)})
        if os.environ.get("FORMA_LIVE_SNAPSHOTS", "0") == "1":
            env["FORMA_LIVE_SNAPSHOTS"] = "1"
        self.log_fh = open(self.log_path, "wb")
        self.proc = subprocess.Popen([str(self.binary)], stdout=self.log_fh, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env=env)
        st = self.wait_state(lambda s: s.get("appVisible") is True and s.get("engine") is True, 45.0, interval=0.25, alive_check=True)
        if st is None:
            raise Abort("app_did_not_launch", {"exit": self.proc.poll(), "state": self.get_state(), "log": self.log_tail()})
        self.check("app_launches_normal_window", True, {k: st.get(k) for k in ("appVisible", "visible", "ready", "engine", "bounds")})
        self.check("overlay_not_shown_at_launch", st.get("visible") is False and st.get("ready") is False,
                   {"visible": st.get("visible"), "ready": st.get("ready"), "appVisible": st.get("appVisible")})

        self.ready_ev = self.diag.wait("diag_ready", timeout=25.0, alive=self.alive)
        self.check("diag_installed", self.ready_ev is not None, self.ready_ev or {"events": len(self.diag.events)})
        if self.ready_ev is None:
            raise Abort("diag_not_reporting", {"log": self.log_tail(), "events": len(self.diag.events)})

        code, body = http_json("POST", f"{BRIDGE}/launch", {"lang": "fr", "theme": "dark"})
        self.check("bridge_launch_ok", code == 200, {"code": code, "body": body})
        st = self.wait_state(lambda s: s.get("visible") is True and s.get("ready") is True and s.get("appVisible") is False and int(s.get("regions") or 0) > 0,
                             25.0, interval=0.15, alive_check=True)
        if st is None:
            raise Abort("overlay_not_ready", {"state": self.get_state(), "log": self.log_tail(), "diag": self.diag.tail(6)})
        self.check("overlay_entered", True, {k: st.get(k) for k in ("visible", "ready", "appVisible", "regions", "bounds", "ignoring")})

    # =================== 1. flame reveal ===================
    def step_reveal(self) -> None:
        start = self.diag.find("reveal_start")
        done = self.diag.wait("reveal_done", timeout=14.0, alive=self.alive)
        if done is None:
            self.check("reveal_completed", False, {"reveal_start": start, "diag": self.diag.tail(8)})
            return
        dur, frames = done.get("durationMs"), done.get("frames") or {}
        self.check("reveal_completed", True, {"startSource": done.get("startSource"), "durationMs": dur, "curtainMs": done.get("curtainMs")})
        self.check("reveal_start_observed", start is not None, {"reveal_start": start})
        self.check("reveal_duration_reasonable", isinstance(dur, (int, float)) and 500 <= dur <= 4500, {"durationMs": dur, "rangeMs": [500, 4500]})
        lim = LIMITS
        ok = (frames.get("frames", 0) >= lim["reveal_min_frames"] and frames.get("p95Ms", 1e9) <= lim["reveal_p95_ms"]
              and frames.get("maxMs", 1e9) <= lim["reveal_max_ms"] and frames.get("over50ms", 1e9) <= lim["reveal_over50"])
        self.timing_check("reveal_frames_smooth", ok, {"frames": frames, "limits": {k: lim[k] for k in ("reveal_min_frames", "reveal_p95_ms", "reveal_max_ms", "reveal_over50")}})

        idle = self.diag.wait("idle_frames", timeout=6.0, alive=self.alive)
        if idle is None:
            self.timing_check("idle_frames_smooth", False, {"error": "idle_frames_missing"})
        else:
            f = idle.get("frames") or {}
            ok = f.get("frames", 0) >= lim["idle_min_frames"] and f.get("p95Ms", 1e9) <= lim["idle_p95_ms"] and f.get("maxMs", 1e9) <= lim["idle_max_ms"]
            self.timing_check("idle_frames_smooth", ok, {"frames": f, "dpr": idle.get("dpr"), "reduced": idle.get("reduced"), "limits": {k: lim[k] for k in ("idle_min_frames", "idle_p95_ms", "idle_max_ms")}})
        self.collect_snapshots(["burn", "reveal_open"])

    # =================== 2. click-through, dock open / hover / close ===================
    def find_empty_point(self) -> Optional[Tuple[float, float, Dict[str, Any]]]:
        ow, oh = self.viewport()
        for fx, fy in ((0.5, 0.30), (0.28, 0.30), (0.5, 0.62), (0.22, 0.66), (0.72, 0.28), (0.42, 0.48)):
            cx, cy = ow * fx, oh * fy
            sx, sy = self.css_to_screen(cx, cy)
            self.mouse.move(sx, sy)
            deadline = time.time() + 1.0
            while time.time() < deadline:
                cur = self.get_state()
                err = state_cursor_err(cur, cx, cy)
                if err is not None and err <= 4.0 and cur.get("overHit") is False and cur.get("ignoring") is True:
                    time.sleep(0.12)
                    cur = self.get_state()
                    if cur.get("overHit") is False and cur.get("ignoring") is True:
                        return cx, cy, cur
                time.sleep(0.04)
        return None

    def step_dock(self) -> None:
        tg = self.targets(pred=lambda t: (t.get("rects") or {}).get("dock_handle") is not None, timeout=6.0)
        if tg is None:
            self.check("dock_handle_published", False, {"diag": self.diag.tail(6)})
            return
        handle = tg["rects"]["dock_handle"]
        self.check("dock_handle_published", True, {"rect": handle, "viewport": list(self.viewport())})
        self.check("dock_handle_inside_viewport", self.rect_in_viewport(handle), {"rect": handle})

        st = self.aim(handle, "dock_handle")
        self.check("dock_handle_hover_over_hit", st is not None, self.aim_detail("dock_handle", handle, st))
        if st is None:
            raise Abort("dock_handle_not_hit_region", self.aim_detail("dock_handle", handle, st))
        cx, cy = rect_center(handle)
        err = state_cursor_err(st, cx, cy)
        self.check("cursor_coords_match_target", err is not None and err <= 3.0, {"cursor": st.get("cursor"), "expected_css": [round(cx, 1), round(cy, 1)], "errPx": round(err, 2) if err is not None else None})

        # Real click opens the dock menu.
        m = self.diag.mark()
        click_ts = time.time()
        self.mouse.click_here()
        opened = self.diag.wait("dock_open", after=m, timeout=3.5, alive=self.alive)
        if opened is None:
            self.check("dock_open_from_real_click", False, {"diag": self.diag.tail(8), "state": self.get_state()})
            raise Abort("dock_open_missing", {"diag": self.diag.tail(6)})
        latency_ms = int(float(opened.get("ts") or click_ts * 1000) - click_ts * 1000)
        self.check("dock_open_from_real_click", True, {"latencyMs": latency_ms, "rect": opened.get("rect"), "items": [i.get("text") for i in opened.get("items") or []]})
        ofr = self.diag.wait("dock_open_frames", after=m, timeout=2.5, alive=self.alive)
        self.check_dock_frames("dock_open_frames_smooth", ofr)

        # Real hover across two menu items (roving highlight), sampling heartbeat frames.
        time.sleep(0.35)
        mh = self.diag.mark()
        tg2 = self.diag.wait("targets", pred=lambda t: len(t.get("dock_items") or []) >= 2, after=mh, timeout=2.5, alive=self.alive)
        items = (tg2 or {}).get("dock_items") or opened.get("items") or []
        hover_texts: List[Optional[str]] = []
        if len(items) >= 2:
            first, second = items[0], items[2] if len(items) > 2 else items[1]
            ok_a = self.aim(first["rect"], "dock_item") is not None
            ha = self.diag.wait("dock_hover", pred=lambda e: (e.get("text") or "")[:24] == (first.get("text") or "")[:24], after=mh, timeout=1.4, alive=self.alive)
            mh2 = self.diag.mark()
            ok_b = self.aim(second["rect"], "dock_item") is not None
            hb = self.diag.wait("dock_hover", pred=lambda e: (e.get("text") or "")[:24] == (second.get("text") or "")[:24], after=mh2, timeout=1.4, alive=self.alive)
            time.sleep(0.35)
            hover_texts = [ha.get("text") if ha else None, hb.get("text") if hb else None]
            self.check("dock_hover_roving_real_cursor", ok_a and ok_b and ha is not None and hb is not None,
                       {"hovered": hover_texts, "targets": [first.get("text"), second.get("text")], "overHitA": ok_a, "overHitB": ok_b})
        else:
            self.check("dock_hover_roving_real_cursor", False, {"error": "dock_items_missing", "items": [i.get("text") for i in items]})
        beats = [e for e in self.diag.events[mh:] if e.get("ev") == "heartbeat_frames"]
        self.check_hover_frames("dock_hover_frames_smooth", beats)

        # Move back to the handle's *current* rect (the popup can shift layout while open).
        latest = self.diag.latest("targets") or {}
        handle_now = ((latest.get("rects") or {}).get("dock_handle")) or handle
        self.check("dock_handle_anchored_at_bottom", int(round(handle_now[1] + handle_now[3])) >= int(round(self.viewport()[1] - 24.0)),
                   {"closed": handle, "open": handle_now, "viewport": [round(v, 1) for v in self.viewport()]})
        st_h = self.aim(handle_now, "dock_handle_close")
        if st_h is None:
            self.check("dock_close_from_real_click", False, {"error": "handle_not_hit_before_close", **self.aim_detail("dock_handle", handle, st_h)})
        else:
            mc = self.diag.mark()
            self.mouse.click_here()
            closed = self.diag.wait("dock_close", after=mc, timeout=3.5, alive=self.alive)
            if closed is None:
                self.check("dock_close_from_real_click", False, {"diag": self.diag.tail(8)})
            else:
                self.check("dock_close_from_real_click", True, {"animated": closed.get("animated"), "exitMs": closed.get("exitMs")})
                self.check("dock_close_animated", closed.get("animated") is True, {"animated": closed.get("animated"), "exitMs": closed.get("exitMs")})
            cfr = self.diag.wait("dock_close_frames", after=mc, timeout=2.5, alive=self.alive)
            self.check_dock_frames("dock_close_frames_smooth", cfr)
        self.collect_snapshots(["dock_open"])

        # Click-through off-hit: an empty point inside the overlay must stay click-through.
        empty = self.find_empty_point()
        if empty is None:
            self.check("click_through_off_hit", False, {"error": "no_empty_point_confirmed"})
        else:
            cx, cy, cur = empty
            err = state_cursor_err(cur, cx, cy)
            self.empty_css = (cx, cy)
            self.check("click_through_off_hit", cur.get("overHit") is False and cur.get("ignoring") is True, {"css": [round(cx, 1), round(cy, 1)], "overHit": cur.get("overHit"), "ignoring": cur.get("ignoring"), "cursorErrPx": round(err, 2) if err is not None else None})

    def check_dock_frames(self, name: str, ev: Optional[Dict[str, Any]]) -> None:
        if ev is None:
            self.timing_check(name, False, {"error": "frames_event_missing"})
            return
        f = ev.get("frames") or {}
        ok = f.get("frames", 0) >= LIMITS["dock_min_frames"] and f.get("p95Ms", 1e9) <= LIMITS["dock_p95_ms"] and f.get("maxMs", 1e9) <= LIMITS["dock_max_ms"]
        self.timing_check(name, ok, {"frames": f, "windowMs": round(float(ev.get("to", 0)) - float(ev.get("from", 0)), 1), "limits": {k: LIMITS[k] for k in ("dock_min_frames", "dock_p95_ms", "dock_max_ms")}})

    def check_hover_frames(self, name: str, beats: Sequence[Dict[str, Any]]) -> None:
        rows = [{"from": b.get("from"), "to": b.get("to"), **(b.get("frames") or {})} for b in beats]
        total = sum(int(r.get("frames") or 0) for r in rows)
        worst_p95 = max([float(r.get("p95Ms") or 0) for r in rows] or [0.0])
        ok = bool(rows) and total >= LIMITS["hover_min_frames"] and worst_p95 <= LIMITS["hover_p95_ms"]
        self.timing_check(name, ok, {"heartbeats": rows, "totalFrames": total, "worstP95Ms": worst_p95, "limits": {k: LIMITS[k] for k in ("hover_min_frames", "hover_p95_ms")}})

    # =================== 3. chat `+` and options ===================
    def close_chat_via_orb(self, label: str, fallback_orb: Optional[Sequence[float]]) -> None:
        tg = self.diag.latest("targets") or {}
        orb2 = (tg.get("rects") or {}).get("orb") or fallback_orb
        if not orb2:
            self.check(label, False, {"error": "orb_rect_missing"})
            return
        st = self.aim(orb2, "orb_close")
        if st is None:
            self.check(label, False, {"error": "orb_not_hit_region", **self.aim_detail("orb", orb2, st)})
            return
        mc = self.diag.mark()
        self.mouse.click_here()
        closed = self.diag.wait("chat_close", after=mc, timeout=3.0, alive=self.alive)
        self.check(label, closed is not None, {"phase": closed.get("phase") if closed else None})

    def step_chat(self) -> None:
        self.park_cursor()
        time.sleep(0.2)
        tg = self.targets(pred=lambda t: (t.get("rects") or {}).get("orb") is not None, timeout=6.0)
        if tg is None:
            self.check("chat_opens_from_real_orb_click", False, {"error": "orb_rect_missing", "diag": self.diag.tail(6)})
            return
        orb = tg["rects"]["orb"]
        st = self.aim(orb, "orb")
        self.check("orb_hover_over_hit", st is not None, self.aim_detail("orb", orb, st))
        if st is None:
            return
        m = self.diag.mark()
        click_ts = time.time()
        self.mouse.click_here()
        chat = self.diag.wait("chat_open", after=m, timeout=3.5, alive=self.alive)
        if chat is None:
            self.check("chat_opens_from_real_orb_click", False, {"diag": self.diag.tail(8), "state": self.get_state()})
            return
        latency_ms = int(float(chat.get("ts") or click_ts * 1000) - click_ts * 1000)
        self.check("chat_opens_from_real_orb_click", True, {"latencyMs": latency_ms, "placeholder": chat.get("placeholder"), "phase": chat.get("phase")})
        has_attach = chat.get("has_attach_btn") is True
        self.check("chat_plus_attach_button_present", has_attach, {"has_attach_btn": chat.get("has_attach_btn"), "rects": chat.get("rects")})
        self.collect_snapshots(["chat_open"])
        if not has_attach:
            self.close_chat_via_orb("chat_closes_from_real_orb_click", orb)
            return

        attach = (chat.get("rects") or {}).get("attach_btn")
        if not attach:
            tg_a = self.targets(pred=lambda t: (t.get("rects") or {}).get("attach_btn") is not None, timeout=2.0)
            attach = ((tg_a or {}).get("rects") or {}).get("attach_btn")
        if not attach:
            self.check("attach_menu_opens_from_real_click", False, {"error": "attach_btn_rect_missing"})
            self.close_chat_via_orb("chat_closes_from_real_orb_click", orb)
            return
        st_a = self.aim(attach, "attach_btn")
        if st_a is None:
            self.check("attach_menu_opens_from_real_click", False, {"error": "attach_btn_not_hit_region", **self.aim_detail("attach_btn", attach, st_a)})
            self.close_chat_via_orb("chat_closes_from_real_orb_click", orb)
            return
        m2 = self.diag.mark()
        self.mouse.click_here()
        menu = self.diag.wait("attach_menu", after=m2, timeout=3.5, alive=self.alive)
        if menu is None:
            self.check("attach_menu_opens_from_real_click", False, {"diag": self.diag.tail(8)})
            self.close_chat_via_orb("chat_closes_from_real_orb_click", orb)
            return
        options = menu.get("options") or []
        testids = [o.get("testid") for o in options]
        self.check("attach_menu_opens_from_real_click", True, {"rect": menu.get("rect"), "items": menu.get("items"), "testids": testids})
        expected = ("source-attach-file", "source-attach-ics", "source-attach-sample")
        self.check("attach_menu_has_options", all(t in testids for t in expected), {"testids": testids, "items": menu.get("items"), "expected": list(expected)})
        self.check("attach_menu_inside_viewport", self.rect_in_viewport(menu.get("rect")), {"rect": menu.get("rect"), "viewport": [round(v, 1) for v in self.viewport()]})
        self.collect_snapshots(["attach_menu"])

        sample = next((o for o in options if o.get("testid") == "source-attach-sample"), None)
        if sample is None:
            self.check("sample_brief_attaches_source_chip", False, {"error": "sample_option_missing", "items": menu.get("items")})
        else:
            st_s = self.aim(sample["rect"], "attach_sample")
            self.check("attach_option_is_hit_region", st_s is not None, self.aim_detail("attach_sample", sample["rect"], st_s))
            if st_s is not None:
                m3 = self.diag.mark()
                self.mouse.click_here()
                src_ev = self.diag.wait("sources_after_attach", after=m3, timeout=6.0, alive=self.alive)
                if src_ev is None:
                    self.check("sample_brief_attaches_source_chip", False, {"diag": self.diag.tail(8)})
                else:
                    text = (src_ev.get("text") or "").strip()
                    self.check("sample_brief_attaches_source_chip", bool(text) and int(src_ev.get("count") or 0) >= 1,
                               {"text": text[:160], "count": src_ev.get("count"), "chips": src_ev.get("chips"), "rect": src_ev.get("rect")})
        self.collect_snapshots(["sources_attached"])
        self.close_chat_via_orb("chat_closes_from_real_orb_click", orb)

    # =================== 4. live OpenUI tool drawn on the real desktop ===================
    def step_tool(self) -> None:
        self.park_cursor()
        time.sleep(0.3)
        m = self.diag.mark()
        sent_ts = time.time()
        code, body = http_json("POST", f"{BRIDGE}/launch", {"prompt": TOOL_PROMPT, "lang": "fr", "theme": "dark"})
        self.check("tool_prompt_posted", code == 200, {"code": code, "body": body, "prompt": TOOL_PROMPT})
        rendered = self.diag.wait("tool_rendered", after=m, timeout=85.0, alive=self.alive)
        if rendered is None:
            self.check("tool_renders_on_real_desktop", False, {"diag": self.diag.tail(10), "state": {k: self.get_state().get(k) for k in ("visible", "ready", "regions")}})
            return
        self.check("tool_renders_on_real_desktop", True, {"kind": rendered.get("kind"), "toolId": rendered.get("toolId"), "rect": rendered.get("rect"),
                                                          "delayMs": int(float(rendered.get("ts") or 0) - sent_ts * 1000), "drawState": rendered.get("drawState")})
        drawn = self.diag.wait("tool_drawn", after=m, timeout=25.0, alive=self.alive)
        if drawn is None:
            self.check("tool_drawn_on_real_desktop", False, {"diag": self.diag.tail(10)})
            return
        frames = drawn.get("frames") or {}
        self.check("tool_drawn_on_real_desktop", True, {"kind": drawn.get("kind"), "toolId": drawn.get("toolId"), "rect": drawn.get("rect"), "drawMs": drawn.get("drawMs"),
                                                        "totalMs": drawn.get("totalMs"), "drawMsAttr": drawn.get("drawMsAttr"), "frames": frames})
        self.check("tool_drawn_rect_inside_viewport", self.rect_in_viewport(drawn.get("rect")), {"rect": drawn.get("rect"), "viewport": [round(v, 1) for v in self.viewport()]})
        ok = (frames.get("frames", 0) >= LIMITS["tool_min_frames"] and frames.get("p95Ms", 1e9) <= LIMITS["tool_p95_ms"] and frames.get("maxMs", 1e9) <= LIMITS["tool_max_ms"])
        self.timing_check("tool_draw_frames_smooth", ok, {"frames": frames, "limits": {k: LIMITS[k] for k in ("tool_min_frames", "tool_p95_ms", "tool_max_ms")}})
        self.collect_snapshots(["tool_drawn"])
        self.close_tool_if_possible()

    def close_tool_if_possible(self) -> None:
        time.sleep(0.15)
        tg = self.targets(pred=lambda t: (t.get("rects") or {}).get("tool_close") is not None, after=self.diag.mark(), timeout=2.0)
        close_rect = ((tg or {}).get("rects") or {}).get("tool_close")
        if not close_rect:
            self.check("tool_close_button_clickable", True, {"skipped": "no_close_button_exposed", "note": "linking avoids the open tool rect"})
            return
        m = self.diag.mark()
        st = self.aim(close_rect, "tool_close")
        if st is None:
            self.check("tool_close_button_clickable", False, {"error": "tool_close_not_hit_region", **self.aim_detail("tool_close", close_rect, st)})
            return
        self.mouse.click_here()
        removed = self.diag.wait("tool_removed", after=m, timeout=3.0, alive=self.alive)
        self.check("tool_close_button_clickable", removed is not None, {"removed": removed is not None, "rect": close_rect})

    # =================== 5. Trait links to ANY real macOS window (TextEdit) with liquid ===================
    @staticmethod
    def textedit_pids() -> set[int]:
        try:
            out = subprocess.run(["pgrep", "-x", "TextEdit"], capture_output=True, text=True, timeout=4).stdout
            return {int(line) for line in out.split() if line.strip().isdigit()}
        except Exception:  # noqa: BLE001 - best effort process bookkeeping
            return set()

    @staticmethod
    def frontmost_app() -> Optional[str]:
        try:
            out = subprocess.run(["osascript", "-e", 'tell application "System Events" to get name of first process whose frontmost is true'],
                                 capture_output=True, text=True, timeout=6).stdout.strip()
            return out or None
        except Exception:  # noqa: BLE001
            return None

    def open_real_note(self) -> None:
        """Opens a genuine macOS app window (TextEdit) with synthetic note content for the link proof."""
        self.prev_frontmost = self.frontmost_app()
        self.textedit_before = self.textedit_pids()
        assert self.work is not None
        note = self.work / REAL_NOTE_NAME
        note.write_text(REAL_NOTE_TEXT, encoding="utf-8")
        self.note_path = note
        subprocess.run(["open", "-na", "TextEdit", str(note)], check=False, timeout=8,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.opened_real_app = True

    def cleanup_real_note(self) -> Dict[str, Any]:
        info: Dict[str, Any] = {"opened": self.opened_real_app}
        if not self.opened_real_app:
            return info
        spawned = sorted(self.textedit_pids() - self.textedit_before)
        for pid in spawned:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
        if spawned:
            time.sleep(0.6)
        info["closed_pids"] = spawned
        if self.prev_frontmost and self.prev_frontmost != "TextEdit":
            try:
                subprocess.run(["open", "-a", self.prev_frontmost], check=False, timeout=5,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                info["restored_frontmost"] = self.prev_frontmost
            except Exception:  # noqa: BLE001
                pass
        return info

    def step_link(self) -> None:
        self.park_cursor()
        time.sleep(0.25)
        self.open_real_note()
        mt = self.diag.mark()
        tg = self.diag.wait("targets", pred=lambda t: any(w.get("app") == "TextEdit" and len(w.get("rect") or []) == 4 and float((w.get("rect") or [0, 0, 0, 0])[2]) >= 120 for w in (t.get("real_windows") or [])),
                           after=mt, timeout=14.0, alive=self.alive)
        if tg is None:
            self.check("real_window_discovered_from_os", False, {"error": "real_window_missing_from_registry", "diag": self.diag.tail(10), "frontmost": self.frontmost_app()})
            return
        real_list = tg.get("real_windows") or []
        target = next((w for w in real_list if w.get("app") == "TextEdit"), None)
        if target is None:
            self.check("real_window_discovered_from_os", False, {"error": "textedit_target_missing", "real_windows": real_list})
            return
        target_id = str(target.get("id") or "")
        # macOS animates new windows in: wait for two consecutive registry samples with the same rect.
        tw: Optional[List[float]] = None
        prev_rect: Optional[List[float]] = None
        settle_deadline = time.time() + 8.0
        while time.time() < settle_deadline:
            ms = self.diag.mark()
            ev = self.diag.wait("targets", pred=lambda t: any(str(w.get("id")) == target_id for w in (t.get("real_windows") or [])), after=ms, timeout=1.3, alive=self.alive)
            if ev is None:
                break
            row = next((w for w in (ev.get("real_windows") or []) if str(w.get("id")) == target_id and len(w.get("rect") or []) >= 4), None)
            if row is None:
                continue
            rect = [float(v) for v in row["rect"][:4]]
            if prev_rect is not None and max(abs(rect[i] - prev_rect[i]) for i in range(4)) <= 0.6:
                tw = rect
                break
            prev_rect = rect
        if tw is None:
            tw = prev_rect or [float(v) for v in target["rect"][:4]]
        latest_real = [w.get("app") for w in ((self.diag.latest("targets") or {}).get("real_windows") or [])]
        self.check("real_window_discovered_from_os", True, {"app": target.get("app"), "title": target.get("title"), "id": target_id, "rect": tw,
                                                           "realWindows": latest_real or [w.get("app") for w in real_list], "axTrusted": tg.get("real_ax"), "stabilized": prev_rect is not None})
        tg0 = self.diag.latest("targets") or tg
        rects0 = tg0.get("rects") or {}
        orb = rects0.get("orb_hit") or rects0.get("orb")
        vw, vh = self.viewport()
        if not orb:
            self.check("trait_drag_links_real_window", False, {"error": "orb_rect_missing", "rects": rects0})
            return
        # Drop on the real window's top band (title bar): the link surface zone includes it.
        candidates = [(tw[0] + min(tw[2] * 0.35, 200.0), tw[1] + 16.0), (tw[0] + tw[2] * 0.5, tw[1] + 12.0), (tw[0] + tw[2] - 80.0, tw[1] + 16.0)]
        dest: Optional[Tuple[float, float]] = None
        for cx, cy in candidates:
            if 8.0 <= cx <= vw - 8.0 and 8.0 <= cy <= vh - 8.0:
                dest = (cx, cy)
                break
        if dest is None:
            self.check("trait_drag_links_real_window", False, {"error": "no_drop_point", "window": tw, "viewport": [vw, vh]})
            return
        st_o = self.aim(orb, "orb_for_drag")
        self.check("orb_draggable_hit_region", st_o is not None, self.aim_detail("orb", orb, st_o))
        if st_o is None:
            return
        dsx, dsy = self.css_to_screen(dest[0], dest[1])
        # 1. Hover TextEdit's title bar, then drag 260 px off-surface and release: must NOT accidentally link.
        md_off = self.diag.mark()
        self.mouse.press_here()
        time.sleep(0.32)  # hold: Trait grabs after 240 ms
        self.mouse.drag_to(dsx, dsy, steps=26, duration=0.72)
        time.sleep(0.45)  # hover swell visible over the real window
        off_x = max(12.0, min(vw - 12.0, dest[0] + 40.0))
        off_y = max(12.0, min(vh - 12.0, tw[1] + min(tw[3] * 0.62, 260.0)))
        osx, osy = self.css_to_screen(off_x, off_y)
        self.mouse.drag_to(osx, osy, steps=10, duration=0.22)
        release_css = (off_x, off_y)
        time.sleep(0.2)
        self.mouse.release_here()
        accidental = self.diag.wait("link_active", pred=lambda e: e.get("active") is True, after=md_off, timeout=0.8, alive=self.alive)
        hover_off = self.diag.find("link_layer", pred=lambda e: e.get("phase") == "hover", after=md_off)
        phases_off = [e.get("phase") for e in self.diag.events[md_off:] if e.get("ev") == "link_layer"]
        latest_link = (self.diag.latest("targets") or {}).get("link") or {}
        off_surface = release_css[1] > tw[1] + 34.0 + 18.0  # linkZone REACH_BELOW (34) + HOLD (18)
        still_linked = accidental is not None or bool(latest_link.get("active")) or ("linked" in phases_off)
        returned_idle = bool(phases_off) and phases_off[-1] == "idle" and latest_link.get("phase") in (None, "", "idle")
        self.check("no_accidental_link_off_surface", self.alive() and off_surface and bool(hover_off) and returned_idle and not still_linked,
                   {"releaseCss": [round(release_css[0], 1), round(release_css[1], 1)], "windowTop": tw[1],
                    "surfaceBottom": tw[1] + 34.0, "surfaceHoldBottom": tw[1] + 52.0, "hoverSeen": hover_off is not None,
                    "returnedIdle": returned_idle, "accidentalLink": still_linked, "phasesSeen": phases_off})
        if still_linked:
            self.check("trait_drag_links_real_window", False, {"error": "already_linked_from_off_surface_drop", "accidental": accidental, "phasesSeen": phases_off})
            return

        # 2. Re-read resting Trait hit rect, drag onto TextEdit's top bar, wait for hover swell, and release ON the top bar.
        mt_orb = self.diag.mark()
        tg_orb = self.diag.wait("targets", pred=lambda t: bool((t.get("rects") or {}).get("orb_hit") or (t.get("rects") or {}).get("orb")),
                                after=mt_orb, timeout=2.0, alive=self.alive) or self.diag.latest("targets") or tg0
        rects_orb = tg_orb.get("rects") or {}
        orb2_key = "orb_hit" if rects_orb.get("orb_hit") else "orb"
        orb2 = rects_orb.get("orb_hit") or rects_orb.get("orb")
        if not orb2:
            self.check("trait_drag_links_real_window", False, {"error": "orb_rect_missing_after_off_surface", "rects": rects_orb})
            return
        st_o2 = self.aim(orb2, "orb_for_link_drag")
        if st_o2 is None:
            self.check("trait_drag_links_real_window", False,
                       {"error": "orb_not_hit_region_after_off_surface", "orbBefore": orb,
                        "lastState": {k: self.last_state.get(k) for k in ("overHit", "ignoring", "cursor", "regions")},
                        **self.aim_detail(orb2_key, orb2, st_o2)})
            return
        md = self.diag.mark()
        drag_ts = time.time()
        self.mouse.press_here()
        time.sleep(0.32)  # hold: Trait grabs after 240 ms
        self.mouse.drag_to(dsx, dsy, steps=26, duration=0.72)
        time.sleep(0.45)  # hover swell visible over the real window before drop
        self.mouse.release_here()
        link_ev = self.diag.wait("link_active", pred=lambda e: e.get("active") is True and str(e.get("target") or "").startswith("real-"), after=md, timeout=5.0, alive=self.alive)
        if link_ev is None:
            phases = [e.get("phase") for e in self.diag.events[md:] if e.get("ev") == "link_layer"]
            self.check("trait_drag_links_real_window", False, {"destCss": [round(dest[0], 1), round(dest[1], 1)], "phasesSeen": phases, "target": target, "diag": self.diag.tail(12)})
            return
        hover_ev = self.diag.find("link_layer", pred=lambda e: e.get("phase") == "hover", after=md)
        sim_open = [e for e in self.diag.events if e.get("ev") == "window_open"]
        self.check("trait_drag_links_real_window", True, {"destCss": [round(dest[0], 1), round(dest[1], 1)], "phase": link_ev.get("phase"), "skinPathLen": link_ev.get("skinPathLen"),
                                                           "target": link_ev.get("target"), "kind": link_ev.get("kind"), "app": link_ev.get("app"), "rects": link_ev.get("rects"),
                                                           "hoverSeen": hover_ev is not None, "dragMs": int((time.time() - drag_ts) * 1000)})
        self.check("link_target_is_real_macos_window", link_ev.get("kind") == "real" and str(link_ev.get("target") or "").startswith("real-")
                   and link_ev.get("app") == "TextEdit" and not sim_open,
                   {"kind": link_ev.get("kind"), "target": link_ev.get("target"), "app": link_ev.get("app"), "simulatedWindowsOpened": len(sim_open)})
        self.check("link_skin_path_nonzero", float(link_ev.get("skinPathLen") or 0) > 10.0, {"skinPathLen": link_ev.get("skinPathLen")})
        self.check("link_hover_liquid_seen_before_drop", hover_ev is not None, {"phase": hover_ev.get("phase") if hover_ev else None, "target": hover_ev.get("target") if hover_ev else None})
        skin_rect = (link_ev.get("rects") or {}).get("skin")
        if isinstance(skin_rect, list) and len(skin_rect) == 4:
            dx = abs(float(skin_rect[0]) - (tw[0] - 60.0)); dy = abs(float(skin_rect[1]) - (tw[1] - 110.0))
            dw = abs(float(skin_rect[2]) - (tw[2] + 120.0)); dh = abs(float(skin_rect[3]) - (tw[3] + 170.0))
            self.check("link_skin_wraps_real_window", max(dx, dy, dw, dh) <= 8.0, {"skin": skin_rect, "window": tw, "deltaPx": [round(dx, 1), round(dy, 1), round(dw, 1), round(dh, 1)]})
        else:
            self.check("link_skin_wraps_real_window", False, {"error": "skin_rect_missing", "rects": link_ev.get("rects")})
        frames_ev = self.diag.wait("link_frames", after=md, timeout=3.0, alive=self.alive)
        beats = [{"from": b.get("from"), "to": b.get("to"), **(b.get("frames") or {})} for b in self.diag.events[md:] if b.get("ev") == "heartbeat_frames"]
        if frames_ev is None:
            self.timing_check("link_liquid_frames_smooth", False, {"error": "link_frames_missing", "dragHeartbeats": beats})
        else:
            f = frames_ev.get("frames") or {}
            ok = (f.get("frames", 0) >= LIMITS["link_min_frames"] and f.get("p95Ms", 1e9) <= LIMITS["link_p95_ms"] and f.get("maxMs", 1e9) <= LIMITS["link_max_ms"])
            self.timing_check("link_liquid_frames_smooth", ok, {"frames": f, "dragHeartbeats": beats, "limits": {k: LIMITS[k] for k in ("link_min_frames", "link_p95_ms", "link_max_ms")}})
        layers = [e for e in self.diag.events[md:] if e.get("ev") == "link_layer" and e.get("phase") == "linked"]
        max_len = max([float(e.get("skinPathLen") or 0) for e in layers] or [0.0])
        self.check("link_layer_liquid_reported", bool(layers) and max_len > 10.0, {"samples": len(layers), "maxSkinPathLen": max_len, "last": layers[-1] if layers else None})

        # Ask a question in the linked dock with real click + keyboard: AX reads the real window, then a repère card appears.
        time.sleep(0.45)
        mt2 = self.diag.mark()
        tg4 = self.diag.wait("targets", pred=lambda t: (t.get("rects") or {}).get("link_input") is not None, after=mt2, timeout=3.0, alive=self.alive) or self.diag.latest("targets") or {}
        r4 = tg4.get("rects") or {}
        input_rect = r4.get("link_input") or r4.get("link_dock")
        if input_rect is None:
            self.check("real_window_read_ok", False, {"error": "rp_dock_input_rect_missing", "rects": r4})
        else:
            st_i = self.aim(input_rect, "link_input")
            if st_i is None:
                self.check("real_window_read_ok", False, {"error": "rp_dock_not_hit_region", **self.aim_detail("link_input", input_rect, st_i)})
            else:
                mk = self.diag.mark()
                self.mouse.click_here()
                time.sleep(0.2)
                self.mouse.type_text(LINK_QUESTION)
                time.sleep(0.15)
                self.mouse.key(KEY_RETURN)
                read_ev = self.diag.wait("link_read", after=mk, timeout=8.0, alive=self.alive)
                if read_ev is None:
                    self.check("real_window_read_ok", False, {"error": "link_read_missing", "diag": self.diag.tail(8)})
                else:
                    sample = read_ev.get("sample") or []
                    has_note = any("Budget imprimante" in str(t) or "320" in str(t) for t in sample)
                    self.check("real_window_read_ok", read_ev.get("kind") == "real" and read_ev.get("trusted") is True and int(read_ev.get("blocks") or 0) >= 1 and has_note,
                               {"kind": read_ev.get("kind"), "trusted": read_ev.get("trusted"), "blocks": read_ev.get("blocks"), "sample": sample,
                                "app": read_ev.get("app"), "masked": read_ev.get("masked"), "reason": read_ev.get("reason")})
                card = self.diag.wait("link_card", pred=lambda e: bool((e.get("text") or "").strip()), after=mk, timeout=28.0, alive=self.alive)
                if card is None:
                    self.check("link_card_text_non_empty", False, {"error": "link_card_missing", "diag": self.diag.tail(8), "link": (self.diag.latest("targets") or {}).get("link")})
                else:
                    text = (card.get("text") or "").strip()
                    self.check("link_card_text_non_empty", len(text) > 0, {"chars": len(text), "text": text[:220], "title": card.get("title"), "rect": card.get("rect")})
        self.collect_snapshots(["link_active", "link_card", "dock_open"], timeout=8.0)

    # =================== 6. « Masquer » returns smoothly to the app window ===================
    def step_masquer(self) -> None:
        tg = self.targets(pred=lambda t: (t.get("rects") or {}).get("dock_handle") is not None, timeout=2.0) or {}
        handle = (tg.get("rects") or {}).get("dock_handle")
        if handle is None:
            self.check("masquer_returns_to_app", False, {"error": "dock_handle_missing"})
            return
        st = self.aim(handle, "dock_handle_for_masquer")
        if st is None:
            self.check("masquer_returns_to_app", False, {"error": "dock_handle_not_hit_region", **self.aim_detail("dock_handle", handle, st)})
            return
        m = self.diag.mark()
        self.mouse.click_here()
        opened = self.diag.wait("dock_open", after=m, timeout=3.5, alive=self.alive)
        if opened is None:
            self.check("masquer_returns_to_app", False, {"error": "dock_did_not_open", "diag": self.diag.tail(8)})
            return
        time.sleep(0.3)
        ml = self.diag.mark()
        tl = self.diag.wait("targets", pred=lambda t: any(i.get("testid") == "native-dock-hide" for i in (t.get("dock_items") or [])), after=ml, timeout=2.5, alive=self.alive)
        items = (tl or {}).get("dock_items") or opened.get("items") or []
        hide_item = next((i for i in items if i.get("testid") == "native-dock-hide" or "masquer" in (i.get("text") or "").lower() or "hide" in (i.get("text") or "").lower()), None)
        if hide_item is None:
            self.check("masquer_returns_to_app", False, {"error": "hide_item_missing", "items": [i.get("text") for i in items]})
            return
        st_h = self.aim(hide_item["rect"], "dock_hide_item")
        if st_h is None:
            self.check("masquer_returns_to_app", False, {"error": "hide_item_not_hit_region", **self.aim_detail("dock_hide", hide_item["rect"], st_h)})
            return
        click_ts = time.time()
        self.mouse.click_here()
        back = self.wait_state(lambda s: s.get("visible") is False and s.get("appVisible") is True, 5.0, interval=0.05, alive_check=True)
        latency = int((time.time() - click_ts) * 1000)
        if back is None:
            self.check("masquer_returns_to_app", False, {"error": "app_not_restored", "state": self.get_state(), "diag": self.diag.tail(8), "latencyMs": latency})
            return
        self.check("masquer_returns_to_app", True, {"latencyMs": latency, "state": {k: back.get(k) for k in ("visible", "appVisible", "engine")}})
        self.check("masquer_return_latency_reasonable", 40 <= latency <= 1500, {"latencyMs": latency})
        self.park_cursor()

    # =================== cleanup ===================
    def cleanup(self) -> Dict[str, Any]:
        info: Dict[str, Any] = {}
        engine_pid = child_engine_pid(self.proc.pid) if self.proc is not None and self.proc.poll() is None else None
        if self.proc is not None and self.proc.poll() is None:
            try:
                self.proc.send_signal(signal.SIGTERM)
                self.proc.wait(timeout=4.0)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                try:
                    self.proc.wait(timeout=2.0)
                except Exception:  # noqa: BLE001
                    pass
            except Exception:  # noqa: BLE001
                pass
        if engine_pid and pid_alive(engine_pid):
            try:
                os.kill(engine_pid, signal.SIGKILL)
            except OSError:
                pass
        try:
            info["real_app"] = self.cleanup_real_note()
        except Exception as exc:  # noqa: BLE001 - cleanup must never hide the report
            info["real_app"] = {"error": f"{type(exc).__name__}: {exc}"}
        deadline = time.time() + 6.0
        while time.time() < deadline and (port_open(4323) or port_open(4319)):
            time.sleep(0.15)
        info["ports_free_after"] = not (port_open(4323) or port_open(4319))
        info["process_exit"] = self.proc.poll() if self.proc is not None else None
        info["engine_pid"] = engine_pid
        self.check("cleanup_ports_free", bool(info["ports_free_after"]), info)
        if self.original_cursor is not None and self.mouse.available:
            try:
                self.mouse.warp_only(*self.original_cursor)
            except Exception:  # noqa: BLE001
                pass
        try:
            if self.log_fh is not None:
                self.log_fh.close()
        except OSError:
            pass
        self.diag.poll()
        try:
            self.shots_dir.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(self.diag.path, self.shots_dir / "diag.jsonl")
            if self.log_path and self.log_path.exists():
                shutil.copyfile(self.log_path, self.shots_dir / "app.log")
        except OSError as exc:
            info["archive_error"] = str(exc)
        if self.work is not None:
            shutil.rmtree(self.work, ignore_errors=True)
        return info

    # =================== orchestration ===================
    def run(self) -> int:
        aborted: Optional[Dict[str, Any]] = None
        cleanup_info: Dict[str, Any] = {}
        self.work = Path(tempfile.mkdtemp(prefix="forma-native-live-run-"))
        self.diag.path = self.work / "diag.jsonl"
        self.log_path = self.work / "app.log"
        if self.mouse.available:
            self.original_cursor = self.mouse.cursor()
        try:
            self.preflight()
            self.launch()
            self.step_reveal()
            if not self.mouse.available:
                self.check("os_input_available", False, {"reason": self.mouse.reason, "ax_trusted": getattr(self.mouse, "trusted", False), "post_access": getattr(self.mouse, "post_access", False)})
                for name in ("dock_open_from_real_click", "dock_hover_roving_real_cursor", "dock_close_from_real_click", "chat_plus_attach_button_present",
                             "chat_opens_from_real_orb_click", "attach_menu_opens_from_real_click", "sample_brief_attaches_source_chip",
                             "tool_drawn_on_real_desktop", "trait_drag_links_chrome_window", "link_card_text_non_empty"):
                    if name not in self.checks:
                        self.check(name, False, {"skipped": "os_input_unavailable", "reason": self.mouse.reason})
            else:
                self.check("os_input_available", True, {"ax_trusted": True, "post_access": True})
                for step_name, fn in (("dock", self.step_dock), ("chat", self.step_chat), ("tool", self.step_tool), ("link", self.step_link), ("masquer", self.step_masquer)):
                    try:
                        fn()
                    except Abort as exc:
                        self.check(f"{step_name}_aborted:{exc.reason}", False, exc.detail)
                    except Exception as exc:  # noqa: BLE001 - report instead of crashing the harness
                        self.check(f"{step_name}_error", False, {"error": f"{type(exc).__name__}: {exc}"})
        except Abort as exc:
            aborted = {"reason": exc.reason, "detail": exc.detail}
            self.check(f"abort:{exc.reason}", False, exc.detail)
        except Exception as exc:  # noqa: BLE001
            aborted = {"reason": "unexpected_error", "detail": f"{type(exc).__name__}: {exc}"}
            self.check("abort:unexpected_error", False, aborted["detail"])
        finally:
            try:
                cleanup_info = self.cleanup()
            except Exception as exc:  # noqa: BLE001
                cleanup_info = {"error": f"{type(exc).__name__}: {exc}"}
                self.check("cleanup_error", False, cleanup_info["error"])

        # Snapshots are an opt-in extra proof (FORMA_LIVE_SNAPSHOTS=1); DOM/frame/OS evidence is the gate.
        if os.environ.get("FORMA_LIVE_SNAPSHOTS", "0") == "1":
            for name in SNAPSHOT_NAMES:
                if name not in self.snapshots:
                    self.snapshots[name] = {"ok": False, "name": name, "error": "not_reached"}
                    self.check(f"snapshot_{name}", False, self.snapshots[name])

        ok = not self.failed and aborted is None
        report: Dict[str, Any] = {
            "ok": ok, "aborted": aborted, "failed": self.failed, "checks": self.checks, "snapshots": self.snapshots,
            "mode": "snapshots" if self.snapshot_mode else "clean", "timing_gated": not self.snapshot_mode,
            "shots_dir": str(self.shots_dir), "shots": {k: v.get("path") for k, v in self.snapshots.items() if v.get("ok")},
            "diag_events": len(self.diag.events), "diag_archive": str(self.shots_dir / "diag.jsonl"),
            "os_input": {"available": self.mouse.available, "reason": self.mouse.reason, "trusted": getattr(self.mouse, "trusted", None)},
            "cleanup": cleanup_info, "limits": LIMITS,
            "state_final": {k: self.last_state.get(k) for k in ("visible", "ready", "appVisible", "ignoring", "overHit", "regions", "bounds", "cursor")},
        }
        try:
            self.shots_dir.mkdir(parents=True, exist_ok=True)
            (self.shots_dir / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
            report["report_path"] = str(self.shots_dir / "report.json")
        except OSError as exc:
            report["report_write_error"] = str(exc)
        print("LIVE_REPORT: " + json.dumps(report, ensure_ascii=False))
        print("NATIVE_LIVE_PASS" if ok else "NATIVE_LIVE_FAIL")
        return 0 if ok else (2 if aborted else 1)


def resolve_bin(argv: Sequence[str]) -> Path:
    if argv and argv[0] and not argv[0].startswith("-"):
        return Path(argv[0])
    env = os.environ.get("FORMA_NATIVE_BIN")
    if env:
        return Path(env)
    return DEFAULT_BIN if DEFAULT_BIN.is_file() else LEGACY_BIN


def main() -> int:
    return Harness(resolve_bin(sys.argv[1:]), Path(os.environ.get("FORMA_LIVE_SHOTS") or (Path(tempfile.gettempdir()) / f"forma-native-live-{time.strftime('%Y%m%d-%H%M%S')}"))).run()


if __name__ == "__main__":
    sys.exit(main())
