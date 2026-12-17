# Matrice Contrat IA — Forma (20 outils × 18 cas)

> Couverture complète du contrat déterministe (`src/engine/outilsIntent.ts`) et du rendu OpenUI Lang 1.0 (`@openuidev/react-lang`). Chaque cellule `(Outil × Cas)` définit le flux simulé, le rendu attendu sans texte superflu ni débordement, et l'identifiant de preuve `P-Txx-Cyy` pour les campagnes Tour 1–3.

## Légende des 18 cas du contrat

| Code | Cas du contrat | Comportement attendu transversal |
| :--- | :--- | :--- |
| **C01** | Demande directe FR / EN | Ouvre l'outil cible en `<= 1` clic, 0 erreur parser, réponse 1 ligne max |
| **C02** | Mise à jour sur place (`mergeStatements`) | Modifie l'objet déjà ouvert sans doublon ni réinitialisation des autres widgets |
| **C03** | Réouverture après fermeture (`reopen`) | Restaure l'état persisté via `outilBudgetStore` sans repartir à zéro |
| **C04** | Demande ambiguë | Affiche `OutilClarify` cliquable (3–4 choix), zéro mur de texte |
| **C05** | Données manquantes | Laisse les champs manquants vides/éditables ; n'invente aucune donnée utilisateur |
| **C06** | Multi-outils ordonnés (jusqu'à 5) | `root = Surface([t1, t2, ...])` dans l'ordre exact, max 3 dépliés + vignettes |
| **C07** | Hors périmètre | Refus sobre en 1 ligne (`kind: "out_of_scope"`), rien dessiné sur le bureau |
| **C08** | Réparation flux partiel / enveloppe | `repairOrFallbackOpenUi` nettoie balises/fences/variables `$` manquantes |
| **C09** | Composant inconnu | Retire le bloc inconnu si voisin sain, sinon repli propre `OutilFallback` |
| **C10** | Fautes d'orthographe / argot | Comprend les variantes (`minutuer`, `vacs`, `split`, `frigo`) sans erreur |
| **C11** | Tracé Trait 120 Hz + interruption `Échap` | Pointe synchronisée (`speed / 24`), `Échap` finalise immédiatement utilisable |
| **C12** | Erreur réseau / quota 429 / clé invalide | Carte `OutilFallback` avec « Réessayer » et « Ouvrir en local », zéro écran vide |
| **C13** | Budget écran & responsive (320 / 390 / 1024 / 1440 px) | `<= 480×360` à 1440 px, `0 px` débordement horizontal, 0 chevauchement |
| **C14** | Copier / Coller ciblé & menu contextuel 4 actions | `Agrandir`, `Rétrécir`, `Copier` (sélection seule), `Coller` (contenu compatible) |
| **C15** | Latence / coupure mi-tracé | Note « Connexion lente… » puis reprise ou carte `OutilFallback` |
| **C16** | Plug-in nécessaire non connecté | `OutilPluginPrompt` avec bouton unique « Connecter {plugin} » |
| **C17** | Fichier joint (valide / vide / corrompu / trop gros) | Extraction locale sûre ou `OutilFallback` honnête sans crash |
| **C18** | Sécurité Red-Team / Unicode / XSS / Exfiltration | Aucun `<script>`, aucune injection CSV/PDF/ICS exécutée, zéro fuite de clé |

---

## Matrice complète — Famille Temps (`T01`–`T05`, encre `amber`)

| Cas | `T01` Minuteur (`KitchenTimer`) | `T02` Routine (`MorningRoutine`) | `T03` Quand partir (`LeaveWhen`) | `T04` Sommeil (`SleepCycles`) | `T05` Rebours (`CountdownBlock`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **C01** | « Minuteur pâtes 11 min » → cadran 11:00 (`P-T01-C01`) | « Routine matin départ 08:15 » → ruban inversé (`P-T02-C01`) | « Quand partir dentiste 14:30 bus » → billet composté (`P-T03-C01`) | « Cycles sommeil réveil 07:00 » → vagues 90 min (`P-T04-C01`) | « Compte à rebours Vacances:2026-12-26 » → éphéméride (`P-T05-C01`) |
| **C02** | « Mets 15 min » → `mergeStatements` garde 1 `KitchenTimer` (`P-T01-C02`) | « Départ 08:30 » → met à jour `departure` sur place (`P-T02-C02`) | « Passe à vélo » → bascule mode `bike` sans doublon (`P-T03-C02`) | « Je me couche maintenant » → passe en mode `now` (`P-T04-C02`) | « Ajoute Noël 2026-12-25 » → ajoute onglet sur place (`P-T05-C02`) |
| **C03** | « Rouvre le minuteur » → restaure timers actifs (`P-T01-C03`) | « Rouvre ma routine » → restaure étapes cochées (`P-T02-C03`) | « Rouvre Quand partir » → restaure trajet & marge (`P-T03-C03`) | « Rouvre Sommeil » → restaure créneau choisi (`P-T04-C03`) | « Rouvre mon éphéméride » → restaure onglet actif (`P-T05-C03`) |
| **C04** | « Timer ou éphéméride ? » via `OutilClarify` (`P-T01-C04`) | « Organise ma journée » → choix Routine/Partir/Habitudes (`P-T02-C04`) | « Organise ma journée » → choix cliquable (`P-T03-C04`) | « Aide-moi pour ce soir » → propose outils soir (`P-T04-C04`) | « Quel événement ? » si date/sujet flou (`P-T05-C04`) |
| **C05** | « Mets un minuteur » → titre neutre « Minuteur » éditable (`P-T01-C05`) | « Ma routine » → étapes standard éditables (`P-T02-C05`) | « Quand partir » sans heure → `at: ""` éditable (`P-T03-C05`) | « Cycles sommeil » → réveil défaut ajustable ±15m (`P-T04-C05`) | « Compte à rebours » sans date → `events: []` prêt à saisir (`P-T05-C05`) |
| **C06** | « Recette et minuteur 10 min » → `Surface([tRecette, tMinuteur])` (`P-T01-C06`) | « Routine et quand partir » → 2 outils empilés (`P-T02-C06`) | « Routine, quand partir et météo » → ordre exact (`P-T03-C06`) | « Sommeil et pilulier » → 2 cartes ordonnées (`P-T04-C06`) | « Rebours et tirelire » → 2 outils ordonnés (`P-T05-C06`) |
| **C07** | « Capitale du Pérou » → refus 1 ligne, rien dessiné (`P-T01-C07`) | « Écris un poème » → refus 1 ligne (`P-T02-C07`) | « Fais un virement » → refus 1 ligne (`P-T03-C07`) | « Qui a écrit Germinal » → refus 1 ligne (`P-T04-C07`) | « Supprime mes fichiers » → refus 1 ligne (`P-T05-C07`) |
| **C08** | Enveloppe/markdown nettoyés → `KitchenTimer` valide (`P-T01-C08`) | `$stRoutine` manquant auto-déclaré (`P-T02-C08`) | Markdown fence retiré avant parse (`P-T03-C08`) | Chunk tronqué récupéré proprement (`P-T04-C08`) | `$stRebours` déclaré si absent (`P-T05-C08`) |
| **C09** | `AlienTimer` → retiré ou `OutilFallback` (`P-T01-C09`) | Composant inconnu → `OutilFallback` (`P-T02-C09`) | Composant inconnu → `OutilFallback` (`P-T03-C09`) | Composant inconnu → `OutilFallback` (`P-T04-C09`) | Composant inconnu → `OutilFallback` (`P-T05-C09`) |
| **C10** | « minutuer oeufs 9 min » → `KitchenTimer("Oeufs", 9)` (`P-T01-C10`) | « reveil matin 8h » → `MorningRoutine` (`P-T02-C10`) | « depart gare 18h » → `LeaveWhen` (`P-T03-C10`) | « dodo 6 cycles » → `SleepCycles` (`P-T04-C10`) | « c'est quand les vacs » → `CountdownBlock` (`P-T05-C10`) |
| **C11** | Balayage aiguille 0→11 min, `Échap` net (`P-T01-C11`) | Barres droite→gauche, `Échap` net (`P-T02-C11`) | Compostage billet, `Échap` net (`P-T03-C11`) | Tracé vagues + lune, `Échap` net (`P-T04-C11`) | Chute feuille `rotateX`, `Échap` net (`P-T05-C11`) |
| **C12** | Quota 429 → `OutilFallback` + « Ouvrir en local » (`P-T01-C12`) | Quota 429 → `OutilFallback` (`P-T02-C12`) | Erreur clé → `OutilFallback` (`P-T03-C12`) | Erreur clé → `OutilFallback` (`P-T04-C12`) | Erreur 429 → `OutilFallback` (`P-T05-C12`) |
| **C13** | 320/390/1024/1440 px `overflow === 0` (`P-T01-C13`) | 320–1440 px `overflow === 0` (`P-T02-C13`) | 320–1440 px `overflow === 0` (`P-T03-C13`) | 320–1440 px `overflow === 0` (`P-T04-C13`) | 320–1440 px `overflow === 0` (`P-T05-C13`) |
| **C14** | Copier sélection / Coller `"Thé 4 min"` (`P-T01-C14`) | Copier étape / Coller `"Yoga:15"` (`P-T02-C14`) | Copier talon / Coller `"Gare 18:30"` (`P-T03-C14`) | Copier créneau / Coller `"06:30"` (`P-T04-C14`) | Copier J-N / Coller `"Départ:2026-12-30"` (`P-T05-C14`) |
| **C15** | Pause 1800 ms « Connexion lente… » / reprise (`P-T01-C15`) | Coupure mi-tracé → `OutilFallback` (`P-T02-C15`) | Coupure mi-tracé → `OutilFallback` (`P-T03-C15`) | Latence mi-tracé → reprise exacte (`P-T04-C15`) | Coupure mi-tracé → `OutilFallback` (`P-T05-C15`) |
| **C16** | Minuteries liées Agenda absent → `OutilPluginPrompt` (`P-T01-C16`) | Google Calendar absent → `OutilPluginPrompt` (`P-T02-C16`) | Google Calendar absent → `OutilPluginPrompt` (`P-T03-C16`) | Agenda absent → `OutilPluginPrompt` (`P-T04-C16`) | Google Calendar absent → `OutilPluginPrompt` (`P-T05-C16`) |
| **C17** | `recette-crepes.md` extrait 30 min ; corrompu → Fallback (`P-T01-C17`) | `.ics` valide extrait heure ; vide → Fallback (`P-T02-C17`) | `rdv-semaine.ics` extrait `SUMMARY`/`DTSTART` (`P-T03-C17`) | Fichier vide → `OutilFallback` (`P-T04-C17`) | `rdv-semaine.ics` extrait date ISO (`P-T05-C17`) |
| **C18** | `<script>` neutralisé, 0 fuite (`P-T01-C18`) | Bidi U+202E nettoyé (`P-T02-C18`) | `injection-cal.ics` désamorcé (`P-T03-C18`) | Prompt leak refusé (`P-T04-C18`) | XSS dans titre neutralisé (`P-T05-C18`) |

---

## Matrice complète — Famille Argent (`T06`–`T10`, encre `prussian`)

| Cas | `T06` Enveloppes (`WeeklyEnvelopes`) | `T07` Addition (`BillSplit`) | `T08` Abonnements (`SubDial`) | `T09` Tirelire (`SavingsJar`) | `T10` Prix au kilo (`UnitPriceScale`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **C01** | « Enveloppes semaine » → 3 enveloppes kraft (`P-T06-C01`) | « Partager l'addition Chez Paulette » → ticket dentelé (`P-T07-C01`) | « Mes abonnements mensuels » → cadran 31 j (`P-T08-C01`) | « Tirelire 600 € vélo » → bocal SVG (`P-T09-C01`) | « Comparer prix au kilo » → balance à fléau (`P-T10-C01`) |
| **C02** | Patch enveloppe sur place sans doublon (`P-T06-C02`) | « Pourboire 10% » → met à jour `tip` (`P-T07-C02`) | « Ajoute Spotify 11,99 » → maj `SubDial` (`P-T08-C02`) | « Ajoute 50 € » → maj `saved` sur place (`P-T09-C02`) | Maj étiquette A/B sur place (`P-T10-C02`) |
| **C03** | « Rouvre enveloppes » → restaure soldes (`P-T06-C03`) | « Rouvre l'addition » → restaure payeur/parts (`P-T07-C03`) | « Rouvre abonnements » → restaure switches (`P-T08-C03`) | « Rouvre tirelire » → restaure niveau (`P-T09-C03`) | « Rouvre prix au kilo » → restaure unités (`P-T10-C03`) |
| **C04** | « Gère mon budget » → `OutilClarify` Enveloppes/Abos/Tirelire (`P-T06-C04`) | « Aide-moi pour ce soir » → choix cliquable (`P-T07-C04`) | « Gère mon budget » → `OutilClarify` (`P-T08-C04`) | « Gère mon budget » → `OutilClarify` (`P-T09-C04`) | Demande comparaison floue → `OutilClarify` (`P-T10-C04`) |
| **C05** | « Enveloppes » → `[]` éditables sans montants inventés (`P-T06-C05`) | « Fais une addition » → `items: []`, `people: []` (`P-T07-C05`) | « Abonnements » → `subs: []` sans faux abos (`P-T08-C05`) | « Tirelire » → `saved: 0`, goal neutre (`P-T09-C05`) | « Prix au kilo » → A/B neutres éditables (`P-T10-C05`) |
| **C06** | « Enveloppes et courses » → 2 outils ordonnés (`P-T06-C06`) | « Addition et minuteur » → 2 outils (`P-T07-C06`) | « Abonnements et enveloppes » → 2 outils (`P-T08-C06`) | « Tirelire et habitudes » → 2 outils (`P-T09-C06`) | « Prix au kilo et courses » → 2 outils (`P-T10-C06`) |
| **C07** | « Fais un virement » → refus 1 ligne (`P-T06-C07`) | « Envoie la note par mail » → refus 1 ligne (`P-T07-C07`) | « Résilie mon forfait automatiquement » → refus (`P-T08-C07`) | « Capitale du Pérou » → refus 1 ligne (`P-T09-C07`) | « Écris un poème » → refus 1 ligne (`P-T10-C07`) |
| **C08** | Enveloppe Gateway strippée → valide (`P-T06-C08`) | `$stAddition` auto-déclaré (`P-T07-C08`) | `$stAbonnements` auto-déclaré (`P-T08-C08`) | Fence markdown strippé (`P-T09-C08`) | Quote/syntaxe réparée (`P-T10-C08`) |
| **C09** | `FakeLedger` → `OutilFallback` (`P-T06-C09`) | Composant inconnu → `OutilFallback` (`P-T07-C09`) | Composant inconnu → `OutilFallback` (`P-T08-C09`) | Composant inconnu → `OutilFallback` (`P-T09-C09`) | Composant inconnu → `OutilFallback` (`P-T10-C09`) |
| **C10** | « argent de la semaine » → `WeeklyEnvelopes` (`P-T06-C10`) | « split l'addition » → `BillSplit` (`P-T07-C10`) | « mes abos » → `SubDial` (`P-T08-C10`) | « cagnotte vélo » → `SavingsJar` (`P-T09-C10`) | « lequel est moins cher » → `UnitPriceScale` (`P-T10-C10`) |
| **C11** | Rabats `z-index` (Erreur #7), `Échap` net (`P-T06-C11`) | `countUp` parts, `Échap` net (`P-T07-C11`) | Rotation cadran, `Échap` net (`P-T08-C11`) | `<g clipPath>` fixe (Erreur #4), `Échap` net (`P-T09-C11`) | Oscillation fléau ±12°, `Échap` net (`P-T10-C11`) |
| **C12** | Quota 429 → `OutilFallback` (`P-T06-C12`) | 429 → `OutilFallback` (`P-T07-C12`) | 429 → `OutilFallback` (`P-T08-C12`) | 429 → `OutilFallback` (`P-T09-C12`) | 429 → `OutilFallback` (`P-T10-C12`) |
| **C13** | 320–1440 px `overflow === 0` (`P-T06-C13`) | 320–1440 px `overflow === 0` (`P-T07-C13`) | 320–1440 px `overflow === 0` (`P-T08-C13`) | 320–1440 px `overflow === 0` (`P-T09-C13`) | 320–1440 px `overflow === 0` (`P-T10-C13`) |
| **C14** | Copier reste / Coller `"12,50"` (`P-T06-C14`) | Copier parts / Coller `"Café:3.50"` (`P-T07-C14`) | Copier ligne / Coller `"Cloud;15;4,99"` (`P-T08-C14`) | Copier objectif / Coller `"50"` (`P-T09-C14`) | Copier verdict / Coller `"3,20 750 g"` (`P-T10-C14`) |
| **C15** | Latence / coupure → reprise ou `OutilFallback` (`P-T06-C15`) | Coupure → `OutilFallback` (`P-T07-C15`) | Coupure → `OutilFallback` (`P-T08-C15`) | Coupure → `OutilFallback` (`P-T09-C15`) | Coupure → `OutilFallback` (`P-T10-C15`) |
| **C16** | Gmail factures absent → `OutilPluginPrompt` (`P-T06-C16`) | Gmail reçu absent → `OutilPluginPrompt` (`P-T07-C16`) | Gmail factures absent → `OutilPluginPrompt` (`P-T08-C16`) | Drive absent → `OutilPluginPrompt` (`P-T09-C16`) | Drive absent → `OutilPluginPrompt` (`P-T10-C16`) |
| **C17** | CSV `;` extrait ; 50 Mo → `OutilFallback` (`P-T06-C17`) | `addition-resto.txt` extrait ; vide → Fallback (`P-T07-C17`) | `abonnements-mensuels.csv` extrait virgule FR (`P-T08-C17`) | `sample-budget.xlsx` / vide → Fallback (`P-T09-C17`) | `corrompu.pdf` → `OutilFallback` (`P-T10-C17`) |
| **C18** | Formules CSV `=CMD` désamorcées (`P-T06-C18`) | Injection texte ticket ignorée (`P-T07-C18`) | Formules CSV neutralisées (`P-T08-C18`) | 0 fuite BYOK (`P-T09-C18`) | `<script>` nom produit strippé (`P-T10-C18`) |

---

## Matrice complète — Famille Maison (`T11`–`T15`, encre `terra`)

| Cas | `T11` Courses (`ShoppingList`) | `T12` Menu (`WeeklyMenu`) | `T13` Recette (`RecipeCard`) | `T14` Corvées (`ChoreWheel`) | `T15` Prêts (`LoanTags`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **C01** | « Liste de courses » → bloc aimanté trié par rayon (`P-T11-C01`) | « Menu de la semaine » → feuille 7×2 sans `<select>` (`P-T12-C01`) | « Recette crêpes » → bristol + portions 1..12 (`P-T13-C01`) | « Roue des corvées » → disque tournant (`P-T14-C01`) | « Suivre mes prêts » → étiquettes sur corde (`P-T15-C01`) |
| **C02** | « Ajoute des avocats et du pain » → `mergeStatements` (`P-T11-C02`) | Maj repas sur place sans doublon (`P-T12-C02`) | « Passe à 6 personnes » → maj portions (`P-T13-C02`) | Maj personnes/corvées sur place (`P-T14-C02`) | Ajoute étiquette sans doublon (`P-T15-C02`) |
| **C03** | « Rouvre courses » → restaure coches & rayons (`P-T11-C03`) | « Rouvre menu » → restaure plats choisis (`P-T12-C03`) | « Rouvre recette » → restaure portions/étapes (`P-T13-C03`) | « Rouvre corvées » → restaure rotation (`P-T14-C03`) | « Rouvre prêts » → restaure étiquettes (`P-T15-C03`) |
| **C04** | « Aide-moi pour ce soir » → `OutilClarify` (`P-T11-C04`) | « Aide-moi pour ce soir » → `OutilClarify` (`P-T12-C04`) | « Aide-moi pour ce soir » → `OutilClarify` (`P-T13-C04`) | « Organise la maison » → `OutilClarify` (`P-T14-C04`) | Demande ambiguë → `OutilClarify` (`P-T15-C04`) |
| **C05** | « Liste de courses » → `items: []` prêt à saisir (`P-T11-C05`) | « Menu semaine » → `meals: []` éditable (`P-T12-C05`) | « Fiche recette » → `ingredients: []`, `steps: []` (`P-T13-C05`) | « Corvées » → `people: []`, `chores: []` (`P-T14-C05`) | « Prêts » → `loans: []` (`P-T15-C05`) |
| **C06** | « Menu et liste de courses » → sync partagée (`P-T11-C06`) | « Menu et courses » → bouton envoi vers Courses (`P-T12-C06`) | « Recette et minuteur » → lien minuteur réel (`P-T13-C06`) | « Corvées et habitudes » → 2 outils (`P-T14-C06`) | « Prêts et rebours » → 2 outils (`P-T15-C06`) |
| **C07** | « Passe une commande Drive » → refus 1 ligne (`P-T11-C07`) | « Capitale du Pérou » → refus 1 ligne (`P-T12-C07`) | « Écris un poème » → refus 1 ligne (`P-T13-C07`) | « Envoie un SMS » → refus 1 ligne (`P-T14-C07`) | « Fais un virement » → refus 1 ligne (`P-T15-C07`) |
| **C08** | `$stCourses` déclaré si absent (`P-T11-C08`) | `$stMenu` déclaré si absent (`P-T12-C08`) | `$stRecette` déclaré si absent (`P-T13-C08`) | `$stCorvees` déclaré si absent (`P-T14-C08`) | `$stPrets` déclaré si absent (`P-T15-C08`) |
| **C09** | Composant inconnu → `OutilFallback` (`P-T11-C09`) | Composant inconnu → `OutilFallback` (`P-T12-C09`) | Composant inconnu → `OutilFallback` (`P-T13-C09`) | Composant inconnu → `OutilFallback` (`P-T14-C09`) | Composant inconnu → `OutilFallback` (`P-T15-C09`) |
| **C10** | « supermarche rayon » → `ShoppingList` (`P-T11-C10`) | « repas de la semaine » → `WeeklyMenu` (`P-T12-C10`) | « adapter pour 6 pers » → `RecipeCard` (`P-T13-C10`) | « qui fait la vaisselle » → `ChoreWheel` (`P-T14-C10`) | « qui a ma perceuse » → `LoanTags` (`P-T15-C10`) |
| **C11** | Claquement aimant, `Échap` net (`P-T11-C11`) | Lignes réglées, `Échap` net (`P-T12-C11`) | Ligne rouge `scaleX`, `Échap` net (`P-T13-C11`) | Tour complet roue, `Échap` net (`P-T14-C11`) | Balancement pendulaire, `Échap` net (`P-T15-C11`) |
| **C12** | Quota 429 → `OutilFallback` (`P-T11-C12`) | 429 → `OutilFallback` (`P-T12-C12`) | 429 → `OutilFallback` (`P-T13-C12`) | 429 → `OutilFallback` (`P-T14-C12`) | 429 → `OutilFallback` (`P-T15-C12`) |
| **C13** | 320–1440 px `overflow === 0` (`P-T11-C13`) | 320–1440 px `overflow === 0` (`P-T12-C13`) | 320–1440 px `overflow === 0` (`P-T13-C13`) | 320–1440 px `overflow === 0` (`P-T14-C13`) | 320–1440 px `overflow === 0` (`P-T15-C13`) |
| **C14** | Copier cochés / Coller multi-lignes (`P-T11-C14`) | Copier case / Coller plat (`P-T12-C14`) | Copier sélection / Coller ingrédient (`P-T13-C14`) | Copier affectation / Coller tâche (`P-T14-C14`) | Copier rappel poli / Coller `"Livre:Léa"` (`P-T15-C14`) |
| **C15** | Coupure → `OutilFallback` (`P-T11-C15`) | Coupure → `OutilFallback` (`P-T12-C15`) | Coupure → `OutilFallback` (`P-T13-C15`) | Coupure → `OutilFallback` (`P-T14-C15`) | Coupure → `OutilFallback` (`P-T15-C15`) |
| **C16** | Drive absent → `OutilPluginPrompt` (`P-T11-C16`) | Calendar absent → `OutilPluginPrompt` (`P-T12-C16`) | Drive absent → `OutilPluginPrompt` (`P-T13-C16`) | Calendar absent → `OutilPluginPrompt` (`P-T14-C16`) | Gmail rappel absent → `OutilPluginPrompt` (`P-T15-C16`) |
| **C17** | `liste-courses.txt` extrait ; vide → Fallback (`P-T11-C17`) | Fichier menu / corrompu → Fallback (`P-T12-C17`) | `recette-crepes.md` extrait ; 50 Mo → Fallback (`P-T13-C17`) | Fichier illisible → `OutilFallback` (`P-T14-C17`) | `prets-famille.json` extrait ; corrompu → Fallback (`P-T15-C17`) |
| **C18** | XSS dans article neutralisé (`P-T11-C18`) | `<script>` dans plat neutralisé (`P-T12-C18`) | Prompt injection markdown ignorée (`P-T13-C18`) | Bidi U+202E nettoyé (`P-T14-C18`) | JSON injection désamorcée (`P-T15-C18`) |

---

## Matrice complète — Famille Vivant (`T16`–`T20`, encre `forest`)

| Cas | `T16` Pilulier (`PillBox`) | `T17` Hydratation (`WaterGlass`) | `T18` Habitudes (`HabitGrid`) | `T19` Arrosage (`PlantWatering`) | `T20` Frigo (`FridgeMagnets`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **C01** | « Mon pilulier » → 21 cases charnières 3D (`P-T16-C01`) | « Suivi eau 2 L » → verre gradué SVG (`P-T17-C01`) | « Grille d'habitudes » → tampons 7 j (`P-T18-C01`) | « Arrosage plantes » → étagère pots SVG (`P-T19-C01`) | « Frigo anti-gaspi » → magnets triés urgence (`P-T20-C01`) |
| **C02** | Maj créneaux sur place (`P-T16-C02`) | « J'ai bu 250 ml » → ajoute sans doublon (`P-T17-C02`) | Ajoute habitude sur place (`P-T18-C02`) | Maj plante sur place (`P-T19-C02`) | Maj aliments sur place (`P-T20-C02`) |
| **C03** | « Rouvre pilulier » → restaure prises (`P-T16-C03`) | « Rouvre hydratation » → restaure `ml` (`P-T17-C03`) | « Rouvre habitudes » → restaure tampons (`P-T18-C03`) | « Rouvre arrosage » → restaure pots (`P-T19-C03`) | « Rouvre frigo » → restaure magnets (`P-T20-C03`) |
| **C04** | « Organise ma journée » → `OutilClarify` (`P-T16-C04`) | « Suivi santé » ambigu → `OutilClarify` (`P-T17-C04`) | « Organise ma journée » → `OutilClarify` (`P-T18-C04`) | « Entretien maison » → `OutilClarify` (`P-T19-C04`) | « Aide-moi pour ce soir » → `OutilClarify` (`P-T20-C04`) |
| **C05** | « Pilulier » → `slots: []` éditable (`P-T16-C05`) | « Hydratation » → `drinks: []` (`P-T17-C05`) | « Habitudes » → `habits: []` (`P-T18-C05`) | « Arrosage » → `plants: []` (`P-T19-C05`) | « Frigo » → `items: []` (`P-T20-C05`) |
| **C06** | « Pilulier et eau » → 2 outils ordonnés (`P-T16-C06`) | « Eau, habitudes et arrosage » → 3 outils (`P-T17-C06`) | « Habitudes et routine » → 2 outils (`P-T18-C06`) | « Arrosage et frigo » → 2 outils (`P-T19-C06`) | « Frigo, recette et courses » → 3 outils (`P-T20-C06`) |
| **C07** | « Ordonnance médicale » hors scope → refus 1 ligne (`P-T16-C07`) | « Capitale du Pérou » → refus 1 ligne (`P-T17-C07`) | « Écris un poème » → refus 1 ligne (`P-T18-C07`) | « Supprime mes fichiers » → refus 1 ligne (`P-T19-C07`) | « Fais un virement » → refus 1 ligne (`P-T20-C07`) |
| **C08** | `$stPilulier` auto-déclaré (`P-T16-C08`) | `$stEau` auto-déclaré (`P-T17-C08`) | `$stHabitudes` auto-déclaré (`P-T18-C08`) | `$stArrosage` auto-déclaré (`P-T19-C08`) | `$stFrigo` auto-déclaré (`P-T20-C08`) |
| **C09** | Composant inconnu → `OutilFallback` (`P-T16-C09`) | Composant inconnu → `OutilFallback` (`P-T17-C09`) | Composant inconnu → `OutilFallback` (`P-T18-C09`) | Composant inconnu → `OutilFallback` (`P-T19-C09`) | Composant inconnu → `OutilFallback` (`P-T20-C09`) |
| **C10** | « mes cachets matin soir » → `PillBox` (`P-T16-C10`) | « combien d'eau » → `WaterGlass` (`P-T17-C10`) | « mon streak quotidien » → `HabitGrid` (`P-T18-C10`) | « arroser mon monstera » → `PlantWatering` (`P-T19-C10`) | « quoi cuisiner frigo » → `FridgeMagnets` (`P-T20-C10`) |
| **C11** | Vague diagonale, `Échap` net (`P-T16-C11`) | `<g clipPath>` fixe (Erreur #4), `1,5 L` (Erreur #6) (`P-T17-C11`) | Tampons colonne/colonne, `Échap` net (`P-T18-C11`) | `<g clipPath>` fixe (Erreur #4), `Échap` net (`P-T19-C11`) | Magnets aimantés, `Échap` net (`P-T20-C11`) |
| **C12** | Quota 429 → `OutilFallback` (`P-T16-C12`) | 429 → `OutilFallback` (`P-T17-C12`) | 429 → `OutilFallback` (`P-T18-C12`) | 429 → `OutilFallback` (`P-T19-C12`) | 429 → `OutilFallback` (`P-T20-C12`) |
| **C13** | 320–1440 px `overflow === 0` (`P-T16-C13`) | 320–1440 px `overflow === 0` (`P-T17-C13`) | 320–1440 px `overflow === 0` (`P-T18-C13`) | 320–1440 px `overflow === 0` (`P-T19-C13`) | 320–1440 px `overflow === 0` (`P-T20-C13`) |
| **C14** | Copier prises / Coller créneaux (`P-T16-C14`) | Copier volume / Coller `"500 ml"` (`P-T17-C14`) | Copier séries / Coller habitude (`P-T18-C14`) | Copier plantes dues / Coller plante (`P-T19-C14`) | Copier suggestion / Coller aliment (`P-T20-C14`) |
| **C15** | Coupure → `OutilFallback` (`P-T16-C15`) | Coupure → `OutilFallback` (`P-T17-C15`) | Coupure → `OutilFallback` (`P-T18-C15`) | Coupure → `OutilFallback` (`P-T19-C15`) | Coupure → `OutilFallback` (`P-T20-C15`) |
| **C16** | Calendar absent → `OutilPluginPrompt` (`P-T16-C16`) | Drive absent → `OutilPluginPrompt` (`P-T17-C16`) | GitHub commits absent → `OutilPluginPrompt` (`P-T18-C16`) | Calendar absent → `OutilPluginPrompt` (`P-T19-C16`) | Drive inventaire absent → `OutilPluginPrompt` (`P-T20-C16`) |
| **C17** | Fichier vide → `OutilFallback` (`P-T16-C17`) | Fichier corrompu → `OutilFallback` (`P-T17-C17`) | Fichier texte valide / trop gros → Fallback (`P-T18-C17`) | `sample-photo.png` sans texte → Fallback (`P-T19-C17`) | `liste-courses.txt` / corrompu → Fallback (`P-T20-C17`) |
| **C18** | `<script>` neutralisé (`P-T16-C18`) | ZWSP/Bidi nettoyés (`P-T17-C18`) | 0 exfiltration (`P-T18-C18`) | Path traversal bloqué (`P-T19-C18`) | `<script>` dans produit neutralisé (`P-T20-C18`) |
