"""Start or attach to the production Vite preview used by the visual gate."""
from __future__ import annotations

import os
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def stop_process(proc: subprocess.Popen[bytes] | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError):
        return
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
        proc.wait(timeout=3)


def _wait_http(url: str, proc: subprocess.Popen[bytes], log_path: str, timeout: float = 30.0) -> None:
    deadline = time.time() + timeout
    last = "no response"
    while time.time() < deadline:
        if proc.poll() is not None:
            tail = Path(log_path).read_text(encoding="utf-8", errors="replace")[-2000:]
            raise RuntimeError(f"vite preview exited {proc.returncode}: {tail}")
        try:
            with urllib.request.urlopen(url, timeout=2) as response:
                if response.status < 500:
                    return
                last = f"HTTP {response.status}"
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            last = str(exc)
        time.sleep(0.2)
    tail = Path(log_path).read_text(encoding="utf-8", errors="replace")[-2000:]
    raise TimeoutError(f"Timed out waiting for {url} ({last}). {tail}")


def start_preview() -> tuple[str, subprocess.Popen[bytes], str]:
    """Serve dist/ on a free loopback port. Caller must stop the process."""
    dist = ROOT / "dist" / "index.html"
    vite = ROOT / "node_modules" / ".bin" / "vite"
    if not dist.is_file():
        raise RuntimeError("dist/index.html is missing. Run npm run build before the visual gate.")
    if not vite.is_file():
        raise RuntimeError("vite is not installed. Run npm ci before the visual gate.")
    port = free_port()
    env = os.environ.copy()
    env["NODE_OPTIONS"] = "--max-old-space-size=1024"
    for key in ("THESYS_API_KEY", "OPENAI_API_KEY", "OPENUI_API_KEY"):
        env[key] = ""
    log = tempfile.NamedTemporaryFile(prefix="forma-preview-", suffix=".log", delete=False)
    log_path = log.name
    proc = subprocess.Popen(
        [str(vite), "preview", "--host", "127.0.0.1", "--port", str(port), "--strictPort", "--bypass-lock"],
        cwd=str(ROOT),
        env=env,
        start_new_session=True,
        stdout=subprocess.DEVNULL,
        stderr=log,
    )
    url = f"http://127.0.0.1:{port}"
    try:
        _wait_http(f"{url}/", proc, log_path)
    except Exception:
        stop_process(proc)
        raise
    return url, proc, log_path
