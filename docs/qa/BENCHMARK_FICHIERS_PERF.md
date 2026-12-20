# Benchmark fichiers & performance — Tour T3

> **Historical QA snapshot (T3).** Results describe that earlier test campaign, not a fresh validation of the current TRAIT release or live AI provider. Referenced local artifacts are not necessarily included in this repository. Re-run the current test suite to establish current results.

Protocole : 10 essais réels par type sans `reduced=1` (5 à froid via chargement complet + 5 à chaud via `reset()`), médiane (p50) et p90.

| Fichier | Essais | OK | TTFS froid p50 (ms) | TTFS chaud p50 (ms) | TTFS p50 (ms) | TTFS p90 (ms) | Tracé p50 (ms) | Tracé p90 (ms) | Interactif p50 (ms) | Interactif p90 (ms) |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `types/sample-text.pdf` | 10 | PASS | 391.4 | 66.1 | 227.4 | 392.7 | 2236.5 | 2242.3 | 2540.9 | 2715.2 |
| `types/sample-scanned.pdf` | 10 | PASS | 73.8 | 62.6 | 66.9 | 76.3 | — (avert. local) | — | 67.7 | 77.5 |
| `types/sample-photo.png` | 10 | PASS | 410.6 | 85.3 | 249.1 | 414.9 | 2852.0 | 2859.7 | 3332.0 | 3423.1 |
| `types/sample-photo.jpg` | 10 | PASS | 417.3 | 76.8 | 238.1 | 419.6 | 2853.5 | 2860.1 | 3332.3 | 3426.7 |
| `types/sample-photo.webp` | 10 | PASS | 409.4 | 86.4 | 244.6 | 412.6 | 2851.5 | 2861.3 | 3249.6 | 3452.6 |
| `types/sample-photo.heic` | 10 | PASS | 72.8 | 64.3 | 64.9 | 74.6 | — (avert. local) | — | 65.6 | 75.4 |
| `types/sample-fr.csv` | 10 | PASS | 394.0 | 64.8 | 228.6 | 395.9 | 2626.0 | 2629.2 | 3062.0 | 3228.8 |
| `types/sample-budget.xlsx` | 10 | PASS | 415.7 | 87.0 | 254.6 | 424.0 | 2852.5 | 2860.1 | 3249.3 | 3422.9 |
| `types/sample-note.docx` | 10 | PASS | 390.0 | 64.4 | 222.0 | 392.7 | 2283.5 | 2293.0 | 2538.9 | 2708.7 |
| `types/sample-notes.txt` | 10 | PASS | 390.3 | 56.9 | 227.1 | 397.9 | 2238.0 | 2243.2 | 2551.3 | 2721.4 |
| `types/sample-plan.md` | 10 | PASS | 387.7 | 63.2 | 219.6 | 393.4 | 2285.5 | 2292.2 | 2543.0 | 2715.3 |
| `types/sample-data.json` | 10 | PASS | 404.5 | 73.4 | 243.3 | 411.6 | 2852.5 | 2862.3 | 3329.9 | 3415.3 |
| `types/sample-cal.ics` | 10 | PASS | 433.6 | 104.1 | 268.4 | 438.6 | 2474.0 | 2478.2 | 3093.1 | 3266.2 |
| `types/sample-archive.zip` | 10 | PASS | 76.2 | 65.2 | 65.3 | 79.8 | — (avert. local) | — | 66.0 | 80.8 |

## Cas limites (Edge cases)

| Type | Fichier | Statut | Réponse | Détail |
| :--- | :--- | :--- | :--- | :--- |
| `empty` | `edge/vide.txt` | PASS | Ce fichier est vide. | `empty` |
| `corrupted` | `edge/corrompu.pdf` | PASS | Impossible de lire ce fichier localement. | `corrupted` |
| `too_large` | `edge/gros-50mo.bin` | PASS | Fichier trop volumineux pour lecture directe. | `too_large` |
| `unicode_filename` | `edge/Été_à_Paris 🥐 2026.txt` | PASS | Demande non reconnue comme outil du quotidien. | `ok` |
| `mime_mismatch` | `edge/faux-rapport.pdf` | PASS | Impossible de lire ce fichier localement. | `mismatch` |
| `no_text_image` | `edge/image-sans-texte.png` | PASS | Demande non reconnue comme outil du quotidien. | `Aucun texte détecté dans cette image / ce PDF scanné.` |
