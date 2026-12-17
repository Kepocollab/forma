---
name: avatar-draw-mockups
description: Règles de conception, fluidité 120 Hz et résilience (latence, déconnexion, arrêt, réparation, flux rapide) pour les maquettes et animations de dessin de l’avatar Trait d’atelier dans Forma. À lire avant de créer ou modifier une maquette d’avatar ou une animation de génération OpenUI.
---

# Avatar Trait d’atelier — Maquettes, Dessin & Résilience

## 1. Périmètre & Fidélité (Zéro invention, zéro doublon)

- **Limité aux capacités réelles :** les maquettes d’actions ne représentent que ce que `TraitCompanion` sait déjà faire (`TraitBase`: `idle`, `listen`, `think`, `repair`, `work` + `pulse()` ; `TraitCueKind`: `enter`, `wink`, `done`, `oops`, `stopped`, `shrink`, `grow` ; `TraitSendActor`: `aspire`, `burn` ; gestes directs : `hold/drag/release` libre ou laisse, `spin` ×1→×8 chute/étourdi/relevé).
- **Modèles réels de Forma :** quand l’avatar dessine un outil (ex. carnet `AdaptiveNotebook`), reprendre les vrais tokens (`DESIGN.md` Vellum clair / Charcoal sombre, `adaptiveNotebook.css`), la vraie structure (couverture, spirale 11 anneaux `twin-wire`, réglure 28 px, marge terracotta) et rendre l’objet **manipulable** dès la fin du tracé.
- **Zéro doublon, zéro chrome parasite :** pas de pastilles colorées, pas de badges « AI Live », `0 px` d’occlusion sur les contrôles du carnet (l’avatar se perche hors zone active à la fin).

## 2. Fluidité 120 Hz à toute vitesse (y compris rafale OpenUI)

- **Trajectoire continue `C¹` (zéro téléportation) :** ne jamais téléporter l’avatar d’un bout à l’autre de l’écran entre deux actes ou entre deux lignes. Exemple : tracer le contour jusqu’en bas à gauche, remonter la tranche gauche en posant les spirales (arrivée naturelle au niveau du titre), puis écrire les lignes en trajectoire serpentine continue avec virage courbe.
- **Suivi amorti découplé de la cadence du modèle :** piloter la position `(x, y)` par suivi exponentiel amorti (`1 - Math.exp(-dt * 24)`), l’inclinaison (`tilt`) et le regard (`gx, gy`) par amortissement séparé (`1 - Math.exp(-dt * 14)`). Même si le modèle OpenUI envoie un flux très rapide (`×2`–`×4`) ou par rafales irrégulières, le mouvement reste courbe, lisible et sans saccade.
- **Zéro reflow par frame :** mettre en cache les rectangles (`getBoundingClientRect()` uniquement sur init/resize/scroll/grab) et filtrer les écritures DOM de télémétrie par diff.
- **Précision de cible :** pour l’aspiration (`aspire`), mesurer le centre réel de `.m-bigo` et garder le point de contrôle de Bézier entre le champ et la bouche (`0 px` de dépassement au-dessus).
- **Entrée (`enter`), clin d’œil (`wink`) et clignement (`blink`) :**
  - `enter` : chute lisible depuis le haut (`oy: -190`, ressort initial souple `k: 68`) → écrasement + poussière à la base (`y = 81..90`) → vrai rebond élastique (`oy.vel = -380`) → amorti.
  - `wink` : `540 ms`, fermeture/ouverture douce (`190 ms`), inclinaison de tête (`7.5°`), haussement de joue et regard complice.
  - `blink` : fermeture douce (`95 ms`), maintien (`50 ms`), réouverture sans rebond sec (`165 ms`) + micro-respiration.

## 3. Matrice obligatoire des cas limites (Règle absolue : JAMAIS d’image vide)

Toute maquette ou implémentation de dessin pilotée par un flux OpenUI doit gérer explicitement ces 7 scénarios sans jamais laisser une scène blanche, gelée ou à moitié découpée :

| Cas de figure | Comportement de l’avatar | État visuel garanti de l’interface |
| :--- | :--- | :--- |
| **1. Flux normal (`×1`)** | `work` continu, pointe ambre sur le tracé, `pulse()` sur chaque ligne, perche + `done`. | Esquisse → matérialisation fluide → outil 100 % manipulable. |
| **2. Flux rapide / rafale (`×2`–`×4`)** | Suivi amorti + léger étirement directionnel (`<= 6 %`), aucun saut ni pic de rotation. | Toutes les couches se révèlent proprement sans flash ni saut de mise en page. |
| **3. Latence / blocage réseau** | S’arrête doucement au point courant, bascule en `think` (bulles + pointe douce), reprend exactement au même point dès retour du flux. | Tout ce qui est déjà tracé reste visible ; mention discrète « Connexion lente… ». |
| **4. Déconnexion en cours de tracé** | Interrompt le tracé, passe en `oops` (sourcils inquiets + sueur + secousse), se perche à côté. | **Jamais de vide :** scelle proprement la feuille déjà commencée, efface l’esquisse partielle et affiche une action claire **Réessayer** ou **Compléter en local**. |
| **5. Déconnexion / erreur avant le 1ᵉʳ trait** | Joue `oops` au centre puis glisse sur le côté. | **Jamais de cadre vide :** affiche immédiatement une carte de récupération sobre avec **Réessayer** et **Ouvrir en mode local** (carnet vierge prêt à l’emploi). |
| **6. Annulation utilisateur (`Stop` / `Esc`)** | Stoppe net sans secousse, joue `stopped` (`flat` + léger affaissement), revient `idle`. | Restaure l’état précédent ou finalise proprement un carnet vierge utilisable (zéro `clip-path` figé à moitié). |
| **7. Réparation silencieuse (`repair`)** | Passe en `repair` (sourcils `focus`, regard 1,5×), stabilise sa position sans effacer le tracé, puis enchaîne vers `done`. | Aucun clignotement ni effacement du travail déjà affiché. |

## 4. Garde-fous transversaux

- **Changement d’onglet (`visibilitychange`) :** toujours borner `dt <= 0.05 s` ; au retour d’arrière-plan, si le flux est terminé, finaliser directement l’objet sans rejouer une animation cassée.
- **Mouvement réduit (`prefers-reduced-motion: reduce`) :** afficher directement l’état final (ou l’état de récupération en cas d’erreur), sans balayage ni tremblement, avec les mêmes actions disponibles.
- **Vérification :** tester dans un vrai navigateur (clair + sombre, vitesse normale + rapide `×2`, déconnexion mi-parcours et déconnexion immédiate, arrêt utilisateur) et confirmer `0` erreur console et `0` écran vide.
