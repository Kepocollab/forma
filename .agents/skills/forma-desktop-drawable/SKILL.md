---
name: forma-desktop-drawable
description: Playbook complet (quoi faire et quoi NE JAMAIS faire) pour créer un nouvel objet OpenUI interactif dessiné en direct par l'avatar Trait sur le bureau Windows de Forma (ex. Planning, Carnet, Tâches, Budget). À lire impérativement avant d'ajouter tout nouvel outil dessinable sur le bureau.
---

# Forma Desktop Drawable — Playbook d'objet OpenUI dessiné par Trait

Ce skill capitalise tout le cheminement technique, ergonomique et motion-design validé sur `NotebookBoard` pour construire rapidement et sans régression **tout nouvel objet OpenUI dessinable** (ex. `PlanningBoard`, `TasksBoard`, `BudgetBoard`) directement sur le bureau Windows de Forma.

---

## 1. Architecture en 5 pièces strictement modulaires (chaque fichier ≤ 285 lignes)

1. **Modèle & état sérialisable** (`src/openui/components/<tool>/<tool>Model.ts`)
   - État JSON sérialisé dans une variable OpenUI `$<tool>` via `reactive(z.string())` et `useStateField("state", props.state)`.
   - Hydratation idempotente (`hydrate<Tool>State`) qui accepte à la fois la chaîne vide initiale (générée par l'IA) et l'état JSON sauvegardé après édition manuelle.
2. **Détection d'intention & générateur de fallback** (`src/engine/<tool>Intent.ts`)
   - Construit un programme OpenUI Lang 1.0 valide en `< 0.5 ms` en secours si le flux échoue.
   - Exporté et testé par un test unitaire `createParser` (0 erreur).
3. **Chorégraphie de dessin 120 Hz** (`src/openui/components/<tool>/<Tool>DrawStage.tsx`)
   - Trace le contour SVG, matérialise la structure, révèle le contenu par couches GPU, puis rend la main au compagnon du bureau.
4. **Composant OpenUI interactif** (`src/openui/components/<tool>/<Tool>Board.tsx`)
   - Enregistré dans `src/openui/library.ts` + `src/openui/lazyBoards.tsx` + `src/openui/components/ContainerBlocks.tsx`.
5. **Feuille CSS dédiée** (`src/styles/<tool>Board.css`)
   - Tokens sémantiques `DESIGN.md` (parité Clair/Sombre WCAG AA ≥ 4.5:1), zéro violet/néon, `prefers-reduced-motion`.

---

## 2. Les 8 règles d'or (CE QU'IL FAUT TOUJOURS FAIRE)

### A. Protocole anti-dédoublement de l'avatar (OBLIGATOIRE)
Il ne doit **JAMAIS** y avoir deux avatars Trait visibles simultanément à l'écran :
- Au début du dessin (`active === true && !reduced`), poser `document.documentElement.dataset.formaNotebookDrawing = "true"` (qui masque `[data-testid="desktop-companion-layer"]` via `windowsBoot.css`).
- Dès que le tracé se termine (`setSettled()`), **masquer le porteur temporaire du dessin** (`carrier.style.opacity = "0"; carrier.style.pointerEvents = "none";`) ET supprimer `delete document.documentElement.dataset.formaNotebookDrawing;` pour rendre la main au seul `DesktopCompanion` du bureau.
- **Toujours** supprimer `document.documentElement.dataset.formaNotebookDrawing` dans le `return () => { ... }` de `useEffect` (démontage propre en cas de fermeture en plein dessin).

### B. Fluidité 120 Hz garantie (ZÉRO saccade)
- **Mesurer `box.getBoundingClientRect()` UNE SEULE FOIS** avant la boucle `requestAnimationFrame` — **JAMAIS** dans `frame()`.
- **Pré-échantillonner les chemins SVG** (`out.getPointAtLength`) dans une table `Float32Array` (64 à 96 points) **UNE SEULE FOIS** avant la boucle `rAF`.
- **ZÉRO filtre SVG CPU (`feTurbulence` / `feDisplacementMap`)** sur un calque qui anime `stroke-dashoffset`, `transform` ou `clip-path`.
- Animer uniquement `transform` (`translate3d`, `scale`) et `opacity` sur des calques GPU.

### C. Fermeture propre sans bouton orphelin
- Le bouton `×` de l'objet appelle **`host?.stop()`** (via `useContext(FormaHostContext)`) qui ferme et démonte proprement `DesktopOpenUiOverlay`.
- **JAMAIS** laisser un bouton flottant résiduel « Rouvrir le … » posé au milieu du bureau après fermeture.

### D. Ergonomie clavier complète et naturelle
- `Entrée` sur une ligne/tâche/créneau crée l'élément suivant du même type et lui donne le focus.
- **`Retour arrière` (`Backspace`) et `Suppr` (`Delete`) sur une ligne vide** suppriment immédiatement l'élément (puce, tâche, section, créneau) et replacent le curseur à la fin de la ligne précédente (ou sur la zone libre).
- Aucun `<select>` natif navigateur : toujours le popover Forma (`<Popup>` + highlight glissant).

### E. TTFT ultra-rapide via prompt `STRICT:` & modèles rapides uniquement
- Dans `DesktopOpenUiOverlay.tsx`, passer un `systemAddendum` commençant par **`STRICT:`** (~300–500 octets décrivant uniquement les composants autorisés sur le bureau).
- `engine-rs/src/live.rs` et `api/live.ts` court-circuitent automatiquement l'ancien prompt de 34,6 Ko dès que `systemAddendum.startsWith("STRICT:")` (**−45 % à −50 % de TTFT mesuré**).
- Garder uniquement les **2 modèles rapides vérifiés** sur l'OpenUI Gateway :
  - `google/gemini-4-hydrogen-free` (défaut)
  - `google/gemini-3.1-flash-lite-free`

### F. Transition flammes & fond animé WebGL
- Ne jamais re-compiler de shader inutilisé au clic ; utiliser `smin(..., 0.14)` entre les foyers de brûlure et un plancher `slope(f) >= 0.7 / uRes.y` pour éviter tout artefact quand les bords haut et bas se rejoignent.
- Couper `backdrop-filter` via `data-burning="true"` pendant la brûlure et le relâcher `90 ms` après la fin du feu.
- Garder le vrai fond animé WebGL (`WallpaperScene`, mis en pause pendant la brûlure).

### G. Barre de chat du bureau unifiée
- `DesktopCompanion` réutilise directement `<LiquidPromptMorph>` avec `sourceSlot` (bouton `+` pièces jointes, aperçus réels sans en-tête, zéro contour bleu au survol ou au focus).

### H. Vérification obligatoire avant de livrer
1. `NODE_OPTIONS="--max-old-space-size=1024" npx vite build` (ou `npm run build`) → 0 erreur.
2. `python3 scripts/check-hygiene.py` → `HYGIENE_PASS` (tous les fichiers ≤ 300 lignes, 0 fuite).
3. Tests ciblés (`vitest run --maxWorkers=1 ...`) + vérification Chrome live sur `http://127.0.0.1:4177/` :
   - Un seul avatar visible pendant ET après le dessin (`0` dédoublement).
   - `Backspace`/`Delete` supprime bien une ligne/puce vide.
   - Clic sur `×` ferme complètement l'objet sans bouton orphelin.
   - `0` erreur console/page.

---

## 3. Anti-patterns INTERDITS (CE QU'IL NE FAUT PLUS JAMAIS FAIRE)

- **JAMAIS** laisser le porteur `<TraitFigure>` de `*DrawStage` visible après la fin du dessin (dédoublement garanti avec `DesktopCompanion`).
- **JAMAIS** appeler `getBoundingClientRect()` ou `getPointAtLength()` à l'intérieur d'un `requestAnimationFrame`.
- **JAMAIS** mettre un filtre `<feTurbulence>` / `<feDisplacementMap>` sur un tracé SVG animé.
- **JAMAIS** envoyer le prompt legacy de 34 Ko pour un objet bureau simple : toujours passer `STRICT:`.
- **JAMAIS** afficher des modèles `:free` non testés qui renvoient une erreur BYOK/crédits sur la Gateway.
- **JAMAIS** laisser un bouton « Rouvrir » orphelin après fermeture de l'objet sur le bureau.
- **JAMAIS** dupliquer la barre de chat sur le bureau : toujours réutiliser `<LiquidPromptMorph>` avec `sourceSlot`.
- **JAMAIS** ajouter d'en-tête verbeux (nom, poids, date, boutons redondants) dans les aperçus de fichiers.
