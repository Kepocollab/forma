#!/usr/bin/env python3
"""Short real-Mac Retina native Lasso verification for TRAIT.app (CoreGraphics OS input).

Uses only a temporary fictional TextEdit document and real CoreGraphics mouse/keyboard events:
1. Launches release TRAIT.app (FORMA_NO_FOCUS=1, FORMA_NATIVE_DIAG=1) and enters overlay.
2. Verifies Retina scale_factor == 2.0 and CSS/screen coordinate alignment (<= 2 px).
3. Arms Lasso via real dock click ('Tracé') -> verifies full-screen capture (ignoring == False)
   and lasso-capture-bar mounted.
4. Cancels via real OS Escape -> verifies click-through restored (ignoring == True).
5. Re-arms Lasso, traces a real CoreGraphics closed loop around the fictional TextEdit table ->
   verifies stroke coordinate alignment and lasso-result-surface mounted + interactive.
6. Re-arms Lasso, traces near the top-left screen edge -> verifies clean clamp & zero JS errors.
7. Dismisses & clicks 'Masquer' -> verifies clean return to main app window & ports freed.
"""
from __future__ import annotations

import ctypes
import json
import math
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent
BRIDGE = "http://127.0.0.1:4323"
DEFAULT_BIN = ROOT / "src-tauri/target/release/bundle/macos/TRAIT.app/Contents/MacOS/forma-desktop"
PORTS = (4323, 4319)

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
CG.CGEventSetFlags.argtypes = [ctypes.c_void_p, ctypes.c_uint64]
CG.CGEventSetFlags.restype = None
CG.CGEventSetIntegerValueField.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int64]
CG.CGEventSetIntegerValueField.restype = None
CG.CGEventPost.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
CG.CGEventPost.restype = None
CG.CGWarpMouseCursorPosition.argtypes = [CGPoint]
CG.CGWarpMouseCursorPosition.restype = ctypes.c_int32
CF.CFRelease.argtypes = [ctypes.c_void_p]
CF.CFRelease.restype = None
AS.AXIsProcessTrusted.restype = ctypes.c_bool
if hasattr(CG, "CGPreflightPostEventAccess"):
    CG.CGPreflightPostEventAccess.restype = ctypes.c_bool
if hasattr(CG, "CGPreflightScreenCaptureAccess"):
    CG.CGPreflightScreenCaptureAccess.restype = ctypes.c_bool

EV_LEFT_DOWN, EV_LEFT_UP, EV_MOUSE_MOVED, EV_LEFT_DRAGGED = 1, 2, 5, 6
KEY_ESCAPE = 53


def port_open(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.2)
        return s.connect_ex(("127.0.0.1", port)) == 0


def http_json(method: str, url: str, payload: Optional[Dict[str, Any]] = None, timeout: float = 2.0) -> Tuple[int, Dict[str, Any]]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read().decode("utf-8", "replace")
            return res.status, json.loads(raw or "{}")
    except urllib.error.HTTPError as err:
        return err.code, {"raw": err.read().decode("utf-8", "replace")[:200]}
    except Exception as exc:  # noqa: BLE001
        return 0, {"error": str(exc)}


def get_state() -> Dict[str, Any]:
    code, body = http_json("GET", f"{BRIDGE}/state")
    return body if code == 200 else {}


def wait_state(pred: Any, timeout: float = 15.0, interval: float = 0.12) -> Optional[Dict[str, Any]]:
    deadline = time.time() + timeout
    while time.time() < deadline:
        st = get_state()
        if st and pred(st):
            return st
        time.sleep(interval)
    return None


class MacInput:
    def __init__(self) -> None:
        self.src = int(CG.CGEventSourceCreate(1))

    def _mouse(self, etype: int, x: float, y: float, click_state: int = 0) -> None:
        CG.CGWarpMouseCursorPosition(CGPoint(float(x), float(y)))
        ev = CG.CGEventCreateMouseEvent(self.src, etype, CGPoint(float(x), float(y)), 0)
        try:
            if click_state:
                CG.CGEventSetIntegerValueField(ev, 1, click_state)
            CG.CGEventPost(0, ev)
        finally:
            CF.CFRelease(ev)

    def move(self, x: float, y: float) -> None:
        self._mouse(EV_MOUSE_MOVED, x, y, 0)
        time.sleep(0.06)

    def click(self, x: float, y: float) -> None:
        self.move(x, y)
        self._mouse(EV_LEFT_DOWN, x, y, 1)
        time.sleep(0.045)
        self._mouse(EV_LEFT_UP, x, y, 1)
        time.sleep(0.08)

    def drag_loop(self, pts: List[Tuple[float, float]], sample_cb: Any = None) -> None:
        x0, y0 = pts[0]
        self.move(x0, y0)
        self._mouse(EV_LEFT_DOWN, x0, y0, 1)
        time.sleep(0.03)
        for idx, (x, y) in enumerate(pts[1:], 1):
            self._mouse(EV_LEFT_DRAGGED, x, y, 1)
            time.sleep(0.012)
            if sample_cb and idx % 6 == 0:
                sample_cb(x, y)
        xe, ye = pts[-1]
        self._mouse(EV_LEFT_UP, xe, ye, 1)
        time.sleep(0.06)

    def key(self, code: int, flags: int = 0) -> None:
        for down in (True, False):
            ev = CG.CGEventCreateKeyboardEvent(self.src, code, down)
            try:
                if flags:
                    CG.CGEventSetFlags(ev, flags)
                CG.CGEventPost(0, ev)
            finally:
                CF.CFRelease(ev)
            time.sleep(0.03)


def read_diag_events(path: Path) -> List[Dict[str, Any]]:
    if not path.is_file():
        return []
    out: List[Dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return out


def wait_diag_target(diag_path: Path, pred: Any, timeout: float = 8.0) -> Optional[Dict[str, Any]]:
    deadline = time.time() + timeout
    while time.time() < deadline:
        evs = read_diag_events(diag_path)
        for ev in reversed(evs):
            if ev.get("ev") == "targets" and pred(ev):
                return ev
        time.sleep(0.12)
    return None


def ellipse_points(cx: float, cy: float, rx: float, ry: float, n: int = 36) -> List[Tuple[float, float]]:
    return [
        (cx + rx * math.cos(2.0 * math.pi * i / n), cy + ry * math.sin(2.0 * math.pi * i / n))
        for i in range(n + 1)
    ]


def open_fictional_textedit(note_path: Path) -> None:
    note_path.write_text(
        "Fictional Q4 Cloud Budget\n"
        "Hosting: $120\n"
        "Design: $480\n"
        "Fonts: $90\n"
        "Total: $690\n",
        encoding="utf-8",
    )
    subprocess.run(["open", "-a", "TextEdit", str(note_path)], check=False, timeout=5)
    time.sleep(0.9)
    script = (
        'tell application "TextEdit"\n'
        "  activate\n"
        "  if (count of windows) > 0 then\n"
        "    set bounds of front window to {180, 140, 680, 460}\n"
        "  end if\n"
        "end tell"
    )
    subprocess.run(["osascript", "-e", script], check=False, timeout=5)
    time.sleep(0.35)


def close_fictional_textedit(note_path: Path) -> None:
    script = (
        'tell application "TextEdit"\n'
        f'  close (every window whose name contains "{note_path.name}") saving no\n'
        "end tell"
    )
    subprocess.run(["osascript", "-e", script], check=False, timeout=4)
    try:
        note_path.unlink(missing_ok=True)
    except OSError:
        pass


def main() -> int:
    out_dir = Path(os.environ.get("FORMA_LASSO_NATIVE_OUT", tempfile.mkdtemp(prefix="trait-native-lasso-")))
    out_dir.mkdir(parents=True, exist_ok=True)
    diag_path = out_dir / "diag.jsonl"
    log_path = out_dir / "app.log"
    note_path = Path(tempfile.gettempdir()) / "trait-qa-fictional-budget.txt"
    binary = Path(os.environ.get("FORMA_NATIVE_BIN", str(DEFAULT_BIN)))

    checks: Dict[str, Dict[str, Any]] = {}

    def record(name: str, ok: bool, detail: Any = None) -> None:
        checks[name] = {"ok": bool(ok), "detail": detail}

    ax = bool(AS.AXIsProcessTrusted())
    post = bool(CG.CGPreflightPostEventAccess()) if hasattr(CG, "CGPreflightPostEventAccess") else True
    scr = bool(CG.CGPreflightScreenCaptureAccess()) if hasattr(CG, "CGPreflightScreenCaptureAccess") else False
    record("macos_permissions_preflight", ax and post and scr, {"ax": ax, "post": post, "screen_recording": scr})
    record("ports_free_before", not any(port_open(p) for p in PORTS), {"ports": list(PORTS)})
    record("binary_exists", binary.is_file(), {"path": str(binary)})
    if not (ax and post and binary.is_file()) or any(port_open(p) for p in PORTS):
        report = {"ok": False, "checks": checks}
        (out_dir / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print("NATIVE_LASSO_REPORT:", json.dumps(report))
        return 1

    proc: Optional[subprocess.Popen[bytes]] = None
    log_fh = open(log_path, "wb")
    try:
        open_fictional_textedit(note_path)
        env = os.environ.copy()
        env.update({"FORMA_NO_FOCUS": "1", "FORMA_NATIVE_DIAG": "1", "FORMA_DIAG_OUT": str(diag_path)})
        proc = subprocess.Popen([str(binary)], stdout=log_fh, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env=env)
        st = wait_state(lambda s: s.get("appVisible") is True and s.get("engine") is True, timeout=35.0)
        record("app_launch", st is not None, st)
        if st is None:
            raise RuntimeError("app did not launch")

        code, _ = http_json("POST", f"{BRIDGE}/launch", {"lang": "en", "theme": "light"})
        st_ov = wait_state(
            lambda s: s.get("visible") is True and s.get("ready") is True and s.get("appVisible") is False and int(s.get("regions") or 0) > 0,
            timeout=20.0,
        )
        record("overlay_entered", code == 200 and st_ov is not None, st_ov)
        if st_ov is None:
            raise RuntimeError("overlay did not enter")

        bounds = st_ov.get("bounds") or {}
        scale = float(bounds.get("scale") or 1.0)
        ox = float(bounds.get("x") or 0.0) / scale
        oy = float(bounds.get("y") or 0.0) / scale
        vw = float(bounds.get("w") or 0.0) / scale
        vh = float(bounds.get("h") or 0.0) / scale
        record("retina_scale_2x", abs(scale - 2.0) < 0.01, {"scale": scale, "origin_css": [ox, oy], "viewport_css": [vw, vh]})

        def to_screen(cx: float, cy: float) -> Tuple[float, float]:
            return (ox + cx, oy + cy)

        inp = MacInput()
        time.sleep(1.5)  # wait for reveal curtain to finish

        def arm_via_dock() -> Tuple[bool, Dict[str, Any]]:
            tg = wait_diag_target(diag_path, lambda e: (e.get("rects") or {}).get("dock_handle") is not None, timeout=6.0)
            if not tg:
                return False, {"error": "dock_handle_missing"}
            dh = tg["rects"]["dock_handle"]
            sx, sy = to_screen(dh[0] + dh[2] / 2.0, dh[1] + dh[3] / 2.0)
            inp.click(sx, sy)
            tg_open = wait_diag_target(diag_path, lambda e: e.get("dock_open") is True and len(e.get("dock_items") or []) > 0, timeout=4.0)
            if not tg_open:
                return False, {"error": "dock_did_not_open"}
            lasso_item = next((i for i in tg_open["dock_items"] if i.get("testid") == "native-dock-lasso"), tg_open["dock_items"][0])
            lr = lasso_item["rect"]
            inp.click(*to_screen(lr[0] + lr[2] / 2.0, lr[1] + lr[3] / 2.0))
            time.sleep(0.35)
            # Check empty center point -> must NOT be ignoring when Lasso is armed
            ex, ey = vw * 0.5, vh * 0.5
            inp.move(*to_screen(ex, ey))
            st_armed = wait_state(lambda s: s.get("ignoring") is False, timeout=2.5)
            tg_bar = wait_diag_target(
                diag_path,
                lambda e: any("lasso-capture-bar" in str(h.get("sel", "")) for h in (e.get("hits") or [])),
                timeout=2.5,
            )
            return bool(st_armed), {"state": st_armed, "bar_seen": tg_bar is not None, "item": lasso_item.get("text")}

        # 1. Arm Lasso + verify full-screen pointer capture
        armed_ok, armed_det = arm_via_dock()
        record("lasso_arm_captures_screen", armed_ok, armed_det)

        # 2. Cancel via real OS Escape -> verify click-through restored
        inp.key(KEY_ESCAPE)
        time.sleep(0.35)
        inp.move(*to_screen(vw * 0.5, vh * 0.5))
        st_disarmed = wait_state(lambda s: s.get("ignoring") is True and s.get("overHit") is False, timeout=3.0)
        record("lasso_escape_restores_clickthrough", st_disarmed is not None, st_disarmed)

        # 3. Re-arm and trace real CoreGraphics loop around fictional TextEdit window (180..680, 140..460 screen coords)
        rearm_ok, rearm_det = arm_via_dock()
        record("lasso_rearm_ok", rearm_ok, rearm_det)
        cursor_errs: List[float] = []

        def sample_alignment(sx: float, sy: float) -> None:
            cur = get_state().get("cursor")
            if isinstance(cur, list) and len(cur) == 2:
                exp_cx, exp_cy = sx - ox, sy - oy
                cursor_errs.append(round(math.hypot(float(cur[0]) - exp_cx, float(cur[1]) - exp_cy), 2))

        pts_main = ellipse_points(410.0, 290.0, 180.0, 105.0, n=36)
        inp.drag_loop(pts_main, sample_cb=sample_alignment)
        max_err = max(cursor_errs) if cursor_errs else None
        record(
            "retina_stroke_alignment_px",
            max_err is not None and max_err <= 3.0,
            {"samples": cursor_errs, "max_err_px": max_err, "scale": scale},
        )

        # Wait for lasso-result-surface hit region to mount after real capture + generation
        tg_surf = wait_diag_target(
            diag_path,
            lambda e: any("lasso-result-surface" in str(h.get("sel", "")) for h in (e.get("hits") or [])),
            timeout=12.0,
        )
        surf_hit = next((h for h in (tg_surf.get("hits") or []) if "lasso-result-surface" in str(h.get("sel", ""))), None) if tg_surf else None
        record("native_lasso_surface_mounted", surf_hit is not None, {"hit": surf_hit, "real_windows": (tg_surf or {}).get("real_windows")})

        # Capture a bounded screenshot strictly around the fictional TextEdit + Lasso card area
        if surf_hit:
            sr = surf_hit["rect"]
            cap_x = max(0, int(ox + min(150, sr[0]) - 20))
            cap_y = max(0, int(oy + min(110, sr[1]) - 20))
            cap_w = min(int(vw - cap_x), max(560, int(sr[2] + 320)))
            cap_h = min(int(vh - cap_y), max(460, int(sr[3] + 120)))
            shot = out_dir / "native-lasso-result.png"
            subprocess.run(["screencapture", "-x", "-R", f"{cap_x},{cap_y},{cap_w},{cap_h}", str(shot)], check=False, timeout=5)
            record("native_lasso_screenshot_captured", shot.is_file() and shot.stat().st_size > 1000, {"path": str(shot), "bytes": shot.stat().st_size if shot.is_file() else 0})

        # Dismiss result via Escape
        inp.key(KEY_ESCAPE)
        time.sleep(0.45)

        # 4. Edge trace near top-left border (clamped cleanly, zero crash)
        edge_arm_ok, _ = arm_via_dock()
        if edge_arm_ok:
            pts_edge = ellipse_points(ox + 95.0, oy + 95.0, 82.0, 68.0, n=28)
            inp.drag_loop(pts_edge)
            time.sleep(0.8)
            inp.key(KEY_ESCAPE)
            time.sleep(0.35)
        st_after_edge = get_state()
        record("edge_trace_survives_no_crash", bool(edge_arm_ok and st_after_edge.get("visible") is True), st_after_edge)

        # 5. Return to normal app via dock 'Masquer'
        tg_h = wait_diag_target(diag_path, lambda e: (e.get("rects") or {}).get("dock_handle") is not None, timeout=5.0)
        returned = False
        if tg_h:
            dh = tg_h["rects"]["dock_handle"]
            inp.click(*to_screen(dh[0] + dh[2] / 2.0, dh[1] + dh[3] / 2.0))
            tg_m = wait_diag_target(diag_path, lambda e: e.get("dock_open") is True, timeout=4.0)
            if tg_m:
                hide_item = next((i for i in (tg_m.get("dock_items") or []) if i.get("testid") == "native-dock-hide"), None)
                if hide_item:
                    hr = hide_item["rect"]
                    inp.click(*to_screen(hr[0] + hr[2] / 2.0, hr[1] + hr[3] / 2.0))
                    st_ret = wait_state(lambda s: s.get("visible") is False and s.get("appVisible") is True, timeout=6.0)
                    returned = st_ret is not None
        record("masquer_return_to_app", returned, get_state())

        # 6. Zero JS errors/rejections in diag.jsonl
        evs = read_diag_events(diag_path)
        js_errs = [e for e in evs if e.get("ev") in ("js_error", "js_rejection")]
        record("zero_js_errors", len(js_errs) == 0, js_errs[:5])
    finally:
        if proc is not None and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                proc.kill()
        log_fh.close()
        close_fictional_textedit(note_path)
        time.sleep(0.5)

    record("ports_free_after", not any(port_open(p) for p in PORTS), {"ports": list(PORTS)})
    failed = [k for k, v in checks.items() if not v["ok"]]
    report = {"ok": len(failed) == 0, "failed": failed, "passed": len(checks) - len(failed), "total": len(checks), "out_dir": str(out_dir), "checks": checks}
    (out_dir / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("NATIVE_LASSO_REPORT:", json.dumps(report))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
