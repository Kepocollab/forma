#!/usr/bin/env python3
"""Code hygiene, 300-line cap, privacy & secret scanner for Forma (Burn The Chat)."""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCAN_DIRS = [ROOT / "src", ROOT / "engine-rs" / "src", ROOT / "src-tauri" / "src", ROOT / "api", ROOT / "server"]
SCAN_EXTS = {".ts", ".tsx", ".css", ".rs", ".mjs"}
MAX_LINES = 300

SECRET_PATTERNS = [
    (re.compile(r"sk-[A-Za-z0-9_-]{20,}"), "Potential API secret key (sk-*)"),
    (re.compile(r"sk-th-[A-Za-z0-9_-]{12,}"), "Potential Thesys secret key"),
    (re.compile(r"oc_sk_[A-Za-z0-9_-]{12,}"), "Potential OpenCode secret key"),
    (re.compile(r"opencode\.ai/zen"), "Private OpenCode endpoint reference"),
    (re.compile(r"AIza[0-9A-Za-z_-]{35}"), "Potential Google API key"),
    (re.compile(r"ghp_[A-Za-z0-9]{30,}"), "Potential GitHub token"),
    (re.compile(r"monid_(?:live|test)_[A-Za-z0-9_-]{12,}"), "Potential Monid API key"),
    (re.compile(r"github_pat_[A-Za-z0-9_]{20,}"), "Potential GitHub fine-grained token"),
]

PRIVACY_PATTERNS = [
    (re.compile(r"/Users/[A-Za-z0-9._-]+"), "Hardcoded local macOS user path"),
    # Split the private workspace acronym so this scanner's own pattern source is not self-flagged.
    (re.compile("Jordan[-_ ]?WorkSpace|Jordan[-_ ]?Space|" + "UT" + "2J", re.I), "Private workspace reference"),
]

def main() -> int:
    errors: list[str] = []
    checked = 0

    for scan_dir in SCAN_DIRS:
        if not scan_dir.exists():
            continue
        for path in sorted(scan_dir.rglob("*")):
            if not path.is_file() or path.suffix not in SCAN_EXTS:
                continue
            checked += 1
            text = path.read_text(encoding="utf-8")
            lines = text.splitlines()
            rel = path.relative_to(ROOT)
            if len(lines) > MAX_LINES:
                errors.append(f"LINE_CAP: {rel} has {len(lines)} lines (max {MAX_LINES})")
            for rx, label in SECRET_PATTERNS + PRIVACY_PATTERNS:
                if rx.search(text):
                    errors.append(f"HYGIENE_LEAK ({label}): {rel}")

    script_checked = 0
    scripts_dir = ROOT / "scripts"
    if scripts_dir.exists():
        for pattern in ("*.py", "*.mjs"):
            for path in sorted(scripts_dir.glob(pattern)):
                if not path.is_file():
                    continue
                script_checked += 1
                text = path.read_text(encoding="utf-8")
                rel = path.relative_to(ROOT)
                for rx, label in SECRET_PATTERNS + PRIVACY_PATTERNS:
                    if rx.search(text):
                        errors.append(f"HYGIENE_LEAK ({label}): {rel}")

    for doc in [
        "README.md",
        ".env.example",
        "package.json",
        "index.html",
        "AGENTS.md",
        "MEMORY.md",
        "DESIGN.md",
        "CARNET_DE_GUERRE_BURN_THE_CHAT.md",
        "vercel.json",
        "scripts/start-forma.mjs",
        "engine-rs/prompts/cloud-prompt.txt",
        "engine-rs/prompts/direct-prompt.txt",
    ]:
        p = ROOT / doc
        if p.is_file():
            text = p.read_text(encoding="utf-8")
            for rx, label in SECRET_PATTERNS + PRIVACY_PATTERNS:
                if rx.search(text):
                    errors.append(f"HYGIENE_LEAK ({label}): {doc}")

    if errors:
        print(f"HYGIENE_FAIL ({len(errors)} issue(s) across {checked} src files + {script_checked} scripts):")
        for e in errors:
            print(f"  - {e}")
        return 1
    print(f"HYGIENE_PASS: {checked} source files checked, all <= {MAX_LINES} lines, {script_checked} scripts scanned, 0 leaks.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
