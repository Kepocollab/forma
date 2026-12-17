#!/usr/bin/env python3
"""Forma architectural & craft perimeter guard (stdlib only, Python 3.9+)."""
from __future__ import annotations
import argparse, pathlib, re, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
ERRORS, WARNINGS, INFOS = [], [], []
def rel(path) -> str:
    return path if isinstance(path, str) else path.resolve().relative_to(ROOT).as_posix()
def line_of(text: str, pos: int) -> int: return text.count("\n", 0, pos) + 1
def add(rule: str, path, line: int, msg: str, level: str = "ERROR") -> None:
    (ERRORS if level == "ERROR" else WARNINGS).append(f"{level} {rel(path)}:{line} [{rule}] {msg}")
def read(path: pathlib.Path) -> str: return path.read_text(encoding="utf-8", errors="replace")
def is_test(p: pathlib.Path) -> bool: return ".test." in p.name or ".spec." in p.name
def files_under(base: str, exts: set[str]) -> list[pathlib.Path]:
    root = ROOT / base
    return sorted(p for p in root.rglob("*") if p.is_file() and p.suffix in exts and not is_test(p)) if root.is_dir() else []

REGEX_PREFIX = {"return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await", "export", "default"}
REGEX_AFTER = set("([{,;:=!?&|+-*%^~<")

def scan_js(text: str, mask_strings: bool = False) -> str:
    """Blank JS/TS comments (and optionally strings/regex literals), preserving newlines."""
    out, n, i, last = list(text), len(text), 0, "start"
    def blank(a: int, b: int) -> None:
        for k in range(a, min(b, n)):
            if out[k] != "\n": out[k] = " "
    while i < n:
        ch = text[i]
        if ch.isspace(): i += 1; continue
        if ch in "\"'`":
            j = i + 1
            while j < n and (ch == "`" or text[j] != "\n"):
                if text[j] == "\\": j += 2
                elif text[j] == ch: j += 1; break
                else: j += 1
            if mask_strings: blank(i, j)
            i, last = j, "value"; continue
        if ch == "/" and text.startswith("//", i):
            j = text.find("\n", i); j = n if j < 0 else j; blank(i, j); i = j; continue
        if ch == "/" and text.startswith("/*", i):
            j = text.find("*/", i + 2); j = n if j < 0 else j + 2; blank(i, j); i = j; continue
        if ch == "/" and i + 1 < n and text[i + 1] == ">": i += 1; continue
        if ch == "/" and last != "<" and (last in ("start", "=>") or last in REGEX_PREFIX or last in REGEX_AFTER):
            j, in_class = i + 1, False
            while j < n and text[j] != "\n":
                c = text[j]
                if c == "\\": j += 2; continue
                if c == "[": in_class = True
                elif c == "]": in_class = False
                elif c == "/" and not in_class: j += 1; break
                j += 1
            while j < n and text[j].isalpha(): j += 1
            if mask_strings: blank(i, j)
            i, last = j, "value"; continue
        if ch.isalpha() or ch in "_$":
            j = i + 1
            while j < n and (text[j].isalnum() or text[j] in "_$"): j += 1
            last = text[i:j]; i = j; continue
        if ch == "=" and i + 1 < n and text[i + 1] == ">": i, last = i + 2, "=>"; continue
        last = "value" if ch in ")]}" else ch
        i += 1
    return "".join(out)
_JS_CACHE: dict[str, tuple[str, str, str]] = {}
def js_texts(path: pathlib.Path):
    key = str(path)
    if key not in _JS_CACHE:
        raw = read(path)
        _JS_CACHE[key] = (raw, scan_js(raw), scan_js(raw, True))
    return _JS_CACHE[key]
def matching_close(text: str, pos: int, open_ch: str, close_ch: str) -> int:
    depth = 0
    for i in range(pos, len(text)):
        depth += 1 if text[i] == open_ch else -1 if text[i] == close_ch else 0
        if depth == 0 and text[i] == close_ch: return i
    return len(text)
def strip_css(text: str) -> str: return re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", " ", m.group(0)), text, flags=re.S)
def object_keys(cf: str, code: str, marker: str) -> set[str]:
    m = re.search(marker, code)
    if not m: return set()
    ob = code.find("{", m.start(), m.end())
    if ob < 0: return set()
    cb = matching_close(code, ob, "{", "}")
    body_c, body_f = code[ob + 1:cb], cf[ob + 1:cb]
    keys, depth, i = set(), 0, 0
    while i < len(body_c):
        ch = body_c[i]
        if ch in "{}": depth += 1 if ch == "{" else -1
        elif depth == 0:
            km = re.match(r'\s*(?:"([^"]+)"|\'([^\']+)\'|([A-Za-z_$][\w-]*))\s*:', body_f[i:])
            if km:
                keys.add(km.group(1) or km.group(2) or km.group(3)); i += km.end(); continue
        i += 1
    return keys

def check_native_select() -> None:
    for p in files_under("src", {".tsx"}):
        _, _, code = js_texts(p)
        for m in re.finditer(r"<select(?:\s|>|/)", code):
            add("NO_NATIVE_SELECT", p, line_of(code, m.start()), "native <select> forbidden; use a custom picker")

DATE_INPUT_RE = re.compile(r"<input\b(?:=>|[^>])*?\btype\s*=\s*(?:\"date\"|'date')")
LEGACY_DATE = {"src/day/DayConstraints.tsx", "src/ledger/ExpenseForm.tsx", "src/openui/components/plan/ProjectStart.tsx"}
def check_date_input() -> None:
    used = set()
    for p in files_under("src", {".tsx"}):
        _, cf, code = js_texts(p); rp = rel(p)
        for m in DATE_INPUT_RE.finditer(cf):
            if code[m.start()] != "<": continue
            if rp in LEGACY_DATE: used.add(rp)
            else: add("NO_NEW_DATE_INPUT", p, line_of(cf, m.start()), 'native <input type="date"> forbidden; use OutilDatePicker')
    stale = sorted(LEGACY_DATE - used)
    if stale: INFOS.append(f"INFO NO_NEW_DATE_INPUT allowlist shrunk ({len(used)}/3 used; stale: {', '.join(stale)})")
def check_direct_monid() -> None:
    rx = re.compile(r"api\.monid\.ai|mcp\.monid\.ai|monid_live_|monid_test_")
    for p in files_under("src", {".ts", ".tsx"}):
        _, cf, _ = js_texts(p)
        for m in rx.finditer(cf):
            add("NO_DIRECT_MONID_CLIENT", p, line_of(cf, m.start()), f"direct Monid endpoint/key '{m.group(0)}' must use /api/monid/* proxy")

MONID_ID_RE = re.compile(r"\bMonid[A-Z][A-Za-z0-9]*\b")
def check_monid_objects() -> None:
    found: dict[str, tuple[pathlib.Path, int]] = {}
    for relp in ("src/openui/lazyMonidOutils.tsx", "src/openui/library.ts"):
        p = ROOT / relp
        if not p.is_file(): continue
        _, cf, _ = js_texts(p)
        chunks = []
        for rx in (r"\b(?:const|let|var|function|class)\s+Monid[A-Z]\w*", r"\bdefineLazyMonid\b[^;]*", r"(?:ALL_MONID_COMPONENTS\b[^=\n]*=|components\s*:)\s*\[[^\]]*\]"):
            chunks += [m.group(0) for m in re.finditer(rx, cf)]
        for name in MONID_ID_RE.findall("\n".join(chunks)):
            if name not in found: found[name] = (p, line_of(cf, max(0, cf.find(name))))
    if len(found) > 3:
        p, ln = found[next(iter(found))]
        add("MONID_MAX_THREE_OBJECTS", p, ln, f"{len(found)} Monid components registered (max 3): {', '.join(sorted(found))}")
    mdir = ROOT / "src/openui/components/outils/monid"
    offenders = []
    if mdir.is_dir():
        for p in sorted(mdir.glob("*.tsx")):
            if p.name.lower() == "index.tsx" or "shared" in p.name.lower() or "test" in p.name.lower(): continue
            _, cf, code = js_texts(p); m = re.search(r"export\s+(?:(?:const|let|var)\s+\w+(?:\s*:[^=]+)?\s*=\s*|default\s+)defineComponent\s*\(", code)
            if m: offenders.append((p, line_of(cf, m.start())))
    if len(offenders) > 3:
        for p, ln in offenders: add("MONID_MAX_THREE_OBJECTS", p, ln, f"{len(offenders)} Monid component files export defineComponent (max 3)")

RUST_FORBIDDEN = {"add", "commit", "push", "pull", "reset", "checkout", "switch", "merge", "rebase", "stash", "clean", "rm", "restore", "cherry-pick", "tag", "apply", "am", "fetch"}
RUST_TOKEN_RE = re.compile(r'//[^\n]*|/\*.*?\*/|r(#*)"(.*?)"\1|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])\'', re.S)
def scan_rust(text: str) -> tuple[str, list[tuple[int, str]]]:
    clean = RUST_TOKEN_RE.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)) if m.group(0)[:2] in ("//", "/*") else m.group(0), text)
    strings = []
    for m in RUST_TOKEN_RE.finditer(clean):
        s = m.group(0)
        if s.startswith('"'): strings.append((m.start(), s[1:-1]))
        elif s.startswith("r") and '"' in s:
            q = s.index('"')
            strings.append((m.start(), s[q + 1:-q]))
    return clean, strings
def check_git_bridge() -> None:
    base = ROOT / "engine-rs/src"
    if not base.is_dir(): return
    for p in sorted(base.rglob("*.rs")):
        parts = p.relative_to(base).parts
        if not parts or not parts[0].startswith(("git", "monid")): continue
        clean, strings = scan_rust(read(p))
        for pos, val in strings:
            if val in {"sh", "bash", "cmd"} and re.search(r"Command::new\s*\(\s*$", clean[max(0, pos - 40):pos]):
                add("GIT_BRIDGE_READ_ONLY", p, line_of(clean, pos), f'shell command Command::new("{val}") forbidden in git/monid bridge')
            elif parts[0].startswith("git") and val in RUST_FORBIDDEN:
                add("GIT_BRIDGE_READ_ONLY", p, line_of(clean, pos), f'forbidden git write subcommand "{val}"')
def check_ts_directives() -> None:
    for p in files_under("src", {".ts", ".tsx"}) + files_under("api", {".ts"}):
        if p.name.endswith(".d.ts"): continue
        raw, _, code = js_texts(p)
        for m in re.finditer(r"@ts-(?:ignore|nocheck)\b", raw): add("NO_TS_IGNORE_OR_ANY", p, line_of(raw, m.start()), f"{m.group(0)} forbidden")
        for m in re.finditer(r":\s*any\b|\bas\s+any\b|<any>", code): add("NO_TS_IGNORE_OR_ANY", p, line_of(code, m.start()), "explicit any type forbidden")
def check_outline_auto() -> None:
    root = ROOT / "src"
    for p in sorted(root.rglob("*.css")) if root.is_dir() else []:
        clean = strip_css(read(p))
        for m in re.finditer(r"outline\s*:\s*auto\b", clean): add("NO_OUTLINE_AUTO", p, line_of(clean, m.start()), "outline: auto forbidden; use a :focus-visible ring")

FIXTURE_RE = re.compile(r"\b(?:lumen|nordis|annecy|solenne|alex-martin|paulette|sam-k|portfolio-site|budget-cli)\b", re.I)
def check_fixtures(strict: bool) -> None:
    eng = ROOT / "src/engine"
    paths = set(eng.glob("*Intent.ts")) if eng.is_dir() else set()
    for extra in ("src/engine/homeRouter.ts", "src/desktop/companionSpeech.ts", "src/desktop/companionAction.ts"):
        if (ROOT / extra).is_file(): paths.add(ROOT / extra)
    level = "ERROR" if strict else "WARN"
    for p in sorted(paths):
        if is_test(p): continue
        _, cf, _ = js_texts(p)
        for idx, line in enumerate(cf.splitlines(), 1):
            terms = sorted({m.group(0).lower() for m in FIXTURE_RE.finditer(line)})
            if terms: add("NO_FIXTURE_IN_ROUTERS", p, idx, f"fixture token(s) {', '.join(terms)} in router", level)
def check_ctx_zindex() -> None:
    decls, selector = [], None
    styles = ROOT / "src/styles"
    for p in sorted(styles.rglob("*.css")) if styles.is_dir() else []:
        clean = strip_css(read(p))
        for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", clean):
            sel = m.group(1)
            if ".outil-ctx-menu" not in sel: continue
            if selector is None: selector = (p, line_of(clean, m.start(1) + len(sel) - len(sel.lstrip())))
            for zm in re.finditer(r"z-index\s*:\s*(-?\d+)", m.group(2)): decls.append((int(zm.group(1)), p, line_of(clean, m.start(2) + zm.start())))
    if not decls:
        add("OUTIL_CTX_ZINDEX", selector[0] if selector else ROOT / "src/styles/outils.css", selector[1] if selector else 1, ".outil-ctx-menu missing z-index definition")
    elif max(d[0] for d in decls) < 2147483000:
        best = max(decls, key=lambda d: d[0])
        add("OUTIL_CTX_ZINDEX", best[1], best[2], f".outil-ctx-menu z-index {best[0]} < 2147483000")
def check_prompt_budget() -> None:
    sizes = []
    for relp, limit in (("engine-rs/prompts/cloud-prompt.txt", 60000), ("engine-rs/prompts/direct-prompt.txt", 35000)):
        p = ROOT / relp
        if not p.is_file():
            add("PROMPT_BYTE_BUDGET", p, 1, "prompt file missing")
            sizes.append(f"{p.name}=MISSING/{limit}"); continue
        n = p.stat().st_size; sizes.append(f"{p.name}={n}/{limit}")
        if n > limit: add("PROMPT_BYTE_BUDGET", p, 1, f"{n} bytes > {limit} byte budget")
    INFOS.append(f"INFO PROMPT_BYTE_BUDGET {', '.join(sizes)} bytes")
GEO_RE = re.compile(r"\bgetPointAtLength\s*\(")
RAF_RE = re.compile(r"\brequestAnimationFrame\s*\(")
FUNC_RE = re.compile(r"\bfunction\s+\w+\s*\([^)]*\)[^{]*\{|(?:\)|\w+)\s*(?::[^=;{]+)?=>\s*\{")
def check_raf_geometry() -> None:
    hits = set()
    for base in ("src/openui/components/outils", "src/desktop/link"):
        for p in files_under(base, {".ts", ".tsx"}):
            _, cf, code = js_texts(p)
            def scan_span(start: int, end: int) -> None:
                for gm in GEO_RE.finditer(code, start, end): hits.add((rel(p), line_of(cf, gm.start())))
            for fm in FUNC_RE.finditer(code):
                ob = code.find("{", fm.start(), fm.end())
                if ob < 0: continue
                cb = matching_close(code, ob, "{", "}")
                if GEO_RE.search(code, ob, cb) and RAF_RE.search(code, ob, cb): scan_span(ob, cb)
            for rm in RAF_RE.finditer(code):
                op = code.find("(", rm.start(), rm.end())
                cp = matching_close(code, op, "(", ")")
                if GEO_RE.search(code, op, cp): scan_span(op, cp)
    for rp, ln in sorted(hits):
        add("NO_RAF_DIRECT_GEOMETRY", rp, ln, "getPointAtLength() inside requestAnimationFrame callback", "WARN")
def _tool_ids() -> list[str]:
    tc = ROOT / "src/engine/toolCatalog.ts"
    if tc.is_file():
        _, cf, code = js_texts(tc)
        ids = object_keys(cf, code, r"\bGUIDES\b[^=]*=\s*\{")
        if not ids:
            for m in re.finditer(r"\b[A-Z_]*(?:IDS|CATALOG)\b\s*(?::[^=]+)?=\s*\[([^\]]*)\]", cf): ids.update(re.findall(r"[\"']([^\"']+)[\"']", m.group(1)))
        if not ids: ids.update(re.findall(r"\bid\s*:\s*[\"']([\w-]+)[\"']", cf))
        if ids: return sorted(ids)
    ids = set()
    for relp, name in (("src/engine/outilsCatalog.ts", "ALL_OUTIL_IDS"), ("src/engine/gitOutilsIntent.ts", "ALL_GIT_OUTIL_IDS"), ("src/engine/workspaceIntent.ts", "ALL_WORKSPACE_IDS")):
        p = ROOT / relp
        if not p.is_file(): continue
        _, cf, _ = js_texts(p)
        m = re.search(rf"\b{name}\b[^=\n]*=\s*\[([^\]]*)\]", cf)
        if m: ids.update(re.findall(r"[\"']([^\"']+)[\"']", m.group(1)))
    return sorted(ids)
def check_exit_parity() -> None:
    tm = ROOT / "src/openui/components/outils/cadre/outilExitMotion.ts"
    keys = set()
    if tm.is_file():
        _, cf, code = js_texts(tm); keys = object_keys(cf, code, r"\bEXIT_SPECS\b[^=]*=\s*\{")
    for tid in _tool_ids():
        if tid not in keys: add("TOOL_CATALOG_EXIT_PARITY", tm, 1, f"missing EXIT_SPECS entry for '{tid}'")

def main() -> int:
    ap = argparse.ArgumentParser(description="Forma architectural & craft perimeter guard")
    ap.add_argument("--strict-routers", action="store_true", help="block fixture tokens in routers")
    args = ap.parse_args()
    check_fixtures(args.strict_routers)
    for fn in (check_native_select, check_date_input, check_direct_monid, check_monid_objects, check_git_bridge,
               check_ts_directives, check_outline_auto, check_ctx_zindex, check_prompt_budget, check_raf_geometry, check_exit_parity):
        fn()
    for line in INFOS + WARNINGS + ERRORS: print(line)
    print(f"{'PERIMETERS_FAIL' if ERRORS else 'PERIMETERS_PASS'}: {len(ERRORS)} error(s), {len(WARNINGS)} warning(s)")
    return 1 if ERRORS else 0
if __name__ == "__main__": sys.exit(main())
