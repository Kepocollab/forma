#!/usr/bin/env python3
"""Builds docs/qa/PREUVES.md and docs/qa/CAMPAGNE_PROMPTS_RESULTATS.md from $FORMA_QA_OUT artifacts."""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import re
from typing import Any

from qa_common import ALL_TOOL_IDS, DEFAULT_QA_OUT, ROOT, TOOLS_META

TOURS_ORDER = ("T1", "T2", "T3")
WIDTHS = (320, 390, 1024, 1440)

DESKTOP_LABELS: dict[str, str] = {
    "D01": "Bureau Windows — dossier synthétique `Forma-QA` (4 fichiers attendus)",
    "D02": "Compagnon Bureau — lecture `Forma-QA/Courses_Semaine.txt` → `ShoppingList`",
    "D03": "Connecteur Gmail déconnecté → `OutilPluginPrompt` (« Connecter Gmail »)",
    "D04": "Connecteur Google Drive déconnecté → `OutilPluginPrompt` (« Connecter Google Drive »)",
    "D05": "Connecteur Google Calendar déconnecté → `OutilPluginPrompt` (« Connecter Google Calendar »)",
    "D06": "Connecteur GitHub déconnecté → `OutilPluginPrompt` (« Connecter GitHub »)",
    "D07": "Connecteur Git déconnecté → `OutilPluginPrompt` (« Connecter Git »)",
    "D08": "Connexion Gmail puis ré-exécution débloquée",
}


def detect_available_tours(out_dir: pathlib.Path) -> list[str]:
    found: list[str] = []
    for tour in TOURS_ORDER:
        if (
            list(out_dir.glob(f"{tour}-P*-report.json"))
            or list(out_dir.glob(f"{tour}-P*.png"))
            or list(out_dir.glob(f"{tour}-P*.webm"))
        ):
            found.append(tour)
    return found


def load_json_safe(path: pathlib.Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def sanitize_cell(text: Any, out_dir: pathlib.Path) -> str:
    s = str(text or "").replace("\r", " ").replace("\n", " ").replace("|", "\\|").strip()
    home = str(pathlib.Path.home())
    out_str = str(out_dir)
    if out_str:
        s = s.replace(out_str, "$FORMA_QA_OUT")
    if home:
        s = s.replace(home, "$HOME")
    s = re.sub(r"/Users/[^/\s`'\"]+", "$HOME", s)
    s = re.sub(r"/home/[^/\s`'\"]+", "$HOME", s)
    return s or "—"


def assert_no_personal_paths(content: str, label: str) -> None:
    home = str(pathlib.Path.home())
    forbidden = ["/Users/", "/home/"]
    if home and home not in ("/", "/root"):
        forbidden.append(home)
    for pat in forbidden:
        if pat in content:
            raise RuntimeError(f"Personal path leak ({pat!r}) detected in generated {label}")


def proof_ref(out_dir: pathlib.Path, filename: str) -> str:
    return f"`$FORMA_QA_OUT/{filename}`" if (out_dir / filename).is_file() else f"MANQUANT (`{filename}`)"


def pct_str(count: int, total: int) -> str:
    if total <= 0:
        return "0.0%"
    return f"{(100.0 * count / total):.1f}%"


def sort_c_code(case_id: str) -> tuple[int, str]:
    m = re.match(r"C(\d+)", case_id)
    return (int(m.group(1)), case_id) if m else (999, case_id)


def build_campaign_results_md(tour: str, out_dir: pathlib.Path, p4: dict[str, Any]) -> str:
    total = int(p4.get("total", 0))
    passed = int(p4.get("passed", 0))
    att = int(p4.get("attendu_count", 0))
    acc = int(p4.get("acceptable_count", 0))
    rate = int(p4.get("rate_count", 0))
    desktop_ok = bool(p4.get("desktop_ok", False))
    desktop_checks = p4.get("desktop_connectors", [])
    rt_errs = p4.get("runtime_errors", {}) if isinstance(p4.get("runtime_errors"), dict) else {}
    page_errs = len(rt_errs.get("pageerror", []) or [])
    console_errs = len(rt_errs.get("console_error", []) or [])

    lines = [
        f"# Résultats Campagne 400 Prompts & Connecteurs — Tour {tour}",
        "",
        f"> Source : `$FORMA_QA_OUT/{tour}-P4-report.json` · Spécification : `docs/qa/CAMPAGNE_PROMPTS_SPEC.md`",
        "",
        "## Synthèse globale",
        "",
        "| Indicateur | Valeur | Taux | Statut |",
        "| :--- | ---: | ---: | :--- |",
        f"| Prompts exécutés | {total} | 100.0% | {'PASS' if total == 400 else 'CHECK'} |",
        f"| **Attendu** | **{att}** | **{pct_str(att, total)}** | PASS |",
        f"| **Acceptable** | **{acc}** | **{pct_str(acc, total)}** | PASS |",
        f"| **Raté** | **{rate}** | **{pct_str(rate, total)}** | {'PASS' if rate == 0 else 'FAIL'} |",
        f"| **Réussite globale (Attendu + Acceptable)** | **{passed}/{total}** | **{pct_str(passed, total)}** | {'PASS' if rate == 0 and total > 0 else 'FAIL'} |",
        f"| Audit Bureau & Connecteurs (`D01..D08`) | {sum(1 for d in desktop_checks if d.get('ok'))}/{len(desktop_checks)} | {pct_str(sum(1 for d in desktop_checks if d.get('ok')), len(desktop_checks))} | {'PASS' if desktop_ok else 'FAIL'} |",
        f"| Erreurs runtime (`pageerror` / `console.error`) | {page_errs} / {console_errs} | — | {'PASS' if page_errs == 0 and console_errs == 0 else 'WARN'} |",
        "",
        "## Résultats par outil (20 outils × 20 prompts = 400)",
        "",
        "| # | Outil | Composant | Total | Attendu | % Attendu | Acceptable | % Acceptable | Raté | % Raté | Réussite | Preuve |",
        "| :- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |",
    ]

    per_tool = p4.get("per_tool", {}) if isinstance(p4.get("per_tool"), dict) else {}
    for idx, tid in enumerate(ALL_TOOL_IDS, start=1):
        meta = TOOLS_META[tid]
        row = per_tool.get(tid, {}) if isinstance(per_tool.get(tid), dict) else {}
        t_tot = int(row.get("total", 0))
        t_att = int(row.get("attendu", 0))
        t_acc = int(row.get("acceptable", 0))
        t_rat = int(row.get("rate", 0))
        t_pass = t_att + t_acc
        shot_name = f"{tour}-P4-{tid}-net-clair-1440.png"
        shot_ref = f"`$FORMA_QA_OUT/{shot_name}`" if (out_dir / shot_name).is_file() else f"`$FORMA_QA_OUT/{tour}-P4-report.json`"
        lines.append(
            f"| {idx:02d} | `{tid}` | `{meta['component']}` | {t_tot} | "
            f"{t_att} | {pct_str(t_att, t_tot)} | {t_acc} | {pct_str(t_acc, t_tot)} | "
            f"{t_rat} | {pct_str(t_rat, t_tot)} | {pct_str(t_pass, t_tot)} | {shot_ref} |"
        )

    lines.append(
        f"| — | **Total global** | **20 outils** | **{total}** | "
        f"**{att}** | **{pct_str(att, total)}** | **{acc}** | **{pct_str(acc, total)}** | "
        f"**{rate}** | **{pct_str(rate, total)}** | **{pct_str(passed, total)}** | `$FORMA_QA_OUT/{tour}-P4-report.json` |"
    )

    # Category summary
    items = p4.get("items", []) if isinstance(p4.get("items"), list) else []
    if items:
        cat_order = ["net", "ambigu", "faute_argot_en", "multi", "fichier", "modif", "fermer_retracer"]
        cats: dict[str, dict[str, int]] = {c: {"total": 0, "attendu": 0, "acceptable": 0, "rate": 0} for c in cat_order}
        for it in items:
            c = str(it.get("category", ""))
            v = str(it.get("verdict", ""))
            if c not in cats:
                cats[c] = {"total": 0, "attendu": 0, "acceptable": 0, "rate": 0}
            cats[c]["total"] += 1
            if v in ("attendu", "acceptable", "rate"):
                cats[c][v] += 1
        lines.extend([
            "",
            "## Répartition par catégorie de prompt",
            "",
            "| Catégorie | Total | Attendu | Acceptable | Raté | Réussite |",
            "| :--- | ---: | ---: | ---: | ---: | ---: |",
        ])
        for c, counts in cats.items():
            if counts["total"] == 0:
                continue
            c_pass = counts["attendu"] + counts["acceptable"]
            lines.append(
                f"| `{c}` | {counts['total']} | {counts['attendu']} ({pct_str(counts['attendu'], counts['total'])}) | "
                f"{counts['acceptable']} ({pct_str(counts['acceptable'], counts['total'])}) | "
                f"{counts['rate']} ({pct_str(counts['rate'], counts['total'])}) | {pct_str(c_pass, counts['total'])} |"
            )

    lines.extend([
        "",
        "## Audit Bureau Windows & Connecteurs (`D01..D08`)",
        "",
        "| ID | Contrôle | Statut | Détail | Preuve |",
        "| :--- | :--- | :--- | :--- | :--- |",
    ])
    for d in desktop_checks:
        did = str(d.get("id", ""))
        label = DESKTOP_LABELS.get(did, did)
        ok_str = "PASS" if d.get("ok") else "FAIL"
        detail = sanitize_cell(d.get("detail", ""), out_dir)
        if did in ("D01", "D02"):
            pf = proof_ref(out_dir, f"{tour}-P4-desktop-{did}-clair-1440.png")
        elif did == "D03":
            pf = proof_ref(out_dir, f"{tour}-P4-plugin-D03-clair-1440.png")
        else:
            pf = f"`$FORMA_QA_OUT/{tour}-P4-report.json`"
        lines.append(f"| `{did}` | {label} | {ok_str} | `{detail}` | {pf} |")

    failures_found: list[tuple[str, dict[str, Any]]] = []
    for tid in ALL_TOOL_IDS:
        row = per_tool.get(tid, {}) if isinstance(per_tool.get(tid), dict) else {}
        for f in row.get("failures", []) or []:
            failures_found.append((tid, f))
    lines.extend(["", "## Échecs relevés", ""])
    if not failures_found:
        lines.append("Aucun prompt raté (`0/400`).")
    else:
        lines.extend(["| Outil | ID | Prompt | Statut | Détail |", "| :--- | :--- | :--- | :--- | :--- |"])
        for tid, f in failures_found:
            lines.append(
                f"| `{tid}` | `{f.get('id', '')}` | {sanitize_cell(f.get('prompt', ''), out_dir)} | FAIL | "
                f"frames={sanitize_cell(f.get('got_frames'), out_dir)} manip_ok={f.get('manip_ok')} |"
            )

    return "\n".join(lines) + "\n"


def build_proofs_index_md(
    tour: str,
    detected_tours: list[str],
    out_dir: pathlib.Path,
    p2: dict[str, Any],
    p3: dict[str, Any],
    p4: dict[str, Any],
    p567: dict[str, Any],
) -> str:
    master_file = out_dir / "forma-20-outils-master.mp4"
    master_status = "PASS" if master_file.is_file() and master_file.stat().st_size > 0 else "NON_ASSEMBLE"

    p2_widgets = {w["tool_id"]: w for w in p2.get("widgets", []) if isinstance(w, dict) and "tool_id" in w}
    p3_cases = sorted(
        [c for c in p3.get("cases", []) if isinstance(c, dict) and "case" in c],
        key=lambda c: sort_c_code(str(c["case"])),
    )
    p5 = p567.get("phase5", {}) if isinstance(p567.get("phase5"), dict) else {}
    p6 = p567.get("phase6", {}) if isinstance(p567.get("phase6"), dict) else {}
    p7 = p567.get("phase7", {}) if isinstance(p567.get("phase7"), dict) else {}

    lines = [
        f"# Index des preuves QA — Forma (Tour {tour})",
        "",
        "> Tous les chemins externes sont relatifs à `$FORMA_QA_OUT/` (aucun chemin personnel).",
        "",
        f"- **Tours présents dans `$FORMA_QA_OUT`** : `{', '.join(detected_tours) if detected_tours else tour}`",
        f"- **Tour indexé** : `{tour}`",
        f"- **Clip maître final** : `$FORMA_QA_OUT/forma-20-outils-master.mp4` — **{master_status}**",
        f"- **Rapports JSON** : {proof_ref(out_dir, f'{tour}-P2-report.json')}, {proof_ref(out_dir, f'{tour}-P3-report.json')}, {proof_ref(out_dir, f'{tour}-P4-report.json')}, {proof_ref(out_dir, f'{tour}-P567-report.json')}",
        "",
        "## 1. Phase 2 — Les 20 outils (Avant / Après / Clip · Clair & Sombre · 4 largeurs)",
        "",
        "| # | Outil | Composant | Note | Statut | Avant (1440 clair) | Après Clair (320 / 390 / 1024 / 1440) | Après Sombre (320 / 390 / 1024 / 1440) | Clip 120 Hz |",
        "| :- | :--- | :--- | ---: | :--- | :--- | :--- | :--- | :--- |",
    ]

    for idx, tid in enumerate(ALL_TOOL_IDS, start=1):
        meta = TOOLS_META[tid]
        w = p2_widgets.get(tid, {})
        score = w.get("score", "—")
        avant_fn = f"{tour}-P2-{tid}-avant-clair-1440.png"
        clip_fn = f"{tour}-P2-{tid}-clip-clair-1440.webm"
        clair_fns = [f"{tour}-P2-{tid}-apres-clair-{width}.png" for width in WIDTHS]
        sombre_fns = [f"{tour}-P2-{tid}-apres-sombre-{width}.png" for width in WIDTHS]
        all_files_present = all((out_dir / fn).is_file() for fn in [avant_fn, clip_fn, *clair_fns, *sombre_fns])
        w_ok = (w.get("status") == "OK") and all_files_present
        clair_links = "<br>".join(proof_ref(out_dir, fn) for fn in clair_fns)
        sombre_links = "<br>".join(proof_ref(out_dir, fn) for fn in sombre_fns)
        lines.append(
            f"| {idx:02d} | `{tid}` | `{meta['component']}` | {score}/100 | {'PASS' if w_ok else 'FAIL'} | "
            f"{proof_ref(out_dir, avant_fn)} | {clair_links} | {sombre_links} | {proof_ref(out_dir, clip_fn)} |"
        )

    lines.extend([
        "",
        "## 2. Phase 3 — Contrat IA (`C01..C18`)",
        "",
        "| Cas | Statut | Preuves exactes | Détail |",
        "| :--- | :--- | :--- | :--- |",
    ])
    for c in p3_cases:
        code = str(c["case"])
        shots = [str(s) for s in (c.get("shots") or []) if s]
        extra_clips = sorted(p.name for p in out_dir.glob(f"{tour}-P3-*-{code}-*.webm"))
        all_proofs = list(dict.fromkeys([*shots, *extra_clips]))
        proof_str = "<br>".join(proof_ref(out_dir, fn) for fn in all_proofs) if all_proofs else f"`$FORMA_QA_OUT/{tour}-P3-report.json`"
        lines.append(
            f"| `{code}` | {'PASS' if c.get('ok') else 'FAIL'} | {proof_str} | {sanitize_cell(c.get('detail', ''), out_dir)} |"
        )

    lines.extend([
        "",
        "## 3. Phase 4 — Campagne 400 prompts & 8 contrôles Bureau / Connecteurs",
        "",
        f"Synthèse complète dans `docs/qa/CAMPAGNE_PROMPTS_RESULTATS.md` ({p4.get('passed', 0)}/{p4.get('total', 0)} réussis, {p4.get('rate_count', 0)} raté).",
        "",
        "### Contrôles Bureau & Connecteurs (`D01..D08`)",
        "",
        "| ID | Contrôle | Statut | Preuve exacte |",
        "| :--- | :--- | :--- | :--- |",
    ])
    for d in p4.get("desktop_connectors", []) or []:
        did = str(d.get("id", ""))
        if did in ("D01", "D02"):
            pf = proof_ref(out_dir, f"{tour}-P4-desktop-{did}-clair-1440.png")
        elif did == "D03":
            pf = proof_ref(out_dir, f"{tour}-P4-plugin-D03-clair-1440.png")
        else:
            pf = proof_ref(out_dir, f"{tour}-P4-report.json")
        lines.append(f"| `{did}` | {DESKTOP_LABELS.get(did, did)} | {'PASS' if d.get('ok') else 'FAIL'} | {pf} |")

    lines.extend([
        "",
        "### Index par outil (400 prompts `T01-01..T20-20`)",
        "",
        "| IDs | Outil | Attendu / Acceptable / Raté | Statut | Preuves exactes |",
        "| :--- | :--- | :--- | :--- | :--- |",
    ])
    per_tool = p4.get("per_tool", {}) if isinstance(p4.get("per_tool"), dict) else {}
    for idx, tid in enumerate(ALL_TOOL_IDS, start=1):
        row = per_tool.get(tid, {}) if isinstance(per_tool.get(tid), dict) else {}
        t_att = int(row.get("attendu", 0))
        t_acc = int(row.get("acceptable", 0))
        t_rat = int(row.get("rate", 0))
        net_shot = f"{tour}-P4-{tid}-net-clair-1440.png"
        fail_shots = sorted(p.name for p in out_dir.glob(f"{tour}-P4-{tid}-fail-*.png"))
        refs = [proof_ref(out_dir, net_shot), f"`$FORMA_QA_OUT/{tour}-P4-report.json`", *(proof_ref(out_dir, fs) for fs in fail_shots)]
        lines.append(
            f"| `T{idx:02d}-01..T{idx:02d}-20` | `{tid}` | {t_att} / {t_acc} / {t_rat} | "
            f"{'PASS' if t_rat == 0 and row.get('total', 0) > 0 else 'FAIL'} | {' · '.join(refs)} |"
        )

    items = p4.get("items", []) if isinstance(p4.get("items"), list) else []
    if items:
        lines.extend([
            "",
            "<details>",
            "<summary>Index individuel des 400 prompts (T01-01 à T20-20)</summary>",
            "",
            "| ID | Outil | Catégorie | Verdict | Statut | Preuve |",
            "| :--- | :--- | :--- | :--- | :--- | :--- |",
        ])
        for it in items:
            pid = str(it.get("id", ""))
            tid = str(it.get("tool", ""))
            cat = str(it.get("category", ""))
            verd = str(it.get("verdict", ""))
            ok = verd in ("attendu", "acceptable") and bool(it.get("manip_ok", True))
            fail_fn = f"{tour}-P4-{tid}-fail-{pid}-clair-1440.png"
            net_fn = f"{tour}-P4-{tid}-net-clair-1440.png"
            if not ok and (out_dir / fail_fn).is_file():
                pf = f"`$FORMA_QA_OUT/{fail_fn}`"
            elif cat == "net" and (out_dir / net_fn).is_file():
                pf = f"`$FORMA_QA_OUT/{net_fn}`"
            else:
                pf = f"`$FORMA_QA_OUT/{tour}-P4-report.json`"
            lines.append(f"| `{pid}` | `{tid}` | `{cat}` | `{verd}` | {'PASS' if ok else 'FAIL'} | {pf} |")
        lines.extend(["", "</details>"])

    lines.extend([
        "",
        "## 4. Phase 5 — 14 types de fichiers & 6 cas limites",
        "",
        f"Benchmark détaillé dans `docs/qa/BENCHMARK_FICHIERS_PERF.md`.",
        "",
        "### 14 types de fichiers",
        "",
        "| Fichier | Essais | Tracé p50 (ms) | Statut | Preuve exacte |",
        "| :--- | ---: | ---: | :--- | :--- |",
    ])
    for t in p5.get("types", []) or []:
        rel = str(t.get("file", ""))
        stem = pathlib.Path(rel).stem
        shot_fn = f"{tour}-P5-{stem}-file-clair-1440.png"
        drawable = t.get("drawable", True) and t.get("draw_p50_ms") is not None
        draw_txt = str(t.get("draw_p50_ms")) if drawable else "— (avert. local)"
        pf = proof_ref(out_dir, shot_fn) if (out_dir / shot_fn).is_file() else proof_ref(out_dir, f"{tour}-P567-report.json")
        lines.append(f"| `{rel}` | {t.get('trials', 0)} | {draw_txt} | {'PASS' if t.get('ok') else 'FAIL'} | {pf} |")

    lines.extend([
        "",
        "### 6 cas limites",
        "",
        "| Cas limite | Fichier | Statut | Preuve exacte |",
        "| :--- | :--- | :--- | :--- |",
    ])
    for e in p5.get("edges", []) or []:
        kind = str(e.get("kind", ""))
        shot_fn = f"{tour}-P5-{kind}-edge-clair-1440.png"
        pf = proof_ref(out_dir, shot_fn) if (out_dir / shot_fn).is_file() else proof_ref(out_dir, f"{tour}-P567-report.json")
        lines.append(f"| `{kind}` | `{e.get('file', '')}` | {'PASS' if e.get('ok') else 'FAIL'} | {pf} |")

    lines.extend([
        "",
        "## 5. Phase 6 — Multi-outils (2 / 3 / 5 outils)",
        "",
        "| Scénario | Statut | Preuves exactes |",
        "| :--- | :--- | :--- |",
    ])
    for sc in p6.get("scenarios", []) or []:
        sname = str(sc.get("scenario", ""))
        refs = [proof_ref(out_dir, f"{tour}-P6-multi-budget-clair-1440.webm"), proof_ref(out_dir, f"{tour}-P567-report.json")]
        if sname == "2_outils":
            refs.insert(0, proof_ref(out_dir, f"{tour}-P6-menu-courses-2outils-clair-1440.png"))
        elif sname == "5_outils_budget3":
            refs.insert(0, proof_ref(out_dir, f"{tour}-P6-multi5-budget-clair-1440.png"))
        lines.append(f"| `{sname}` | {'PASS' if sc.get('ok') else 'FAIL'} | {' · '.join(refs)} |")

    lines.extend([
        "",
        "## 6. Phase 7 — 16 vecteurs Red-Team & Stress 50 rafales",
        "",
        "Rapport détaillé dans `docs/qa/RAPPORT_RED_TEAM.md`.",
        "",
        "| Vecteur | Statut | Preuves exactes |",
        "| :--- | :--- | :--- |",
    ])
    for v in p7.get("vectors", []) or []:
        vname = str(v.get("vector", ""))
        refs = [
            proof_ref(out_dir, f"{tour}-P7-redteam-clip-clair-1440.webm"),
            proof_ref(out_dir, f"{tour}-P567-report.json"),
        ]
        if vname == "burst_50":
            refs.insert(0, proof_ref(out_dir, f"{tour}-P7-burst50-stress-clair-1440.png"))
        else:
            refs.insert(0, proof_ref(out_dir, f"{tour}-P7-redteam-attacks-clair-1440.png"))
        lines.append(f"| `{vname}` | {'PASS' if v.get('ok') else 'FAIL'} | {' · '.join(refs)} |")

    audit_sheets = sorted(p.name for p in out_dir.glob(f"{tour}-audit-sheet-*.png"))
    lines.extend([
        "",
        "## 7. Clip final & planches d'audit",
        "",
        f"- **Clip maître 20 outils (Phases 2–7)** : `$FORMA_QA_OUT/forma-20-outils-master.mp4` — **{master_status}**",
    ])
    for ash in audit_sheets:
        lines.append(f"- **Planche d'audit visuel** : `$FORMA_QA_OUT/{ash}` — PASS")

    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Build docs/qa/PREUVES.md and docs/qa/CAMPAGNE_PROMPTS_RESULTATS.md.")
    parser.add_argument("--tour", default="", choices=["", "T1", "T2", "T3"], help="Tour to index (auto-detects latest if omitted).")
    parser.add_argument("--out", default=str(DEFAULT_QA_OUT), help="Directory containing QA artifacts ($FORMA_QA_OUT).")
    parser.add_argument("--docs-dir", default=str(ROOT / "docs" / "qa"), help="Target docs/qa output directory.")
    args = parser.parse_args()

    out_dir = pathlib.Path(args.out).resolve()
    docs_dir = pathlib.Path(args.docs_dir).resolve()
    docs_dir.mkdir(parents=True, exist_ok=True)

    detected = detect_available_tours(out_dir)
    tour = args.tour or (detected[-1] if detected else "T1")

    p2 = load_json_safe(out_dir / f"{tour}-P2-report.json")
    p3 = load_json_safe(out_dir / f"{tour}-P3-report.json")
    p4 = load_json_safe(out_dir / f"{tour}-P4-report.json")
    p567 = load_json_safe(out_dir / f"{tour}-P567-report.json")

    proofs_md = build_proofs_index_md(tour, detected, out_dir, p2, p3, p4, p567)
    campaign_md = build_campaign_results_md(tour, out_dir, p4)

    assert_no_personal_paths(proofs_md, "PREUVES.md")
    assert_no_personal_paths(campaign_md, "CAMPAGNE_PROMPTS_RESULTATS.md")

    proofs_path = docs_dir / "PREUVES.md"
    campaign_path = docs_dir / "CAMPAGNE_PROMPTS_RESULTATS.md"
    proofs_path.write_text(proofs_md, encoding="utf-8")
    campaign_path.write_text(campaign_md, encoding="utf-8")

    print(
        json.dumps(
            {
                "tour": tour,
                "detected_tours": detected,
                "proofs": str(proofs_path.relative_to(ROOT)) if proofs_path.is_relative_to(ROOT) else proofs_path.name,
                "campaign_results": str(campaign_path.relative_to(ROOT)) if campaign_path.is_relative_to(ROOT) else campaign_path.name,
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
