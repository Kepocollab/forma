#!/usr/bin/env python3
"""Adversarial host-level gate for the real Forma Desktop app (Tauri release binary).

Exercises what the browser gate cannot: the live Rust bridge, normal app window at launch,
on-demand overlay mode entered from the bridge, foreign-origin CSRF matrix, malformed/oversized
launch payloads, single-instance behaviour, sidecar health, parent-death watchdog (SIGKILL),
normal exit cleanup, and (on macOS with swift) real cursor click-through over the dock.
Launches the local release binary, never needs secrets or personal data.

Usage: python3 scripts/verify-native-host.py [path-to-forma-desktop]
Env: FORMA_NATIVE_BIN, FORMA_HOST_SHOTS (optional screenshots dir; none required)
"""
from __future__ import annotations

import json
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
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent
BRIDGE = "http://127.0.0.1:4323"
ENGINE = "http://127.0.0.1:4319"
DEFAULT_BIN = ROOT / "src-tauri/target/release/bundle/macos/TRAIT.app/Contents/MacOS/forma-desktop"
LEGACY_BIN = ROOT / "src-tauri/target/release/bundle/macos/Forma.app/Contents/MacOS/forma-desktop"
LINUX_BIN = ROOT / "src-tauri/target/release/forma-desktop"
WIN_BIN = ROOT / "src-tauri/target/release/forma-desktop.exe"


def resolve_bin(argv: List[str]) -> Path:
    env = os.environ.get("FORMA_NATIVE_BIN")
    candidates = [Path(argv[1])] if len(argv) > 1 else ([Path(env)] if env else []) + [DEFAULT_BIN, LEGACY_BIN, LINUX_BIN, WIN_BIN]
    for path in candidates:
        if path.is_file():
            return path
    raise SystemExit(f"forma-desktop binary not found (tried {', '.join(str(c) for c in candidates)})")


def port_open(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.2)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def request(method: str, url: str, headers: Optional[Dict[str, str]] = None, body: Optional[bytes] = None, timeout: float = 2.0) -> Tuple[int, Dict[str, str], bytes]:
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, {k.lower(): v for k, v in res.headers.items()}, res.read()
    except urllib.error.HTTPError as err:
        return err.code, {k.lower(): v for k, v in err.headers.items()}, err.read()
    except Exception:  # noqa: BLE001 - connection reset/closed counts as a response-less refusal
        return 0, {}, b""


def state() -> Dict[str, Any]:
    code, _, raw = request("GET", f"{BRIDGE}/state")
    if code != 200:
        return {}
    try:
        return json.loads(raw.decode("utf-8", "replace"))
    except Exception:  # noqa: BLE001
        return {}


def wait_app_visible(proc: subprocess.Popen[bytes], timeout: float = 32.0) -> Dict[str, Any]:
    """Wait for the normal Forma app window (not the overlay) and its sidecar engine to be up."""
    deadline = time.time() + timeout
    last: Dict[str, Any] = {}
    while time.time() < deadline:
        if proc.poll() is not None:
            return {}
        last = state()
        if last.get("appVisible") is True and last.get("engine") is True:
            return last
        time.sleep(0.35)
    return last


def wait_overlay_ready(proc: subprocess.Popen[bytes], timeout: float = 20.0) -> Dict[str, Any]:
    """Wait for the on-demand overlay: ready + visible, app hidden, hit regions published."""
    deadline = time.time() + timeout
    last: Dict[str, Any] = {}
    while time.time() < deadline:
        if proc.poll() is not None:
            return {}
        last = state()
        if (last.get("ready") is True and last.get("visible") is True
                and last.get("appVisible") is False and int(last.get("regions") or 0) > 0):
            return last
        time.sleep(0.35)
    return last


def launch(binary: Path, log_path: Path) -> subprocess.Popen[bytes]:
    log = open(log_path, "wb")
    env = {**os.environ, "FORMA_NO_FOCUS": "1"}
    return subprocess.Popen([str(binary)], stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env=env)


def kill_tree(proc: Optional[subprocess.Popen[bytes]]) -> None:
    if proc is not None and proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=3)
        except Exception:  # noqa: BLE001
            try:
                proc.kill()
            except Exception:  # noqa: BLE001
                pass


def child_engine_pid(app_pid: int) -> Optional[int]:
    try:
        out = subprocess.run(["pgrep", "-P", str(app_pid), "-f", "forma-engine"], capture_output=True, text=True, timeout=3).stdout
    except Exception:  # noqa: BLE001
        return None
    for line in out.split():
        if line.isdigit():
            return int(line)
    return None


def wait_engine_pid(app_pid: int, timeout: float = 6.0) -> Optional[int]:
    deadline = time.time() + timeout
    while time.time() < deadline:
        pid = child_engine_pid(app_pid)
        if pid is not None:
            return pid
        time.sleep(0.25)
    return None


def pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


SWIFT_WARP = """
import CoreGraphics
import Foundation
let mode = CommandLine.arguments[1]
if mode == "get" {
  let p = CGEvent(source: nil)?.location ?? .zero
  print("\\(p.x) \\(p.y)")
} else {
  let x = Double(CommandLine.arguments[2])!, y = Double(CommandLine.arguments[3])!
  CGWarpMouseCursorPosition(CGPoint(x: x, y: y))
  usleep(120000)
  let p = CGEvent(source: nil)?.location ?? .zero
  print("\\(p.x) \\(p.y)")
}
"""


def cursor_css(info: Dict[str, Any]) -> Optional[Tuple[float, float]]:
    bounds = info.get("bounds") or {}
    if not bounds.get("scale"):
        return None
    return float(bounds["x"]) / float(bounds["scale"]), float(bounds["y"]) / float(bounds["scale"])


def swift_warp(script: Path, args: List[str]) -> Optional[Tuple[float, float]]:
    try:
        out = subprocess.run(["swift", str(script)] + args, capture_output=True, text=True, timeout=30).stdout.strip().split()
        return float(out[0]), float(out[1])
    except Exception:  # noqa: BLE001
        return None


def main() -> int:
    binary = resolve_bin(sys.argv)
    checks: Dict[str, Dict[str, Any]] = {}
    failed: List[str] = []

    def check(name: str, ok: bool, detail: Any = None) -> None:
        checks[name] = {"ok": bool(ok), "detail": detail}
        if not ok:
            failed.append(name)

    if port_open(4323) or port_open(4319):
        print("HOST_ABORT: ports 4323/4319 already in use (close Forma / local engine first)")
        return 2

    tmp = Path(tempfile.mkdtemp(prefix="forma-host-"))
    log1 = tmp / "app1.log"
    app: Optional[subprocess.Popen[bytes]] = None
    app2: Optional[subprocess.Popen[bytes]] = None
    engine_pids: List[int] = []
    warp_script = tmp / "warp.swift"
    original_cursor: Optional[Tuple[float, float]] = None
    try:
        app = launch(binary, log1)
        info = wait_app_visible(app, timeout=32.0)
        check("app_launches_normal_window", info.get("appVisible") is True, {"state": info})
        check("overlay_not_shown_at_launch", info.get("visible") is False,
              {"visible": info.get("visible"), "ready": info.get("ready"), "appVisible": info.get("appVisible")})
        code, _, raw = request("GET", f"{BRIDGE}/health")
        health = json.loads(raw or b"{}") if code == 200 else {}
        check("bridge_health", code == 200 and health.get("ok") is True and health.get("platform") in ("mac", "windows", "linux"), health)
        ecode, _, eraw = request("GET", f"{ENGINE}/api/health")
        check("engine_health", ecode == 200 and b"forma-rust" in eraw and info.get("engine") is True, eraw[:120].decode("utf-8", "replace"))

        # --- Origin / CSRF matrix on the bridge ---
        allowed = ["https://forma-tau-ten.vercel.app", "http://127.0.0.1:5179", "tauri://localhost"]
        denied = ["https://evil.example", "https://evil.vercel.app", "https://forma-tau-ten.vercel.app.evil.test", "null", "http://localhost:5179.evil"]
        for origin in denied:
            code, _, _ = request("POST", f"{BRIDGE}/launch", {"Origin": origin, "Content-Type": "application/json"}, b'{"prompt":"hack"}')
            check(f"launch_denied:{origin}", code == 403, code)
        for origin in allowed:
            code, headers, _ = request("POST", f"{BRIDGE}/launch", {"Origin": origin, "Content-Type": "application/json"}, b'{"lang":"fr"}')
            check(f"launch_allowed:{origin}", code == 200, {"code": code, "acao": headers.get("access-control-allow-origin")})
        code, headers, _ = request("OPTIONS", f"{BRIDGE}/launch", {"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
        check("preflight_denied_no_cors", code == 403 and "access-control-allow-origin" not in headers and "access-control-allow-private-network" not in headers, {"code": code, "headers": headers})
        code, headers, _ = request("OPTIONS", f"{BRIDGE}/launch", {"Origin": "https://forma-tau-ten.vercel.app", "Access-Control-Request-Method": "POST"})
        check("preflight_allowed_cors", code == 204 and headers.get("access-control-allow-origin") == "https://forma-tau-ten.vercel.app" and headers.get("access-control-allow-private-network") == "true", {"code": code, "headers": headers})
        code, _, _ = request("GET", f"{BRIDGE}/state", {"Origin": "https://evil.example"})
        check("state_denied_foreign", code == 403, code)

        # --- Valid bridge launch enters the on-demand overlay mode (app window hidden) ---
        code, _, _ = request("POST", f"{BRIDGE}/launch", {"Origin": "http://127.0.0.1:5179", "Content-Type": "application/json"}, b'{"lang":"fr","theme":"dark"}')
        overlay_state = wait_overlay_ready(app, timeout=20.0)
        check("overlay_entered_from_bridge", code == 200 and overlay_state.get("ready") is True
              and overlay_state.get("visible") is True and overlay_state.get("appVisible") is False
              and int(overlay_state.get("regions") or 0) > 0,
              {"code": code, "state": overlay_state})

        # --- Engine CSRF gate: foreign-origin writes rejected outright ---
        code, _, raw = request("POST", f"{ENGINE}/api/live/config", {"Origin": "https://evil.example", "Content-Type": "application/json"}, b'{"apiKey":"bad-key-for-test"}')
        check("engine_config_denies_foreign_origin", code == 403 and b"forbidden_origin" in raw, {"code": code, "body": raw[:120].decode("utf-8", "replace")})
        code, _, _ = request("POST", f"{ENGINE}/api/live", {"Origin": "https://evil.vercel.app", "Content-Type": "application/json"}, b'{"prompt":"hi"}')
        check("engine_live_denies_foreign_origin", code == 403, code)
        code, _, _ = request("OPTIONS", f"{ENGINE}/api/live", {"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
        check("engine_preflight_denies_foreign_origin", code == 403, code)
        code, headers, _ = request("GET", f"{ENGINE}/api/health", {"Origin": "http://127.0.0.1:5179"})
        check("engine_allows_local_origin", code == 200 and headers.get("access-control-allow-origin") == "http://127.0.0.1:5179", {"code": code, "acao": headers.get("access-control-allow-origin")})

        # --- Malformed / hostile launch payloads: app must survive ---
        payloads = [
            ("malformed_json", b"{not json"),
            ("array_payload", b"[1,2,3]"),
            ("null_payload", b"null"),
            ("weird_types", b'{"lang":123,"theme":["dark"],"prompt":{"x":1}}'),
            ("injection_prompt", json.dumps({"prompt": "'); globalThis.__pwned=1; //\\u2028</script><img src=x onerror=alert(1)>", "theme": "dark", "lang": "fr"}).encode()),
            ("huge_prompt", json.dumps({"prompt": "A" * 90000}).encode()),
            ("oversized_body", b"{" + b"x" * 70000),
        ]
        results = {}
        for name, body in payloads:
            code, _, _ = request("POST", f"{BRIDGE}/launch", {"Content-Type": "application/json"}, body)
            results[name] = code
        storm_ok = True
        for i in range(24):
            payload = json.dumps({"lang": "fr" if i % 2 else "en", "theme": "dark" if i % 3 else "light", "prompt": f"prompt {i} " + "%s" % ("<>&\"'" * 20)}).encode()
            code, _, _ = request("POST", f"{BRIDGE}/launch", {"Content-Type": "application/json"}, payload)
            if code != 200:
                storm_ok = False
        hostile_state = state()
        storm_state = state()
        keys = ("ok", "ready", "visible", "appVisible", "regions")
        check("hostile_payloads_survive", app.poll() is None and hostile_state.get("ok") is True
              and hostile_state.get("visible") is True and hostile_state.get("ready") is True,
              {"results": results, "state": {k: hostile_state.get(k) for k in keys}})
        check("launch_storm_24", storm_ok and app.poll() is None and storm_state.get("ok") is True
              and storm_state.get("visible") is True and storm_state.get("ready") is True,
              {"results": results, "state": {k: storm_state.get(k) for k in keys}})

        # --- Single instance: second launch exits, first stays alive ---
        app2 = launch(binary, tmp / "app2.log")
        try:
            rc2 = app2.wait(timeout=6)
        except subprocess.TimeoutExpired:
            rc2 = None
        check("single_instance_second_exits", rc2 is not None, rc2)
        check("single_instance_first_alive", app.poll() is None and state().get("ok") is True)

        # --- Real cursor click-through (macOS) over the overlay window ---
        info = wait_overlay_ready(app, timeout=8.0)
        if info.get("ready") and info.get("visible") and int(info.get("regions") or 0) > 0 and sys.platform == "darwin" and shutil.which("swift"):
            warp_script.write_text(SWIFT_WARP)
            original_cursor = swift_warp(warp_script, ["get"])
            origin = cursor_css(info)
            bounds = info.get("bounds") or {}
            if origin and bounds.get("w"):
                css_w, css_h = float(bounds["w"]) / float(bounds["scale"]), float(bounds["h"]) / float(bounds["scale"])
                dock = (origin[0] + css_w - 40, origin[1] + css_h - 40)
                away = (origin[0] + css_w * 0.5, origin[1] + css_h * 0.35)
                over = None
                for _ in range(3):
                    swift_warp(warp_script, ["set", str(dock[0]), str(dock[1])])
                    time.sleep(0.35)
                    over = state()
                    cur = over.get("cursor") or [0, 0]
                    if over.get("overHit") is True and over.get("ignoring") is False and abs(cur[0] - (css_w - 40)) < 25 and abs(cur[1] - (css_h - 40)) < 25:
                        break
                check("click_through_off_over_dock", bool(over and over.get("overHit") is True and over.get("ignoring") is False), over.get("cursor") if over else None)
                swift_warp(warp_script, ["set", str(away[0]), str(away[1])])
                time.sleep(0.35)
                out = state()
                check("click_through_on_away", bool(out.get("overHit") is False and out.get("ignoring") is True), out.get("cursor"))
                if original_cursor:
                    swift_warp(warp_script, ["set", str(original_cursor[0]), str(original_cursor[1])])

        # --- Normal SIGTERM cleanup: engine stops with the shell ---
        engine_pid = child_engine_pid(app.pid)
        if engine_pid is not None:
            engine_pids.append(engine_pid)
        check("engine_child_found", engine_pid is not None, engine_pid)
        app.send_signal(signal.SIGTERM)
        try:
            app.wait(timeout=4)
        except subprocess.TimeoutExpired:
            pass
        time.sleep(0.6)
        check("sigterm_stops_engine", engine_pid is not None and not pid_alive(engine_pid) and not port_open(4319), engine_pid)
        kill_tree(app)
        app = None

        # --- Crash (SIGKILL): parent watchdog reaps the engine ---
        time.sleep(0.5)
        app = launch(binary, tmp / "app3.log")
        info3 = wait_app_visible(app, timeout=32.0)
        engine_pid3 = wait_engine_pid(app.pid)
        if engine_pid3 is not None:
            engine_pids.append(engine_pid3)
        check("relaunch_after_exit", info3.get("appVisible") is True and info3.get("visible") is False
              and engine_pid3 is not None,
              {"state": {k: info3.get(k) for k in ("appVisible", "visible", "ready")}, "engine_pid": engine_pid3})
        if engine_pid3 is not None:
            app.kill()
            app.wait(timeout=3)
            deadline = time.time() + 4.0
            while time.time() < deadline and pid_alive(engine_pid3):
                time.sleep(0.25)
            check("sigkill_watchdog_reaps_engine", not pid_alive(engine_pid3) and not port_open(4319), {"engine_pid": engine_pid3, "alive": pid_alive(engine_pid3)})
        kill_tree(app)
        app = None
    finally:
        if original_cursor and warp_script.is_file():
            swift_warp(warp_script, ["set", str(original_cursor[0]), str(original_cursor[1])])
        kill_tree(app2)
        kill_tree(app)
        for pid in engine_pids:
            if pid_alive(pid):
                try:
                    os.kill(pid, signal.SIGKILL)
                except Exception:  # noqa: BLE001
                    pass
        shutil.rmtree(tmp, ignore_errors=True)

    report = {"ok": len(failed) == 0, "failed": failed, "checks": checks}
    print("HOST_REPORT: " + json.dumps(report, ensure_ascii=False))
    print("NATIVE_HOST_PASS" if report["ok"] else "NATIVE_HOST_FAIL")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
