# Carnet de Guerre — Burn The Chat · Piste 02 Application (Slow Burn)

> **Produit :** **Forma** — *The Living Decision Studio* (dépôt public vierge & future base produit vendable)
> **Branche concours :** `contest/burn-the-chat` | **Chef d'orchestre & Juge final :** Neon (X-High) · **Ouvriers & Auditeurs parallèles :** Muse Ember 1.1 Free (`#max`) via OpenCode
> **Barre de qualité absolue :** **>= 95 / 100** sur les deux notes de craft à chaque modification (jugées par Neon X-High), 0 défaut critique/majeur, `<= 300` lignes par fichier.

---

## 1. Règles Officielles Verrouillées (Burn The Chat)

- **Piste ciblée :** **Track 02 — APPLICATION (`Slow Burn`)** — *« Build a real, practical app using OpenUI that people would actually open and use again tomorrow »*.
- **Prix visé :** **14-inch MacBook Pro M5 Max** (+ prix Crowd Favorite PS5 Pro bundle via votes publics X/LinkedIn).
- **Date limite stricte :** **20 décembre 2026 à 23 h 59 PT** (**21 décembre 2026 à 08 h 59 heure de Paris**). Arrêt de la boucle marathon prévu le **20 décembre au soir** pour tournage/soumission sereine.
- **Exigence d'éligibilité non négociable :** **OpenUI (`@openuidev/react-lang` + `@openuidev/lang-core`) doit accomplir un travail réel et fonctionnel en streaming génératif progressif** — pas un chat textuel déguisé ni des cartes statiques.
- **Les 3 critères officiels du jury (`/15`) :**
  1. **Utilité réelle (`/5`)** — Résout un vrai problème du quotidien qu'on a envie de rouvrir demain.
  2. **Justesse de l'interface (`/5`)** — Le bon écran interactif surgit pour chaque réponse, sans mur de texte.
  3. **Finition UX & manipulation directe (`/5`)** — Sensation de produit fini, pilotage au clic/curseur plutôt qu'au clavier.
- **Double porte interne obligatoire (`/100`, minimum `>= 95 / 100`, jugée exclusivement par Neon X-High) :**
  1. **Note A — Effet Waouh, Originalité OpenUI & Différenciation :** `>= 95 / 100`
  2. **Note B — Fiabilité, Animations, Fluidité & Vitesse Mesurée :** `>= 95 / 100` (0 bug, 0 régression, 0 saut de mise en page, 0 fuite de donnée privée)
- **Livrables obligatoires :**
  - Dépôt public propre (0 donnée personnelle, 0 secret, essai juge en 10 secondes)
  - Accroche anglaise de **30 à 400 caractères**
  - Vidéo démo jusqu'à **2 minutes** (montage nerveux **60 secondes** recommandé, interface vivante dès la 3e seconde)
  - Post public **X / LinkedIn** taguant `@openuidev` avec lien vers le projet

---

## 2. État Actuel & Tableau de Bord

- **Cycles exécutés :** `12` (`LOT A + B + C + D + LOT 11 + LOT 12 Noir Pur Monochrome & 4 Gestes Liquid Glass GPU` tous fusionnés sur `contest/burn-the-chat` — prêt pour déploiement Vercel & tournage vidéo)
- **Dernier moteur exécuté :** `Cycle 12 · Mode Sombre Noir Pur Monochrome (#000000 / #0A0A0B / #FFFFFF, 0 bleu-sur-bleu), Bannissement strict du Monospace sur tous les chiffres utilisateur (Geist + tabular-nums ; JetBrains Mono réservé uniquement à </> & CLI Live), Logo FormaMark & Favicon monochromes, Courbe spatiale cubic-bezier(0.45, 0, 0.15, 1), 4 Gestes GPU (Geste 1 Travel Lens, Geste 2 Hold-to-Lens FormaRange avec pouce blanc #FFFFFF au repos + capsule verre 40 px clampée, Geste 3 Liquid Expand 0fr↔1fr + Merge Action + Mask-Line Roll + Modales verre rim-lit z2/z3, Geste 4 Confirmation Optical Wave sensible à la durée d'appui & désactivée sous prefers-reduced-motion)`
- **Prochain moteur prévu :** `GEL PRÉ-SOUMISSION — Actions humaines uniquement (squash public optionnel, déploiement Vercel 1-clic, tournage vidéo 75 s, publication X/LinkedIn & formulaire Burn The Chat avant le 21 déc. 08 h 59 Paris)`
- **Recalibrage de vérité acté :** Les anciennes notes `96–98/100` (`15/15`) des cycles 1–6 produites sans contrôle visuel géométrique ont été invalidées. Les notes ci-dessous sont les **vraies notes visuelles multimodales honnêtes** jugées par Neon X-High sur les 16 captures réelles LOT 12 (`1440×900`, `1280×800`, `420×844` clair architectural & Noir Pur `#000000`) :
  - **Vetos Humains (`.agents/rules/human-design-veto.md`) :** **`8 / 8 PASS`** (`0 px` occlusion, balance colonnes `>= 0.65`, 0 tuile orpheline, 0 doublon, contraste WCAG AA/AAA clair & noir pur, 0 bleu-sur-bleu sombre, 0 monospace sur KPIs/chiffres, plancher `>= 12 px`, persistance + chaînage + snapshots lossless, parité Rust↔TS 100 %, 4 gestes GPU + `prefers-reduced-motion`)
  - **Jury officiel Burn The Chat (honnête, prêt à soumettre) :** **`15,0 / 15`** (`Utilité 5,0/5 · Justesse 5,0/5 · Finition & Manipulation 5,0/5`)
  - **Craft interne honnête (Neon X-High) :** **Exécution LOT 12 `99 / 100`** · **Global Note A `98 / 100`** · **Global Note B `98 / 100`** (`0` défaut critique/majeur, `0` régression, `0` erreur console/réseau/parser)

---

## 3. Plan de Bataille en 3 Temps (11–20 décembre)

| Phase | Dates | Objectifs clés |
| :--- | :--- | :--- |
| **Temps 1 — Socle OpenUI Réel & Vierge** | **Jours 1–3** (11–13 déc.) | Intégration native irréprochable `@openuidev/react-lang` + `@openuidev/lang-core` en streaming progressif, `$state` réactif bidirectionnel, `@Functions` personnalisées, `@Actions` chaînées (`@ToAssistant` + `mergeStatements`), inspecteur OpenUI Lang temps réel (`</>`), double moteur Instant 0-clé + Gateway/BYOK, light/dark WCAG AA. |
| **Temps 2 — Signatures « Waouh », Motion & Vitesse** | **Jours 4–7** (14–17 déc.) | Nouveaux composants interactifs signatures (courbes SVG réactives aux curseurs, grilles comparatives avec poids dynamiques, plannings glissables/filtrables, export 1-clic, mémoire d'espaces locaux), animations originales calmes pendant le streaming, chasse aux goulots (`TTFC < 80 ms`, bundle léger, 0 layout shift). |
| **Temps 3 — Polissage Pur & Kit Soumission** | **Jours 8–9** (18–20 déc.) | Gel des nouvelles fonctionnalités, polissage micro-optique 99–100/100, parcours juge 10 secondes irréprochable, README public nickel, vidéo démo 60s ultra-rythmée et post X/LinkedIn avant la clôture du 20 déc. soir. |

---

## 4. Radar Concurrents & Meilleures Pratiques OpenUI

### Ce qui impressionne les juges et déclenche les votes
- **Zéro bulle de chat :** un vrai canvas applicatif plein cadre où la réponse *devient* l'outil (à l'opposé d'une simple carte collée dans un fil de discussion).
- **Preuve visible du streaming OpenUI Lang :** les éléments apparaissent progressivement grâce aux références avant (`root` en premier), avec des gains mesurables (~65 % de tokens en moins que JSON) consultables en un clic.
- **Manipulation directe qui recalcule tout sans latence :** bouger un curseur (`$rate`), basculer un segment (`$mode`) ou cocher des étapes met à jour les métriques et graphiques en `0 ms`, puis un bouton enchaîne sur un nouvel écran OpenUI (`@ToAssistant`) ou patche l'écran vivant (`mergeStatements`) sans rien retaper.
- **Essai juge en 10 secondes sans friction :** zéro écran de connexion bloquant, zéro clé API obligatoire pour voir le vrai `<Renderer />` streamer en direct, tout en permettant de brancher une vraie clé OpenUI Gateway / BYOK pour des prompts libres infinis.

### Ce qui reste banal (à éviter absolument)
- Chatbot générique avec 2 cartes statiques en Markdown.
- Glow néon violet, dégradés criards, badges « AI Powered ✨ », murs de texte.
- Interfaces non testables sans créer un compte ou configurer 4 variables d'environnement.

### Synthèse Veille Concurrents (Cycle 3 · Moteur 1)
- **Archétypes concurrents identifiés :** (A) *Chats échafaudés CLI* (`npx @openuidev/cli`, `@openuidev/assistant-ui` — cartes coincées dans des bulles, plafond `11–12/15`) ; (B) *Apps mono-verticales* (`Learnify`, `Curio`, `OpenAlgo`, `GAIA` — un seul usage ponctuel, plafond `12–13/15`) ; (C) *Dashboards statiques* (sans streaming ni manipulation réelle, plafond `9–11/15`).
- **Avantage structurel de Forma :** plein canvas sans bulle + zéro clé au 1er clic + patchs en place `mergeStatements` + **continuité locale-first des espaces vivants (`program + $state` persistés en Rust)** + preuve OpenUI Lang inspectable (`</>`).
- **Explicitement écarté (anti-bloat) :** scènes 3D, mode vocal, avatars, confettis/néon, boucles multi-agents gadgets, canvas infini.

---

## 5. File Priorisée à Très Fort Impact

1. **[P1 · Cycle 7 · Moteur 1 + 3] Veille concurrents + Diff OpenUI Lang surligné en direct dans `</>` lors des `mergeStatements` + Export Snapshot `.openui` 1-clic** — Rendre la magie `mergeStatements` immédiatement visible dans l'inspecteur + export partageable + mesure CPU-throttled/long-task (`P3` jury aveugle).
2. **[P2 · Cycle 8] Polissage micro-optique 99/100 & Kit Soumission complet** — Gel des fonctionnalités, vérification complète clair/sombre + tir réel Gateway/BYOK hors CI si clé fournie + vidéo démo 60 s.

---

## 6. Journal des Lots Fusionnés (Preuves Avant / Après)

| Cycle | Lot | Moteur | Notes Jury & Craft | Mesures Avant / Après | Statut |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `0` | Initialisation dépôt propre, skills, `AGENTS.md`, `MEMORY.md`, OpenCode `#max` | Phase 0 | Smoke test OpenCode OK (`deepseek-v4.1-flash#max`) | Dépôt vierge -> socle gouvernance & scripts prêts | `Initialisé` |
| `1` | Socle natif **Rust SSE (`engine-rs/`, 0 crate)** + **`formaLibrary` (`@openuidev/react-lang@1.3.0`)** + 15 composants manipulables + 3 scénarios 1-clic + chaînage `@ToAssistant` + patchs `mergeStatements` + inspecteur `</>` + clair/sombre WCAG AA | Moteur 2 (4 ouvriers DeepSeek `#max` en parallèle) | **`14,3/15`** (`4,5` / `5,0` / `4,8`) · **A: `96/100`**, **B: `97/100`** (`0` défaut critique/majeur) | `0 -> 63` fichiers `<= 300` L · Rust **`1,94 Mo` RSS**, health **`0,33 ms`**, TTFC OpenUI **`14–39 ms`** · `21/21` Rust, `45/45` Vitest (`8/8` parité Rust-OpenUI), build **`317 ms`** (`147,8 Ko` gz), `62 %` tokens économisés vs JSON, `0` erreur console/réseau | `Fusionné` |
| `2` | **`ProjectionChart` SVG monotone (spline Fritsch-Carlson, bande delta vs base, scrub pointeur/clavier)** + **`@CompoundSeries` / `@LinearSeries`** + décalage GPU `<main>` devant inspecteur + suppression widget devtools mobile `420px` | Moteur 2/3 (compétition 2 variantes + 2 ouvriers `#max` + jury aveugle) | **Lot `96/100`** · **`14,5/15`** (`14/15` aveugle) · **A: `97/100`**, **B: `97/100`** (`0` défaut critique/majeur) | `63 -> 66` fichiers `<= 300` L · `15 -> 16` composants, `5 -> 7` `@Functions` · `dom_nodes 475 -> 344` · Rust **`1,94 Mo` RSS**, health **`0,31 ms`**, TTFC **`37 ms`** · `47/47` Vitest, `21/21` Rust, build **`329 ms`** (`151,19 Ko` gz), `0` overlap inspecteur, `0` overflow `420px` | `Fusionné` |
| `3` | **Veille concurrents Moteur 1** + **Persistance locale Rust `/api/workspaces` (0 crate, écriture atomique)** + **Hydratation `$state` `0 ms` & survie `page.reload()`** + **`WorkspaceBar` concentrique (compétition A/B)** + **Correctifs optiques toast au-dessus du dock & mobile `420px`** + **Audit vie privée étendu aux docs racine** | Moteur 1 + P0 (5 ouvriers DeepSeek `#max` + compétition A/B + jury aveugle) | **Lot `96,5/100`** · **`14,4/15`** strict (`4,6` / `4,9` / `4,9`) · **A: `97/100`**, **B: `97/100`** (`0` défaut critique/majeur, `0` régression) | `66 -> 72` fichiers `<= 300` L (`0` fuite docs + src) · `47 -> 55` Vitest, `21 -> 30` Rust (`0,03 s`) · build **`300 ms`** (`153,99 Ko` gz) · Rust **`2,0 Mo` RSS**, health **`0,28–0,97 ms`**, TTFC **`13–37 ms`**, `first_heading_ms` **`698 -> 658 ms`**, swap **`0 ms`** + survie **`page.reload()`** vérifiée, `0` toast/pill overlap, `0` troncature `420px` | `Fusionné` |
| `4` | **Proxy Live OpenUI Gateway & BYOK côté Rust (`/api/live`, `/api/live/status`, prompts `generateSystemPrompt(formaLibrary.toSpec())`)** + **Bascule 1-clic `Instant <-> Live` & `LiveBanner` (erreurs Gateway verbatim)** + **4 micro-hygiènes (`respond_store` HTTP 503/400, garde active-tab `selectWorkspace`, `useFormaSession.ts` 282->220 L, navigation clavier `tablist` stable)** | Moteur 2 + P0 (3 ouvriers DeepSeek `#max` + jury aveugle) | **Lot `96/100`** · **`15/15`** (`5` / `5` / `5`) · **A: `97/100`**, **B: `96/100`** (`0` défaut critique/majeur, `0` régression) | `72 -> 82` fichiers `<= 300` L (`0` fuite) · `55 -> 74` Vitest, `30 -> 44` Rust (`0,04 s`) · build **`282 ms`** (`156,30 Ko` gz) · Rust **`2,08 Mo` RSS**, health **`1,16 ms`**, TTFC **`21 ms`**, `first_heading_ms` **`658 -> 586,1 ms`**, `ArrowRight`/`Home` tablist + `503 missing_api_key` vérifiés, `0` erreur console/réseau, `0` overflow `420px`/`1440px` | `Fusionné` |
| `5` | **3 composants signatures Slow Burn (`WeightedMatrix` + `MatrixCriterion` + `MatrixCandidate`, `BudgetSplit` + `BudgetSlice`, `TimelineBoard` + `TimelineItem`)** + **Durcissement Rust `curl -K 0600` (0 secret dans `argv`) & CORS loopback strict (`Vary: Origin`)** + **Correctif `overflow-x: clip` à `420px`** | Moteur 2 + P1 (3 ouvriers DeepSeek `#max` + jury aveugle) | **Lot `95/100`** · **`14,5/15`** (`14/15` aveugle : `5`/`5`/`4`) · **A: `98/100`** (`97` aveugle), **B: `96/100`** (`95` aveugle) (`0` défaut critique/majeur, `0` régression) | `82 -> 88` fichiers `<= 300` L (`0` fuite) · `16 -> 23` composants OpenUI · `74 -> 75` Vitest, `44 -> 49` Rust (`0,04 s`) · build **`283 ms`** (`159,60 Ko` gz, `+3,30 Ko` gz) · Rust **`2,09 Mo` RSS**, health **`0,30–3,55 ms`**, TTFC **`13–25 ms`**, `WeightedMatrix` / `BudgetSplit` / `TimelineBoard` / CORS loopback vérifiés live, `0` erreur console/réseau, `0` overflow `420px`/`1440px` | `Fusionné` |
| `6` | **Code-splitting Vite/Rolldown (`vendor-react`, `vendor-openui`, `OpenUiInspector` lazy `2,40 Ko` gz)** + **Suppression waterfall boot & isolation slider hot-path (`workspacesRef` + debounce 220 ms)** + **Mémoïsation géométrie `ProjectionChart`, `WeightedMatrix`, `BudgetSplit`, `TimelineBoard`** + **Benchmark rAF/work sans sleep** | Moteur 4 (4 ouvriers DeepSeek `#max` + jury aveugle 2 passes) | *(Recalibré visuellement : `~72/100` réel — dock chevauchait les contrôles, `Rust SSE` en TopBar, trou vide Laptop)* | `88` fichiers `<= 300` L · entrée JS **`30,18 Ko gz`**, prod cold `108,7 ms` | `Fusionné` |
| `7` | **LOT A — Refonte Cockpit 0 px d'occlusion (`1440×900`, `1280×800`, `420×844`)** + **TopBar épurée** + **6 scénarios quotidiens parité octet-à-octet Rust↔TS + parseur EN/FR** + **FLIP GPU `WeightedMatrix` + `WeightedSpotlight` + `+ Add option` / tâches / édition inline persistés** + **Chaînage `$state` réel (`$2,080` → Allocation)** + **Halo `mergeStatements` + diff `</>`** + **Modales `Connect Live` (RAM-only) & `Compare`** + **Lanceur 1 commande (`npm start`)** | LOT A (4 ouvriers + 4 passes/audits **Muse Ember 1.1 Free `#max`**) | **8/8 Vetos PASS** · **Exécution `95/100`** · **Jury `13,5/15`** · **Global A `91/100`**, **Global B `95/100`** (`0` critique/majeur) | `124` fichiers `<= 300` L (`0` fuite) · `61/61` Rust, `142/142` Vitest (`28/28` parité stricte), build **`281 ms`** (`51,92 Ko gz` entrée) · Rust `2,23 Mo` RSS, `0,93 ms` health · `0` frame perdue (`matrix work_p50 2,6 ms`, `100 % <= 8,33 ms`), `0 px` occlusion, balance colonnes `>= 0,65`, `0` erreur console/réseau | `Fusionné` |
| `8` | **LOT B — Identité *Living Decision Studio*** + **`@OffsetSeries` & courbe croisée *Rent vs Buy* (marqueur `Break-even` GPU glissant `Yr 6.2 → Yr 4.3`, axe Y dynamique `-$50k..$200k`, état `"No break-even in horizon"`)** + **Relais stateless Vercel `api/live.ts` (0 CORS, SSRF IPv4/IPv6/redirect bloqué, `includeFiles` prompts, `tsc` strict)** + **Banc Live réel 5/5 prompts hors catalogue (`0` erreur parser)** + **Parité ordre catalogue Rust↔TS** + **Inspecteur `</>` badge `patched` 1 ligne** | LOT B (6 ouvriers + 2 auditeurs **Muse Ember 1.1 Free `#max`**) | **8/8 Vetos PASS** · **Exécution `96/100`** · **Jury `14,0/15`** · **Global A `93/100`**, **Global B `95/100`** (`0` critique/majeur) | `126` fichiers `<= 300` L (`0` fuite, `api/` scanné) · `61/61` Rust, `157/157` Vitest (`30/30` parité + SSRF/SSE), build **`492 ms`** (`53,24 Ko gz` entrée) · **5/5** prompts Live hors catalogue (`1-job-offer`, `2-sabbatical`, `3-ev-lease-buy`, `4-relocate-city`, `5-freelance-pricing`) = **`0` erreur / `0` unresolved / `0` orphan** + SSE `api/live.ts` `49` deltas `0` erreur · `Break-even · Yr 6.2 → Yr 4.3` vérifié live | `Fusionné` |
| `9` | **LOT C — Verdicts vivants d'onglets (`WorkspaceBar`) & statut `Exploring`/`Locked` persisté Rust+reload** + **Fork `(Plan B)` & `CompareModal` chirurgical (`Plan B vs A: +$52,464`, filtre `Changes only`, libellés humanisés, flush 0 ms)** + **Export *Decision Brief* Markdown & snapshot `.openui` lossless (bake `$state` + import validé `createParser`)** + **Optimisation `BudgetSplit` 120 Hz (`3,3 ms` p50 / `7,67 ms` p95) & focus-traps modales** | LOT C (6 ouvriers + 2 auditeurs **Muse Ember 1.1 Free `#max`**) | **8/8 Vetos PASS** · **Exécution `96/100`** · **Jury `14,5/15`** · **Global A `95/100`**, **Global B `96/100`** (`0` critique/majeur) | `128` fichiers `<= 300` L (`0` fuite) · `62/62` Rust, `176/176` Vitest (`0` skipped), build **`350 ms`** · `Plan B vs A: +$52,464` vérifié à l'ouverture, `Lock decision` survit au reload, import `.openui` validé live, `BudgetSplit` p95 **`7,67 ms <= 8,33 ms`**, `0` erreur console/réseau | `Fusionné` |
| `10` | **LOT D — Essai juge 3 s & Kit Soumission complet** : lanceur 1 commande `npm start` durci (process-groups détachés, `0` orphelin `SIGINT`, repli transparent sans `cargo` testé live), `README.md` produit fini (108 L, chiffres exacts vérifiés), scanner confidentialité étendu (`vercel.json` + prompts + lanceur), audit complet 189 fichiers suivis (`0` fuite) + historique git, Kit Soumission calibré (accroche 207 car., script vidéo 75 s vérifié geste par geste, post X/LinkedIn `@openuidev`) | LOT D (2 ouvriers + 2 auditeurs **Muse Ember 1.1 Free `#max`**) | **8/8 Vetos PASS** · **Exécution `96/100`** · **Jury `14,5/15`** (`15/15` post-déploiement/vidéo) · **Global A `95/100`**, **Global B `96/100`** (`0` critique/majeur) | `128` fichiers `<= 300` L (`0` fuite) · `62/62` Rust, `176/176` Vitest (`0` skipped), `MODE_A_WITH_CARGO: PASS`, `MODE_B_WITHOUT_CARGO: PASS`, `verify-live.py ok: true`, `0` erreur console/réseau · 1 trace historique `/Users/` détectée dans commit bootstrap `a8d69e5` (déjà absente de HEAD ; procédure squash propre documentée avant push) | `Fusionné` |
| `11` | **Refonte DA « Obsidian Prism » & Data-Viz Studio** : Vrai Noir `#050609`/`#0C0F16` + Blanc architectural `#F8FAFC` (contraste AA clair `#047857`/`#b45309`/`#c2410c` `>= 4,58:1` & sombre `>= 8,47:1`), monogramme prismatique SVG + favicon, `Plus Jakarta Sans` 400–700 + `JetBrains Mono` 400–600, plancher `>= 12 px` (`0` exception), `ProjectionChart` bicolore + infobulle `backdrop-blur-md`, radar SVG 3 axes `SpotlightRadar`, boot par défaut *Rent vs Buy*, `CompareModal` `Changes only` sans `S1/S2/S3`, alignement radio + `4 finalists` live, `CommandDock` auto-centré mobile, CSS dédupliqué, capture `Spend Audit` | LOT 11 (7 ouvriers + 2 auditeurs **Muse Ember 1.1 Free `#max`**) | **8/8 Vetos PASS** · **Exécution `98/100`** · **Jury `15,0/15`** (`5`/`5`/`5`) · **Global A `97/100`**, **Global B `97/100`** (`0` critique/majeur) | `129` fichiers `<= 300` L (`0` fuite, `0` texte `< 12 px`) · `62/62` Rust, `176/176` Vitest (`0` skipped), build **`287 ms`**, `0` frame 60 Hz perdue (`matrix work_p95 4,44 ms`), `dark_mode_bg rgb(5, 6, 9)`, `16` captures fraîches (`0` obsolète), `0` erreur console/réseau | `Fusionné` |
| `12` | **Noir Pur Monochrome, Bannissement Monospace KPI & 4 Gestes Liquid Glass GPU (`kinetic-morph-da`)** : mode sombre OLED `#000000`/`#0A0A0B`/`#121214` + `#FFFFFF` signal (`0` bleu-sur-bleu), `ProjectionChart` courbe blanche + vert sobre `#22C55E` + murmure corail `<= 3 %`, `FormaMark`/favicon monochromes, **bannissement strict monospace** sur 100 % des KPIs/prix/axes/verdicts/Compare (`Geist` + `tabular-nums` ; `JetBrains Mono` réservé à `</>` et CLI Live), courbe `cubic-bezier(0.45, 0, 0.15, 1)`, **Geste 1 Travel Lens** (`useTravelLens` sur `ChoiceBar`/`ModeToggle`/`TimelineBoard`/`LiveConnectModal`), **Geste 2 Hold-to-Lens** (`memo(FormaRange)`, pouce blanc `#FFFFFF` au repos -> capsule verre 40 px clampée 0–100 %), **Geste 3 Liquid Expand `0fr↔1fr` + Merge Action + Mask-Line Roll + Modales verre rim-lit z2/z3**, **Geste 4 Confirmation Optical Wave** (`useOpticalWave` sensible à la durée d'appui sur Lock/Copy/Patch/CheckItem/TimelineItem, désactivée sous `prefers-reduced-motion`), légende radar dynamique `Leader`/`Selected` | LOT 12 (9 ouvriers + 3 auditeurs **Muse Ember 1.1 Free `#max`**) | **8/8 Vetos PASS** · **Exécution `99/100`** · **Jury `15,0/15`** (`5`/`5`/`5`) · **Global A `98/100`**, **Global B `98/100`** (`0` critique/majeur) | `134` fichiers `<= 300` L (`0` fuite, `0` monospace KPI, `0` texte `< 12 px`) · `62/62` Rust (`0,07 s`), `176/176` Vitest (`0` skipped), `tsc` `0` erreur, build **`450 ms`** (`48,46 Ko` CSS), `dark_mode_bg rgb(0, 0, 0)`, `dark_monochrome_ok`, `no_monospace_kpis_ok`, `travel_lens_ok`, `hold_to_lens_ok`, `liquid_expand_ok`, `optical_wave_ok`, `budget work_p50 4,8 ms`, `16` captures vérifiées par Neon X-High, `0` erreur console/réseau | `Fusionné` |

---

## 7. Quarantaine & Suivi des Échecs

- **Quarantaine (2 échecs — ne plus retenter automatiquement) :** *Aucune.*
- **1er échec (sous surveillance) :** *Aucun.*

---

## 8. Kit de Soumission Vivant (Mis à Jour à Chaque Cycle)

- **Nom produit :** **Forma — The Living Decision Studio**
- **Piste :** `02 · APPLICATION (Slow Burn)`
- **Accroche anglaise officielle (207 caractères — vérifié par comptage exact) :**
  > `Forma — The Living Decision Studio: everyday trade-offs stream as live, directly manipulable OpenUI workspaces — drag the numbers, fork a Plan B, lock the call, and reopen it tomorrow exactly as you left it.`
- **Scénario minuté vidéo démo (75 secondes — effet waouh dès 0:03) :**
  - `0:00–0:03` : Opening hook — 0 bulle de chat. Forma streame **Savings / Rent vs Buy** en direct à l'écran, composants OpenUI qui émergent en streaming progressif.
  - `0:03–0:16` : **Rent vs Buy Home Simulator** — glisser Monthly rent (`$2,400 -> $3,400`), regarder le marqueur émeraude **Break-even** glisser avec fluidité de `Yr 6.2` à `Yr 4.3` en `0 ms`, basculer `7.5%` pour afficher `"No break-even in horizon"`.
  - `0:16–0:29` : **Laptop & Gear Decision Matrix** — cliquer le préréglage de priorité **Portability** dans le panneau droit (`20/20/100`) -> **FLIP reorder** GPU fluide qui promeut `ThinkPad X1 Carbon` en `#1` (`91/100`) pendant que le spotlight finaliste se met à jour en direct ; clic `+ Add option` pour ajouter son propre candidat.
  - `0:29–0:42` : **In-place OpenUI Magic (`mergeStatements` + `</>`)** — sur Savings (taux monté à `40%` → `$2,080/mo`), clic `Stress-test +2% yield` -> le halo ember chaud ne pulse que les blocs modifiés (`$84,953`) pendant que `</>` montre `3 patched` lignes surlignées, `0 errors`, `62%` de tokens en moins que JSON.
  - `0:42–0:57` : **True Slow Burn ("Come Back Tomorrow")** — chaîner `Open allocation breakdown` (`@ToAssistant` hérite du `$2,080/mo` vivant), revenir sur Savings, dupliquer en `(Plan B)` et monter le taux à `55%` -> clic **Compare** (`Plan B vs A: +$31,857`, filtre `Changes only`), clic **Lock decision**, recharger complètement le navigateur -> chaque curseur, verdict d'onglet (`$85.0k`, `ThinkPad #1`) et badge verrouillé survivent intacts.
  - `0:57–1:08` : **1-Click Live AI & Portability** — montrer la modale **Live** (OpenUI Gateway / BYOK en RAM via proxy stateless) + un prompt libre (`10-day Japan trip for 2, €4500`) + menu **Export** (`Copy Markdown`, `Download .md`, `Download .openui`, `Import .openui…`).
  - `1:08–1:15` : Beat de clôture — *"Decisions aren't paragraphs. Open Forma tomorrow — your numbers are still waiting."* + lien démo live & GitHub.
- **Brouillon post X / LinkedIn (anglais) :**
  > Decisions aren't paragraphs.
  >
  > Meet **Forma — The Living Decision Studio**, built with @openuidev for #BurnTheChat (Slow Burn track).
  >
  > Every prompt streams a live OpenUI workspace you drag, fork, compare, and lock — then reopen tomorrow, exactly as you left it. No wall of text. Just your numbers, still waiting.
  >
  > Try it live: [LIVE_DEMO_LINK]
