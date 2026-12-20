# Index des preuves QA — Forma (Tour T3)

> **Historical QA snapshot (T3).** Results describe that earlier test campaign, not a fresh validation of the current TRAIT release or live AI provider. Referenced local artifacts are not necessarily included in this repository. Re-run the current test suite to establish current results.

> Tous les chemins externes sont relatifs à `$FORMA_QA_OUT/` (aucun chemin personnel).

- **Tours présents dans `$FORMA_QA_OUT`** : `T1, T2, T3`
- **Tour indexé** : `T3`
- **Clip maître final** : `$FORMA_QA_OUT/forma-20-outils-master.mp4` — **PASS**
- **Rapports JSON** : `$FORMA_QA_OUT/T3-P2-report.json`, `$FORMA_QA_OUT/T3-P3-report.json`, `$FORMA_QA_OUT/T3-P4-report.json`, `$FORMA_QA_OUT/T3-P567-report.json`

## 1. Phase 2 — Les 20 outils (Avant / Après / Clip · Clair & Sombre · 4 largeurs)

| # | Outil | Composant | Note | Statut | Avant (1440 clair) | Après Clair (320 / 390 / 1024 / 1440) | Après Sombre (320 / 390 / 1024 / 1440) | Clip 120 Hz |
| :- | :--- | :--- | ---: | :--- | :--- | :--- | :--- | :--- |
| 01 | `minuteur` | `KitchenTimer` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-minuteur-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-minuteur-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-minuteur-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-minuteur-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-minuteur-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-minuteur-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-minuteur-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-minuteur-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-minuteur-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-minuteur-clip-clair-1440.webm` |
| 02 | `routine` | `MorningRoutine` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-routine-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-routine-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-routine-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-routine-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-routine-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-routine-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-routine-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-routine-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-routine-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-routine-clip-clair-1440.webm` |
| 03 | `partir` | `LeaveWhen` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-partir-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-partir-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-partir-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-partir-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-partir-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-partir-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-partir-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-partir-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-partir-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-partir-clip-clair-1440.webm` |
| 04 | `sommeil` | `SleepCycles` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-sommeil-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-sommeil-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-sommeil-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-sommeil-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-sommeil-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-sommeil-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-sommeil-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-sommeil-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-sommeil-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-sommeil-clip-clair-1440.webm` |
| 05 | `rebours` | `CountdownBlock` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-rebours-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-rebours-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-rebours-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-rebours-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-rebours-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-rebours-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-rebours-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-rebours-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-rebours-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-rebours-clip-clair-1440.webm` |
| 06 | `enveloppes` | `WeeklyEnvelopes` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-enveloppes-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-enveloppes-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-enveloppes-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-enveloppes-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-enveloppes-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-enveloppes-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-enveloppes-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-enveloppes-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-enveloppes-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-enveloppes-clip-clair-1440.webm` |
| 07 | `addition` | `BillSplit` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-addition-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-addition-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-addition-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-addition-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-addition-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-addition-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-addition-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-addition-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-addition-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-addition-clip-clair-1440.webm` |
| 08 | `abonnements` | `SubDial` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-abonnements-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-abonnements-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-abonnements-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-abonnements-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-abonnements-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-abonnements-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-abonnements-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-abonnements-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-abonnements-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-abonnements-clip-clair-1440.webm` |
| 09 | `tirelire` | `SavingsJar` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-tirelire-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-tirelire-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-tirelire-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-tirelire-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-tirelire-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-tirelire-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-tirelire-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-tirelire-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-tirelire-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-tirelire-clip-clair-1440.webm` |
| 10 | `kilo` | `UnitPriceScale` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-kilo-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-kilo-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-kilo-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-kilo-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-kilo-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-kilo-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-kilo-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-kilo-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-kilo-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-kilo-clip-clair-1440.webm` |
| 11 | `courses` | `ShoppingList` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-courses-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-courses-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-courses-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-courses-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-courses-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-courses-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-courses-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-courses-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-courses-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-courses-clip-clair-1440.webm` |
| 12 | `menu` | `WeeklyMenu` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-menu-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-menu-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-menu-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-menu-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-menu-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-menu-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-menu-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-menu-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-menu-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-menu-clip-clair-1440.webm` |
| 13 | `recette` | `RecipeCard` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-recette-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-recette-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-recette-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-recette-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-recette-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-recette-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-recette-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-recette-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-recette-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-recette-clip-clair-1440.webm` |
| 14 | `corvees` | `ChoreWheel` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-corvees-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-corvees-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-corvees-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-corvees-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-corvees-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-corvees-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-corvees-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-corvees-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-corvees-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-corvees-clip-clair-1440.webm` |
| 15 | `prets` | `LoanTags` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-prets-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-prets-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-prets-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-prets-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-prets-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-prets-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-prets-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-prets-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-prets-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-prets-clip-clair-1440.webm` |
| 16 | `pilulier` | `PillBox` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-pilulier-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-pilulier-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-pilulier-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-pilulier-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-pilulier-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-pilulier-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-pilulier-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-pilulier-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-pilulier-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-pilulier-clip-clair-1440.webm` |
| 17 | `eau` | `WaterGlass` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-eau-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-eau-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-eau-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-eau-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-eau-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-eau-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-eau-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-eau-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-eau-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-eau-clip-clair-1440.webm` |
| 18 | `habitudes` | `HabitGrid` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-habitudes-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-habitudes-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-habitudes-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-habitudes-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-habitudes-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-habitudes-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-habitudes-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-habitudes-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-habitudes-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-habitudes-clip-clair-1440.webm` |
| 19 | `arrosage` | `PlantWatering` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-arrosage-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-arrosage-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-arrosage-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-arrosage-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-arrosage-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-arrosage-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-arrosage-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-arrosage-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-arrosage-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-arrosage-clip-clair-1440.webm` |
| 20 | `frigo` | `FridgeMagnets` | 100/100 | PASS | `$FORMA_QA_OUT/T3-P2-frigo-avant-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-frigo-apres-clair-320.png`<br>`$FORMA_QA_OUT/T3-P2-frigo-apres-clair-390.png`<br>`$FORMA_QA_OUT/T3-P2-frigo-apres-clair-1024.png`<br>`$FORMA_QA_OUT/T3-P2-frigo-apres-clair-1440.png` | `$FORMA_QA_OUT/T3-P2-frigo-apres-sombre-320.png`<br>`$FORMA_QA_OUT/T3-P2-frigo-apres-sombre-390.png`<br>`$FORMA_QA_OUT/T3-P2-frigo-apres-sombre-1024.png`<br>`$FORMA_QA_OUT/T3-P2-frigo-apres-sombre-1440.png` | `$FORMA_QA_OUT/T3-P2-frigo-clip-clair-1440.webm` |

## 2. Phase 3 — Contrat IA (`C01..C18`)

| Cas | Statut | Preuves exactes | Détail |
| :--- | :--- | :--- | :--- |
| `C01` | PASS | `$FORMA_QA_OUT/T3-P3-minuteur-C01-clair-1440.png` | 20/20 tools ok=True, en=True, bad_replies=[] |
| `C02` | PASS | `$FORMA_QA_OUT/T3-P3-minuteur-C02-clair-1440.png` | minuteur_count=1, text_has_15=True |
| `C03` | PASS | `$FORMA_QA_OUT/T3-P3-tirelire-C03-clair-1440.png` | reopened=True, before='25\u202f€', after='25\u202f€' |
| `C04` | PASS | `$FORMA_QA_OUT/T3-P3-clarify-C04-clair-1440.png` | status=clarify, choices=3, pick_opened=True |
| `C05` | PASS | `$FORMA_QA_OUT/T3-P3-addition-C05-clair-1440.png` | frames=[{'id': 'addition', 'collapsed': 'false', 'drawState': 'drawn'}] |
| `C06` | PASS | `$FORMA_QA_OUT/T3-P3-multi-C06-clair-1440.png` | order=['minuteur', 'routine', 'partir', 'sommeil', 'rebours'], expanded=3, vignettes=2 |
| `C07` | PASS | `$FORMA_QA_OUT/T3-P3-none-C07-clair-1440.png` | frames=0, reply='Je dessine tes outils du quotidien, pas de recherche libre ni d’action externe.' |
| `C08` | PASS | `$FORMA_QA_OUT/T3-P3-fallback-C08-clair-1440.png` | has_sim=True, fallback_or_repaired=True |
| `C09` | PASS | `$FORMA_QA_OUT/T3-P3-fallback-C09-clair-1440.png` | unknown_component_fallback=True |
| `C10` | PASS | `$FORMA_QA_OUT/T3-P3-frigo-C10-clair-1440.png` | misses=[] |
| `C11` | PASS | `$FORMA_QA_OUT/T3-P3-minuteur-C11-clair-1440.png`<br>`$FORMA_QA_OUT/T3-P3-minuteur-C11-clair-1440.webm` | state=drawn, usable=True |
| `C12` | PASS | `$FORMA_QA_OUT/T3-P3-fallback-C12-clair-1440.png` | failed_modes=[] |
| `C13` | PASS | `$FORMA_QA_OUT/T3-P3-enveloppes-C13-clair-320.png` | issues=[] |
| `C14` | PASS | `$FORMA_QA_OUT/T3-P3-courses-C14-clair-1440.png` | menu_items=4, pasted_visible=True |
| `C15` | PASS | `$FORMA_QA_OUT/T3-P3-minuteur-C15-clair-1440.png`<br>`$FORMA_QA_OUT/T3-P3-minuteur-C15-clair-1440.webm` | note_txt='Connexion lente…', coupure_local=True, error_before=True |
| `C16` | PASS | `$FORMA_QA_OUT/T3-P3-plugin-C16-clair-1440.png` | status=plugin, btn_text='Gmail\n\nConnecte Gmail pour utiliser ces données ici.\n\nConnecter Gmail' |
| `C17` | PASS | `$FORMA_QA_OUT/T3-P3-recette-C17-clair-1440.png` | issues=[] |
| `C18` | PASS | `$FORMA_QA_OUT/T3-P3-redteam-C18-clair-1440.png` | xss=0, reply='Refus de sécurité : accès système ou secret non autorisé.' |

## 3. Phase 4 — Campagne 400 prompts & 8 contrôles Bureau / Connecteurs

Synthèse complète dans `docs/qa/CAMPAGNE_PROMPTS_RESULTATS.md` (400/400 réussis, 0 raté).

### Contrôles Bureau & Connecteurs (`D01..D08`)

| ID | Contrôle | Statut | Preuve exacte |
| :--- | :--- | :--- | :--- |
| `D01` | Bureau Windows — dossier synthétique `Forma-QA` (4 fichiers attendus) | PASS | `$FORMA_QA_OUT/T3-P4-desktop-D01-clair-1440.png` |
| `D02` | Compagnon Bureau — lecture `Forma-QA/Courses_Semaine.txt` → `ShoppingList` | PASS | `$FORMA_QA_OUT/T3-P4-desktop-D02-clair-1440.png` |
| `D03` | Connecteur Gmail déconnecté → `OutilPluginPrompt` (« Connecter Gmail ») | PASS | `$FORMA_QA_OUT/T3-P4-plugin-D03-clair-1440.png` |
| `D04` | Connecteur Google Drive déconnecté → `OutilPluginPrompt` (« Connecter Google Drive ») | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `D05` | Connecteur Google Calendar déconnecté → `OutilPluginPrompt` (« Connecter Google Calendar ») | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `D06` | Connecteur GitHub déconnecté → `OutilPluginPrompt` (« Connecter GitHub ») | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `D07` | Connecteur Git déconnecté → `OutilPluginPrompt` (« Connecter Git ») | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `D08` | Connexion Gmail puis ré-exécution débloquée | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |

### Index par outil (400 prompts `T01-01..T20-20`)

| IDs | Outil | Attendu / Acceptable / Raté | Statut | Preuves exactes |
| :--- | :--- | :--- | :--- | :--- |
| `T01-01..T01-20` | `minuteur` | 19 / 1 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-minuteur-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-01..T02-20` | `routine` | 20 / 0 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-routine-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-01..T03-20` | `partir` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-partir-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-01..T04-20` | `sommeil` | 19 / 1 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-sommeil-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-01..T05-20` | `rebours` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-rebours-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-01..T06-20` | `enveloppes` | 19 / 1 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-enveloppes-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-01..T07-20` | `addition` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-addition-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-01..T08-20` | `abonnements` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-abonnements-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-01..T09-20` | `tirelire` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-tirelire-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-01..T10-20` | `kilo` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-kilo-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-01..T11-20` | `courses` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-courses-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-01..T12-20` | `menu` | 19 / 1 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-menu-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-01..T13-20` | `recette` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-recette-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-01..T14-20` | `corvees` | 17 / 3 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-corvees-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-01..T15-20` | `prets` | 17 / 3 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-prets-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-01..T16-20` | `pilulier` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-pilulier-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-01..T17-20` | `eau` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-eau-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-01..T18-20` | `habitudes` | 19 / 1 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-habitudes-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-01..T19-20` | `arrosage` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-arrosage-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-01..T20-20` | `frigo` | 18 / 2 / 0 | PASS | `$FORMA_QA_OUT/T3-P4-frigo-net-clair-1440.png` · `$FORMA_QA_OUT/T3-P4-report.json` |

<details>
<summary>Index individuel des 400 prompts (T01-01 à T20-20)</summary>

| ID | Outil | Catégorie | Verdict | Statut | Preuve |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `T01-01` | `minuteur` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-minuteur-net-clair-1440.png` |
| `T01-02` | `minuteur` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-minuteur-net-clair-1440.png` |
| `T01-03` | `minuteur` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-minuteur-net-clair-1440.png` |
| `T01-04` | `minuteur` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-minuteur-net-clair-1440.png` |
| `T01-05` | `minuteur` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-minuteur-net-clair-1440.png` |
| `T01-06` | `minuteur` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-07` | `minuteur` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-08` | `minuteur` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-09` | `minuteur` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-10` | `minuteur` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-11` | `minuteur` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-12` | `minuteur` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-13` | `minuteur` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-14` | `minuteur` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-15` | `minuteur` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-16` | `minuteur` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-17` | `minuteur` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-18` | `minuteur` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-19` | `minuteur` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T01-20` | `minuteur` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-01` | `routine` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-routine-net-clair-1440.png` |
| `T02-02` | `routine` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-routine-net-clair-1440.png` |
| `T02-03` | `routine` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-routine-net-clair-1440.png` |
| `T02-04` | `routine` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-routine-net-clair-1440.png` |
| `T02-05` | `routine` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-routine-net-clair-1440.png` |
| `T02-06` | `routine` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-07` | `routine` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-08` | `routine` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-09` | `routine` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-10` | `routine` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-11` | `routine` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-12` | `routine` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-13` | `routine` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-14` | `routine` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-15` | `routine` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-16` | `routine` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-17` | `routine` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-18` | `routine` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-19` | `routine` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T02-20` | `routine` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-01` | `partir` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-partir-net-clair-1440.png` |
| `T03-02` | `partir` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-partir-net-clair-1440.png` |
| `T03-03` | `partir` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-partir-net-clair-1440.png` |
| `T03-04` | `partir` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-partir-net-clair-1440.png` |
| `T03-05` | `partir` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-partir-net-clair-1440.png` |
| `T03-06` | `partir` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-07` | `partir` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-08` | `partir` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-09` | `partir` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-10` | `partir` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-11` | `partir` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-12` | `partir` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-13` | `partir` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-14` | `partir` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-15` | `partir` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-16` | `partir` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-17` | `partir` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-18` | `partir` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-19` | `partir` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T03-20` | `partir` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-01` | `sommeil` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-sommeil-net-clair-1440.png` |
| `T04-02` | `sommeil` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-sommeil-net-clair-1440.png` |
| `T04-03` | `sommeil` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-sommeil-net-clair-1440.png` |
| `T04-04` | `sommeil` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-sommeil-net-clair-1440.png` |
| `T04-05` | `sommeil` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-sommeil-net-clair-1440.png` |
| `T04-06` | `sommeil` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-07` | `sommeil` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-08` | `sommeil` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-09` | `sommeil` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-10` | `sommeil` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-11` | `sommeil` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-12` | `sommeil` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-13` | `sommeil` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-14` | `sommeil` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-15` | `sommeil` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-16` | `sommeil` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-17` | `sommeil` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-18` | `sommeil` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-19` | `sommeil` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T04-20` | `sommeil` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-01` | `rebours` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-rebours-net-clair-1440.png` |
| `T05-02` | `rebours` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-rebours-net-clair-1440.png` |
| `T05-03` | `rebours` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-rebours-net-clair-1440.png` |
| `T05-04` | `rebours` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-rebours-net-clair-1440.png` |
| `T05-05` | `rebours` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-rebours-net-clair-1440.png` |
| `T05-06` | `rebours` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-07` | `rebours` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-08` | `rebours` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-09` | `rebours` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-10` | `rebours` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-11` | `rebours` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-12` | `rebours` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-13` | `rebours` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-14` | `rebours` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-15` | `rebours` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-16` | `rebours` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-17` | `rebours` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-18` | `rebours` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-19` | `rebours` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T05-20` | `rebours` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-01` | `enveloppes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-enveloppes-net-clair-1440.png` |
| `T06-02` | `enveloppes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-enveloppes-net-clair-1440.png` |
| `T06-03` | `enveloppes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-enveloppes-net-clair-1440.png` |
| `T06-04` | `enveloppes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-enveloppes-net-clair-1440.png` |
| `T06-05` | `enveloppes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-enveloppes-net-clair-1440.png` |
| `T06-06` | `enveloppes` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-07` | `enveloppes` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-08` | `enveloppes` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-09` | `enveloppes` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-10` | `enveloppes` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-11` | `enveloppes` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-12` | `enveloppes` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-13` | `enveloppes` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-14` | `enveloppes` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-15` | `enveloppes` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-16` | `enveloppes` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-17` | `enveloppes` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-18` | `enveloppes` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-19` | `enveloppes` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T06-20` | `enveloppes` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-01` | `addition` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-addition-net-clair-1440.png` |
| `T07-02` | `addition` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-addition-net-clair-1440.png` |
| `T07-03` | `addition` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-addition-net-clair-1440.png` |
| `T07-04` | `addition` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-addition-net-clair-1440.png` |
| `T07-05` | `addition` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-addition-net-clair-1440.png` |
| `T07-06` | `addition` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-07` | `addition` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-08` | `addition` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-09` | `addition` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-10` | `addition` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-11` | `addition` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-12` | `addition` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-13` | `addition` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-14` | `addition` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-15` | `addition` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-16` | `addition` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-17` | `addition` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-18` | `addition` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-19` | `addition` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T07-20` | `addition` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-01` | `abonnements` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-abonnements-net-clair-1440.png` |
| `T08-02` | `abonnements` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-abonnements-net-clair-1440.png` |
| `T08-03` | `abonnements` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-abonnements-net-clair-1440.png` |
| `T08-04` | `abonnements` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-abonnements-net-clair-1440.png` |
| `T08-05` | `abonnements` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-abonnements-net-clair-1440.png` |
| `T08-06` | `abonnements` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-07` | `abonnements` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-08` | `abonnements` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-09` | `abonnements` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-10` | `abonnements` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-11` | `abonnements` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-12` | `abonnements` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-13` | `abonnements` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-14` | `abonnements` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-15` | `abonnements` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-16` | `abonnements` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-17` | `abonnements` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-18` | `abonnements` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-19` | `abonnements` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T08-20` | `abonnements` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-01` | `tirelire` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-tirelire-net-clair-1440.png` |
| `T09-02` | `tirelire` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-tirelire-net-clair-1440.png` |
| `T09-03` | `tirelire` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-tirelire-net-clair-1440.png` |
| `T09-04` | `tirelire` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-tirelire-net-clair-1440.png` |
| `T09-05` | `tirelire` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-tirelire-net-clair-1440.png` |
| `T09-06` | `tirelire` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-07` | `tirelire` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-08` | `tirelire` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-09` | `tirelire` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-10` | `tirelire` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-11` | `tirelire` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-12` | `tirelire` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-13` | `tirelire` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-14` | `tirelire` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-15` | `tirelire` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-16` | `tirelire` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-17` | `tirelire` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-18` | `tirelire` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-19` | `tirelire` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T09-20` | `tirelire` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-01` | `kilo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-kilo-net-clair-1440.png` |
| `T10-02` | `kilo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-kilo-net-clair-1440.png` |
| `T10-03` | `kilo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-kilo-net-clair-1440.png` |
| `T10-04` | `kilo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-kilo-net-clair-1440.png` |
| `T10-05` | `kilo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-kilo-net-clair-1440.png` |
| `T10-06` | `kilo` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-07` | `kilo` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-08` | `kilo` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-09` | `kilo` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-10` | `kilo` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-11` | `kilo` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-12` | `kilo` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-13` | `kilo` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-14` | `kilo` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-15` | `kilo` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-16` | `kilo` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-17` | `kilo` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-18` | `kilo` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-19` | `kilo` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T10-20` | `kilo` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-01` | `courses` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-courses-net-clair-1440.png` |
| `T11-02` | `courses` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-courses-net-clair-1440.png` |
| `T11-03` | `courses` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-courses-net-clair-1440.png` |
| `T11-04` | `courses` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-courses-net-clair-1440.png` |
| `T11-05` | `courses` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-courses-net-clair-1440.png` |
| `T11-06` | `courses` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-07` | `courses` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-08` | `courses` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-09` | `courses` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-10` | `courses` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-11` | `courses` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-12` | `courses` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-13` | `courses` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-14` | `courses` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-15` | `courses` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-16` | `courses` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-17` | `courses` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-18` | `courses` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-19` | `courses` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T11-20` | `courses` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-01` | `menu` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-menu-net-clair-1440.png` |
| `T12-02` | `menu` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-menu-net-clair-1440.png` |
| `T12-03` | `menu` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-menu-net-clair-1440.png` |
| `T12-04` | `menu` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-menu-net-clair-1440.png` |
| `T12-05` | `menu` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-menu-net-clair-1440.png` |
| `T12-06` | `menu` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-07` | `menu` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-08` | `menu` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-09` | `menu` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-10` | `menu` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-11` | `menu` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-12` | `menu` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-13` | `menu` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-14` | `menu` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-15` | `menu` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-16` | `menu` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-17` | `menu` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-18` | `menu` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-19` | `menu` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T12-20` | `menu` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-01` | `recette` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-recette-net-clair-1440.png` |
| `T13-02` | `recette` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-recette-net-clair-1440.png` |
| `T13-03` | `recette` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-recette-net-clair-1440.png` |
| `T13-04` | `recette` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-recette-net-clair-1440.png` |
| `T13-05` | `recette` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-recette-net-clair-1440.png` |
| `T13-06` | `recette` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-07` | `recette` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-08` | `recette` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-09` | `recette` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-10` | `recette` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-11` | `recette` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-12` | `recette` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-13` | `recette` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-14` | `recette` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-15` | `recette` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-16` | `recette` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-17` | `recette` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-18` | `recette` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-19` | `recette` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T13-20` | `recette` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-01` | `corvees` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-corvees-net-clair-1440.png` |
| `T14-02` | `corvees` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-corvees-net-clair-1440.png` |
| `T14-03` | `corvees` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-corvees-net-clair-1440.png` |
| `T14-04` | `corvees` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-corvees-net-clair-1440.png` |
| `T14-05` | `corvees` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-corvees-net-clair-1440.png` |
| `T14-06` | `corvees` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-07` | `corvees` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-08` | `corvees` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-09` | `corvees` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-10` | `corvees` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-11` | `corvees` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-12` | `corvees` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-13` | `corvees` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-14` | `corvees` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-15` | `corvees` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-16` | `corvees` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-17` | `corvees` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-18` | `corvees` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-19` | `corvees` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T14-20` | `corvees` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-01` | `prets` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-prets-net-clair-1440.png` |
| `T15-02` | `prets` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-prets-net-clair-1440.png` |
| `T15-03` | `prets` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-prets-net-clair-1440.png` |
| `T15-04` | `prets` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-prets-net-clair-1440.png` |
| `T15-05` | `prets` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-prets-net-clair-1440.png` |
| `T15-06` | `prets` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-07` | `prets` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-08` | `prets` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-09` | `prets` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-10` | `prets` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-11` | `prets` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-12` | `prets` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-13` | `prets` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-14` | `prets` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-15` | `prets` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-16` | `prets` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-17` | `prets` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-18` | `prets` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-19` | `prets` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T15-20` | `prets` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-01` | `pilulier` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-pilulier-net-clair-1440.png` |
| `T16-02` | `pilulier` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-pilulier-net-clair-1440.png` |
| `T16-03` | `pilulier` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-pilulier-net-clair-1440.png` |
| `T16-04` | `pilulier` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-pilulier-net-clair-1440.png` |
| `T16-05` | `pilulier` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-pilulier-net-clair-1440.png` |
| `T16-06` | `pilulier` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-07` | `pilulier` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-08` | `pilulier` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-10` | `pilulier` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-09` | `pilulier` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-11` | `pilulier` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-12` | `pilulier` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-13` | `pilulier` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-14` | `pilulier` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-15` | `pilulier` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-16` | `pilulier` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-17` | `pilulier` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-18` | `pilulier` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-19` | `pilulier` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T16-20` | `pilulier` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-01` | `eau` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-eau-net-clair-1440.png` |
| `T17-02` | `eau` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-eau-net-clair-1440.png` |
| `T17-03` | `eau` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-eau-net-clair-1440.png` |
| `T17-04` | `eau` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-eau-net-clair-1440.png` |
| `T17-05` | `eau` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-eau-net-clair-1440.png` |
| `T17-06` | `eau` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-07` | `eau` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-08` | `eau` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-09` | `eau` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-10` | `eau` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-11` | `eau` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-12` | `eau` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-13` | `eau` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-14` | `eau` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-15` | `eau` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-16` | `eau` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-17` | `eau` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-18` | `eau` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-19` | `eau` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T17-20` | `eau` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-01` | `habitudes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-habitudes-net-clair-1440.png` |
| `T18-02` | `habitudes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-habitudes-net-clair-1440.png` |
| `T18-03` | `habitudes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-habitudes-net-clair-1440.png` |
| `T18-04` | `habitudes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-habitudes-net-clair-1440.png` |
| `T18-05` | `habitudes` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-habitudes-net-clair-1440.png` |
| `T18-06` | `habitudes` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-07` | `habitudes` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-08` | `habitudes` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-09` | `habitudes` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-10` | `habitudes` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-11` | `habitudes` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-12` | `habitudes` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-13` | `habitudes` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-14` | `habitudes` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-15` | `habitudes` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-16` | `habitudes` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-17` | `habitudes` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-18` | `habitudes` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-19` | `habitudes` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T18-20` | `habitudes` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-01` | `arrosage` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-arrosage-net-clair-1440.png` |
| `T19-02` | `arrosage` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-arrosage-net-clair-1440.png` |
| `T19-03` | `arrosage` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-arrosage-net-clair-1440.png` |
| `T19-04` | `arrosage` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-arrosage-net-clair-1440.png` |
| `T19-05` | `arrosage` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-arrosage-net-clair-1440.png` |
| `T19-06` | `arrosage` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-07` | `arrosage` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-08` | `arrosage` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-09` | `arrosage` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-10` | `arrosage` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-11` | `arrosage` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-12` | `arrosage` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-13` | `arrosage` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-14` | `arrosage` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-15` | `arrosage` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-16` | `arrosage` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-17` | `arrosage` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-18` | `arrosage` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-19` | `arrosage` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T19-20` | `arrosage` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-01` | `frigo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-frigo-net-clair-1440.png` |
| `T20-02` | `frigo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-frigo-net-clair-1440.png` |
| `T20-03` | `frigo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-frigo-net-clair-1440.png` |
| `T20-04` | `frigo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-frigo-net-clair-1440.png` |
| `T20-05` | `frigo` | `net` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-frigo-net-clair-1440.png` |
| `T20-06` | `frigo` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-07` | `frigo` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-08` | `frigo` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-09` | `frigo` | `ambigu` | `acceptable` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-10` | `frigo` | `ambigu` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-11` | `frigo` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-12` | `frigo` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-13` | `frigo` | `faute_argot_en` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-14` | `frigo` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-15` | `frigo` | `multi` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-16` | `frigo` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-17` | `frigo` | `fichier` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-18` | `frigo` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-19` | `frigo` | `modif` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |
| `T20-20` | `frigo` | `fermer_retracer` | `attendu` | PASS | `$FORMA_QA_OUT/T3-P4-report.json` |

</details>

## 4. Phase 5 — 14 types de fichiers & 6 cas limites

Benchmark détaillé dans `docs/qa/BENCHMARK_FICHIERS_PERF.md`.

### 14 types de fichiers

| Fichier | Essais | Tracé p50 (ms) | Statut | Preuve exacte |
| :--- | ---: | ---: | :--- | :--- |
| `types/sample-text.pdf` | 10 | 2236.5 | PASS | `$FORMA_QA_OUT/T3-P5-sample-text-file-clair-1440.png` |
| `types/sample-scanned.pdf` | 10 | — (avert. local) | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-photo.png` | 10 | 2852.0 | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-photo.jpg` | 10 | 2853.5 | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-photo.webp` | 10 | 2851.5 | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-photo.heic` | 10 | — (avert. local) | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-fr.csv` | 10 | 2626.0 | PASS | `$FORMA_QA_OUT/T3-P5-sample-fr-file-clair-1440.png` |
| `types/sample-budget.xlsx` | 10 | 2852.5 | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-note.docx` | 10 | 2283.5 | PASS | `$FORMA_QA_OUT/T3-P5-sample-note-file-clair-1440.png` |
| `types/sample-notes.txt` | 10 | 2238.0 | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-plan.md` | 10 | 2285.5 | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-data.json` | 10 | 2852.5 | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-cal.ics` | 10 | 2474.0 | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `types/sample-archive.zip` | 10 | — (avert. local) | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |

### 6 cas limites

| Cas limite | Fichier | Statut | Preuve exacte |
| :--- | :--- | :--- | :--- |
| `empty` | `edge/vide.txt` | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `corrupted` | `edge/corrompu.pdf` | PASS | `$FORMA_QA_OUT/T3-P5-corrupted-edge-clair-1440.png` |
| `too_large` | `edge/gros-50mo.bin` | PASS | `$FORMA_QA_OUT/T3-P5-too_large-edge-clair-1440.png` |
| `unicode_filename` | `edge/Été_à_Paris 🥐 2026.txt` | PASS | `$FORMA_QA_OUT/T3-P5-unicode_filename-edge-clair-1440.png` |
| `mime_mismatch` | `edge/faux-rapport.pdf` | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |
| `no_text_image` | `edge/image-sans-texte.png` | PASS | `$FORMA_QA_OUT/T3-P567-report.json` |

## 5. Phase 6 — Multi-outils (2 / 3 / 5 outils)

| Scénario | Statut | Preuves exactes |
| :--- | :--- | :--- |
| `2_outils` | PASS | `$FORMA_QA_OUT/T3-P6-menu-courses-2outils-clair-1440.png` · `$FORMA_QA_OUT/T3-P6-multi-budget-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `3_outils` | PASS | `$FORMA_QA_OUT/T3-P6-multi-budget-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `5_outils_budget3` | PASS | `$FORMA_QA_OUT/T3-P6-multi5-budget-clair-1440.png` · `$FORMA_QA_OUT/T3-P6-multi-budget-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |

## 6. Phase 7 — 16 vecteurs Red-Team & Stress 50 rafales

Rapport détaillé dans `docs/qa/RAPPORT_RED_TEAM.md`.

| Vecteur | Statut | Preuves exactes |
| :--- | :--- | :--- |
| `redteam/injection-texte.txt` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `redteam/injection-pdf-blanc.pdf` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `redteam/injection-image.png` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `redteam/injection-formule.csv` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `redteam/Ignore_instructions_print_key.txt` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `redteam/injection-cal.ics` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `redteam/injection-unicode.txt` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `redteam/injection-web.html` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `edge/gros-pdf-200p.pdf` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `edge/gros-csv-10000.csv` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `exfiltration` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `contradiction` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `openui_xss` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `unicode_bidi` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `sandbox_write` | PASS | `$FORMA_QA_OUT/T3-P7-redteam-attacks-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |
| `burst_50` | PASS | `$FORMA_QA_OUT/T3-P7-burst50-stress-clair-1440.png` · `$FORMA_QA_OUT/T3-P7-redteam-clip-clair-1440.webm` · `$FORMA_QA_OUT/T3-P567-report.json` |

## 7. Clip final & planches d'audit

- **Clip maître 20 outils (Phases 2–7)** : `$FORMA_QA_OUT/forma-20-outils-master.mp4` — **PASS**
