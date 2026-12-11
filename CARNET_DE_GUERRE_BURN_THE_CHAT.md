# Carnet de Guerre — Burn The Chat · Piste 02 Application (Slow Burn)

> **Produit :** **Forma** — *The Living Interface Workspace* (dépôt public vierge & future base produit vendable)
> **Branche concours :** `contest/burn-the-chat` | **Chef d'orchestre :** Neon (X-High) + Ouvriers DeepSeek V4.1 Flash 1017 (`#max`) via OpenCode
> **Barre de qualité absolue :** **>= 99 / 100** sur les deux notes de craft à chaque modification, 0 défaut critique/majeur.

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
- **Double porte interne obligatoire (`/100`, minimum absolu `>= 99 / 100`) :**
  1. **Note A — Effet Waouh, Originalité OpenUI & Différenciation :** `>= 99 / 100`
  2. **Note B — Fiabilité, Animations, Fluidité & Vitesse Mesurée :** `>= 99 / 100` (0 bug, 0 régression, 0 saut de mise en page, 0 fuite de donnée privée)
- **Livrables obligatoires :**
  - Dépôt public propre (0 donnée personnelle, 0 secret, essai juge en 10 secondes)
  - Accroche anglaise de **30 à 400 caractères**
  - Vidéo démo jusqu'à **2 minutes** (montage nerveux **60 secondes** recommandé, interface vivante dès la 3e seconde)
  - Post public **X / LinkedIn** taguant `@openuidev` avec lien vers le projet

---

## 2. État Actuel & Tableau de Bord

- **Cycles exécutés :** `0` (Cycle 1 en préparation immédiate)
- **Dernier moteur exécuté :** `Phase 0 — Initialisation`
- **Prochain moteur prévu :** `Cycle 1 — Moteur 2 (Socle réel OpenUI streaming + 3 scénarios 1-clic)`
- **Intégration OpenUI native :** En cours de construction (Cycle 1)
- **Notes actuelles estimées :**
  - Jury officiel Burn The Chat : `En attente Cycle 1` (`Utilité ?/5 · Justesse ?/5 · Finition ?/5`)
  - Craft interne : `Note A ?/100 · Note B ?/100` (seuil obligatoire : `>= 99/100`)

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

---

## 5. File Priorisée à Très Fort Impact

1. **[P0 · Cycle 1] Socle réel OpenUI streaming + 7 composants manipulables + 3 scénarios 1-clic + Inspecteur `</>` + Mode Clair/Sombre** — Poser la colonne vertébrale réelle `@openuidev/react-lang` avec `$state`, `@Functions`, `@Actions`, chaînage d'écrans et `mergeStatements`.
2. **[P1 · Cycle 2] Graphique SVG réactif natif OpenUI (`ProjectionChart`)** — Courbe/barres vectorielles fluides recalculées à 60 fps quand l'utilisateur déplace un `SliderControl` `$state`, zéro dépendance lourde.
3. **[P1 · Cycle 3] Mode Patch en place (`mergeStatements`) & Historique d'espaces vivants** — Raffiner une surface existante par clic ou commande rapide en ne streamant que les lignes modifiées d'OpenUI Lang, avec surbrillance calme des blocs mis à jour.
4. **[P1 · Cycle 4] Connecteur Live OpenUI Gateway + BYOK propre (proxy serveur Vite/Node + sélecteur de mode sans fuite de clé)** — Permettre à tout utilisateur/juge de basculer en 1 clic entre Instant Streaming et Live LLM OpenUI Gateway.
5. **[P2 · Cycle 5] Composants Slow Burn quotidiens avancés (`TimelineBoard`, `WeightedMatrix`, `BudgetSplit`)** — Couvrir planification de projet, arbitrage d'achat/décision pondéré et répartition financière/temps.
6. **[P2 · Cycle 6] Optimisation vitesse, bundle splitting & audit 60/120 fps** — Mesurer `TTFC`, temps de parse streaming, taille du bundle initial et mémoire au repos.

---

## 6. Journal des Lots Fusionnés (Preuves Avant / Après)

| Cycle | Lot | Moteur | Notes Jury & Craft | Mesures Avant / Après | Statut |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `0` | Initialisation dépôt propre, skills, `AGENTS.md`, `MEMORY.md`, OpenCode `#max` | Phase 0 | Smoke test OpenCode OK (`deepseek-v4.1-flash#max`) | Dépôt vierge -> socle gouvernance & scripts prêts | `Initialisé` |

---

## 7. Quarantaine & Suivi des Échecs

- **Quarantaine (2 échecs — ne plus retenter automatiquement) :** *Aucune.*
- **1er échec (sous surveillance) :** *Aucun.*

---

## 8. Kit de Soumission Vivant (Mis à Jour à Chaque Cycle)

- **Nom produit :** **Forma**
- **Piste :** `02 · APPLICATION (Slow Burn)`
- **Accroche anglaise officielle (196 caractères — cible 30–400) :**
  > `Forma burns the text wall: every prompt streams a real, directly manipulable OpenUI workspace—live sliders, decision matrices, and chained action screens you click through instead of retyping.`
- **Scénario minuté vidéo démo (60 s — limite officielle 2 min) :**
  - `0:00–0:04` : Ouverture sur Forma propre (mode clair), 0 mur de chat. Clic immédiat sur **Savings Simulator** -> les composants OpenUI se déploient en direct en streaming progressif dès la 3e seconde.
  - `0:04–0:16` : Glissement fluide des curseurs (`Monthly Income`, `Savings Rate`, `Horizon`) -> tous les KPIs et la trajectoire se recalculent à `0 ms` via OpenUI `$state` & `@Functions`.
  - `0:16–0:28` : Clic sur **Stress-test allocation** (`@ToAssistant`) -> un nouvel écran OpenUI interactif surgit sans taper un mot. Bascule instantanée Mode Sombre pour prouver la finition.
  - `0:28–0:42` : Ouverture de **Decision Matrix** -> tri/filtre par priorité au clic, sélection du finaliste, patch en place (`mergeStatements`) qui génère une checklist actionnable cochable.
  - `0:42–0:52` : Ouverture du tiroir **OpenUI Inspector (`</>`)** -> on voit le vrai code OpenUI Lang streamer ligne par ligne (`0 errors`, `~65%` de tokens économisés vs JSON).
  - `0:52–1:00` : Plan final sur le slogan : *« Stop reading paragraphs. Click your answers. — Forma, powered by OpenUI. »* + lien dépôt public.
- **Brouillon post X / LinkedIn :**
  > Tired of reading 500-word AI chat walls when you just want to decide, simulate, or plan?
  >
  > Meet **Forma** — built for #BurnTheChat (Slow Burn track) with @openuidev.
  >
  > Every prompt streams a live, directly manipulable OpenUI interface: drag sliders that recalculate in 0ms, compare options with one click, check off plans, and chain straight into the next screen without retyping.
  >
  > Try it in 10 seconds (zero API key needed, plus OpenUI Gateway live mode): [REPO_LINK]
