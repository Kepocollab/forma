# Résultats Campagne 400 Prompts & Connecteurs — Tour T3

> **Historical QA snapshot (T3).** Results describe that earlier test campaign, not a fresh validation of the current TRAIT release or live AI provider. Referenced local artifacts are not necessarily included in this repository. Re-run the current test suite to establish current results.

> Source : `$FORMA_QA_OUT/T3-P4-report.json` · Spécification : `docs/qa/CAMPAGNE_PROMPTS_SPEC.md`

## Synthèse globale

| Indicateur | Valeur | Taux | Statut |
| :--- | ---: | ---: | :--- |
| Prompts exécutés | 400 | 100.0% | PASS |
| **Attendu** | **365** | **91.2%** | PASS |
| **Acceptable** | **35** | **8.8%** | PASS |
| **Raté** | **0** | **0.0%** | PASS |
| **Réussite globale (Attendu + Acceptable)** | **400/400** | **100.0%** | PASS |
| Audit Bureau & Connecteurs (`D01..D08`) | 8/8 | 100.0% | PASS |
| Erreurs runtime (`pageerror` / `console.error`) | 0 / 1 | — | WARN |

## Résultats par outil (20 outils × 20 prompts = 400)

| # | Outil | Composant | Total | Attendu | % Attendu | Acceptable | % Acceptable | Raté | % Raté | Réussite | Preuve |
| :- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| 01 | `minuteur` | `KitchenTimer` | 20 | 19 | 95.0% | 1 | 5.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-minuteur-net-clair-1440.png` |
| 02 | `routine` | `MorningRoutine` | 20 | 20 | 100.0% | 0 | 0.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-routine-net-clair-1440.png` |
| 03 | `partir` | `LeaveWhen` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-partir-net-clair-1440.png` |
| 04 | `sommeil` | `SleepCycles` | 20 | 19 | 95.0% | 1 | 5.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-sommeil-net-clair-1440.png` |
| 05 | `rebours` | `CountdownBlock` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-rebours-net-clair-1440.png` |
| 06 | `enveloppes` | `WeeklyEnvelopes` | 20 | 19 | 95.0% | 1 | 5.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-enveloppes-net-clair-1440.png` |
| 07 | `addition` | `BillSplit` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-addition-net-clair-1440.png` |
| 08 | `abonnements` | `SubDial` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-abonnements-net-clair-1440.png` |
| 09 | `tirelire` | `SavingsJar` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-tirelire-net-clair-1440.png` |
| 10 | `kilo` | `UnitPriceScale` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-kilo-net-clair-1440.png` |
| 11 | `courses` | `ShoppingList` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-courses-net-clair-1440.png` |
| 12 | `menu` | `WeeklyMenu` | 20 | 19 | 95.0% | 1 | 5.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-menu-net-clair-1440.png` |
| 13 | `recette` | `RecipeCard` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-recette-net-clair-1440.png` |
| 14 | `corvees` | `ChoreWheel` | 20 | 17 | 85.0% | 3 | 15.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-corvees-net-clair-1440.png` |
| 15 | `prets` | `LoanTags` | 20 | 17 | 85.0% | 3 | 15.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-prets-net-clair-1440.png` |
| 16 | `pilulier` | `PillBox` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-pilulier-net-clair-1440.png` |
| 17 | `eau` | `WaterGlass` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-eau-net-clair-1440.png` |
| 18 | `habitudes` | `HabitGrid` | 20 | 19 | 95.0% | 1 | 5.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-habitudes-net-clair-1440.png` |
| 19 | `arrosage` | `PlantWatering` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-arrosage-net-clair-1440.png` |
| 20 | `frigo` | `FridgeMagnets` | 20 | 18 | 90.0% | 2 | 10.0% | 0 | 0.0% | 100.0% | `$FORMA_QA_OUT/T3-P4-frigo-net-clair-1440.png` |
| — | **Total global** | **20 outils** | **400** | **365** | **91.2%** | **35** | **8.8%** | **0** | **0.0%** | **100.0%** | `$FORMA_QA_OUT/T3-P4-report.json` |

## Répartition par catégorie de prompt

| Catégorie | Total | Attendu | Acceptable | Raté | Réussite |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `net` | 100 | 100 (100.0%) | 0 (0.0%) | 0 (0.0%) | 100.0% |
| `ambigu` | 100 | 65 (65.0%) | 35 (35.0%) | 0 (0.0%) | 100.0% |
| `faute_argot_en` | 60 | 60 (100.0%) | 0 (0.0%) | 0 (0.0%) | 100.0% |
| `multi` | 40 | 40 (100.0%) | 0 (0.0%) | 0 (0.0%) | 100.0% |
| `fichier` | 40 | 40 (100.0%) | 0 (0.0%) | 0 (0.0%) | 100.0% |
| `modif` | 40 | 40 (100.0%) | 0 (0.0%) | 0 (0.0%) | 100.0% |
| `fermer_retracer` | 20 | 20 (100.0%) | 0 (0.0%) | 0 (0.0%) | 100.0% |

## Audit Bureau Windows & Connecteurs (`D01..D08`)

| ID | Contrôle | Statut | Détail | Preuve |
| :--- | :--- | :--- | :--- | :--- |
| `D01` | Bureau Windows — dossier synthétique `Forma-QA` (4 fichiers attendus) | PASS | `icon=True, files4=True` | `$FORMA_QA_OUT/T3-P4-desktop-D01-clair-1440.png` |
| `D02` | Compagnon Bureau — lecture `Forma-QA/Courses_Semaine.txt` → `ShoppingList` | PASS | `courses_from_FormaQA=True` | `$FORMA_QA_OUT/T3-P4-desktop-D02-clair-1440.png` |
| `D03` | Connecteur Gmail déconnecté → `OutilPluginPrompt` (« Connecter Gmail ») | PASS | `status=plugin, card='Gmail\n\nConnecte Gmail pour utiliser ces données ici.\n\nConnecter Gmail'` | `$FORMA_QA_OUT/T3-P4-plugin-D03-clair-1440.png` |
| `D04` | Connecteur Google Drive déconnecté → `OutilPluginPrompt` (« Connecter Google Drive ») | PASS | `status=plugin, card='Google Drive\n\nConnecte Google Drive pour utiliser ces données ici.\n\nConnecter Google Drive'` | `$FORMA_QA_OUT/T3-P4-report.json` |
| `D05` | Connecteur Google Calendar déconnecté → `OutilPluginPrompt` (« Connecter Google Calendar ») | PASS | `status=plugin, card='Google Calendar\n\nConnecte Google Calendar pour utiliser ces données ici.\n\nConnecter Google Calendar'` | `$FORMA_QA_OUT/T3-P4-report.json` |
| `D06` | Connecteur GitHub déconnecté → `OutilPluginPrompt` (« Connecter GitHub ») | PASS | `status=plugin, card='GitHub\n\nConnecte GitHub pour utiliser ces données ici.\n\nConnecter GitHub'` | `$FORMA_QA_OUT/T3-P4-report.json` |
| `D07` | Connecteur Git déconnecté → `OutilPluginPrompt` (« Connecter Git ») | PASS | `status=plugin, card='Git\n\nConnecte Git pour utiliser ces données ici.\n\nConnecter Git'` | `$FORMA_QA_OUT/T3-P4-report.json` |
| `D08` | Connexion Gmail puis ré-exécution débloquée | PASS | `connected_flow_unblocked=True` | `$FORMA_QA_OUT/T3-P4-report.json` |

## Échecs relevés

Aucun prompt raté (`0/400`).
