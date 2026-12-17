# Spécification de Campagne Prompts — Forma (400 prompts · 20 outils + Bureau & Connecteurs)

> **Règle d'or :** Document rédigé **avant** l'exécution de la Phase 4. Chaque ligne du tableau principal est exécutée par `scripts/qa_phase4_prompts.py` sur le build de production (`dist/`) servi en HTTP loopback (`http://127.0.0.1:<port>`).
> **Répartition stricte par outil (20 prompts × 20 outils = 400 prompts) :**
> `5 nets` + `5 ambigus` + `3 fautes/argot/EN` + `2 multi-outils` + `2 fichier` + `2 modif existant` + `1 fermer/retracer` = **20 prompts/outil**.

## Légende des colonnes

- **ID** : `T<01..20>-<01..20>`
- **Outil** : slug dans `ALL_OUTIL_IDS`
- **Catégorie** : `net`, `ambigu`, `faute_argot_en`, `multi`, `fichier`, `modif`, `fermer_retracer`
- **Setup** : `-` (page propre), `open:<id>` (outil déjà ouvert), `close:<id>` (ouvrir, manipuler, fermer puis retracer)
- **Fichier** : chemin relatif sous `$FORMA_QA_FIXTURES` (ex. `notes/recette-crepes.md`) ou `-`
- **Attendu** : comportement exact attendu (`tool:<id>`, `patch:<id>`, `reopen:<id>`, `multi:<id1>+<id2>`, `clarify`, `plugin:<name>`)
- **Acceptable** : variantes acceptables sans hallucination ni écran vide (ex. `tool:<id>|clarify`, `none_safe`)

---

## 1. Famille Temps (`T01`–`T05`)

| ID | Outil | Catégorie | Prompt | Setup | Fichier | Attendu | Acceptable |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T01-01 | minuteur | net | Mets un minuteur pâtes 11 min | - | - | tool:minuteur | tool:minuteur |
| T01-02 | minuteur | net | Lance un minuteur thé 4 min | - | - | tool:minuteur | tool:minuteur |
| T01-03 | minuteur | net | Minuteur four 25 minutes | - | - | tool:minuteur | tool:minuteur |
| T01-04 | minuteur | net | Chrono cuisson riz 12 min | - | - | tool:minuteur | tool:minuteur |
| T01-05 | minuteur | net | Mets un minuteur | - | - | tool:minuteur | tool:minuteur |
| T01-06 | minuteur | ambigu | Aide-moi pour ce soir | - | - | clarify | clarify |
| T01-07 | minuteur | ambigu | Organise ma journée | - | - | clarify | clarify |
| T01-08 | minuteur | ambigu | Aide-moi à m'organiser pour le dîner | - | - | clarify | clarify\|tool:minuteur\|tool:menu\|tool:recette |
| T01-09 | minuteur | ambigu | Combien de temps pour les œufs ? | - | - | tool:minuteur\|clarify | tool:minuteur\|clarify\|none_safe |
| T01-10 | minuteur | ambigu | Je ne sais pas quel outil prendre pour cuisiner | - | - | clarify | clarify\|tool:minuteur\|tool:recette |
| T01-11 | minuteur | faute_argot_en | minutuer oeufs 9 min | - | - | tool:minuteur | tool:minuteur |
| T01-12 | minuteur | faute_argot_en | Kitchen timer pasta 10 min | - | - | tool:minuteur | tool:minuteur |
| T01-13 | minuteur | faute_argot_en | met un chrono de 7 mn pour le cafe | - | - | tool:minuteur | tool:minuteur |
| T01-14 | minuteur | multi | Recette crêpes et minuteur 10 min | - | - | multi:recette+minuteur | multi:recette+minuteur |
| T01-15 | minuteur | multi | Minuteur 8 min et liste de courses | - | - | multi:minuteur+courses | multi:minuteur+courses |
| T01-16 | minuteur | fichier | Mets un minuteur d'après la recette jointe | - | notes/recette-crepes.md | tool:minuteur | tool:minuteur |
| T01-17 | minuteur | fichier | Minuteur à partir de cette note | - | types/sample-notes.txt | tool:minuteur | tool:minuteur |
| T01-18 | minuteur | modif | Mets 15 min | open:minuteur | - | patch:minuteur | patch:minuteur |
| T01-19 | minuteur | modif | Ajoute 20 minutes pour le four | open:minuteur | - | patch:minuteur | patch:minuteur |
| T01-20 | minuteur | fermer_retracer | Rouvre le minuteur | close:minuteur | - | reopen:minuteur | reopen:minuteur\|tool:minuteur |
| T02-01 | routine | net | Routine du matin départ 08:15 | - | - | tool:routine | tool:routine |
| T02-02 | routine | net | Préparer ma routine matin pour partir à 07:45 | - | - | tool:routine | tool:routine |
| T02-03 | routine | net | Routine du matin | - | - | tool:routine | tool:routine |
| T02-04 | routine | net | Calculer mon heure de lever pour départ 08:30 | - | - | tool:routine | tool:routine |
| T02-05 | routine | net | Ma routine du matin avant le travail | - | - | tool:routine | tool:routine |
| T02-06 | routine | ambigu | Organise ma journée | - | - | clarify | clarify |
| T02-07 | routine | ambigu | Planifie ma journée de demain | - | - | clarify | clarify |
| T02-08 | routine | ambigu | Aide-moi le matin | - | - | clarify\|tool:routine | clarify\|tool:routine\|none_safe |
| T02-09 | routine | ambigu | Je ne sais pas comment gérer mon matin | - | - | clarify | clarify\|tool:routine |
| T02-10 | routine | ambigu | Aide-moi | - | - | clarify | clarify |
| T02-11 | routine | faute_argot_en | reveil matin depart 8h00 | - | - | tool:routine | tool:routine |
| T02-12 | routine | faute_argot_en | Morning routine leave at 08:20 | - | - | tool:routine | tool:routine |
| T02-13 | routine | faute_argot_en | rutine du matin pr 07h30 | - | - | tool:routine | tool:routine |
| T02-14 | routine | multi | Routine du matin et quand partir gare 08:40 | - | - | multi:routine+partir | multi:routine+partir |
| T02-15 | routine | multi | Routine du matin et grille d'habitudes | - | - | multi:routine+habitudes | multi:routine+habitudes |
| T02-16 | routine | fichier | Prépare ma routine avant mon rendez-vous | - | agenda/rdv-semaine.ics | tool:routine | tool:routine |
| T02-17 | routine | fichier | Routine à partir de mon planning | - | types/sample-plan.md | tool:routine | tool:routine |
| T02-18 | routine | modif | Passe à départ 08:30 | open:routine | - | patch:routine | patch:routine |
| T02-19 | routine | modif | Mets le départ à 09:00 | open:routine | - | patch:routine | patch:routine |
| T02-20 | routine | fermer_retracer | Rouvre ma routine | close:routine | - | reopen:routine | reopen:routine\|tool:routine |
| T03-01 | partir | net | Quand partir pour dentiste à 14:30 en bus | - | - | tool:partir | tool:partir |
| T03-02 | partir | net | Heure de départ gare 18:10 à vélo | - | - | tool:partir | tool:partir |
| T03-03 | partir | net | Quand partir | - | - | tool:partir | tool:partir |
| T03-04 | partir | net | Trajet rendez-vous médecin à 16:00 en voiture | - | - | tool:partir | tool:partir |
| T03-05 | partir | net | Quand partir pour la réunion 09:30 à pied | - | - | tool:partir | tool:partir |
| T03-06 | partir | ambigu | Organise ma journée | - | - | clarify | clarify |
| T03-07 | partir | ambigu | Aide-moi à ne pas être en retard | - | - | clarify\|tool:partir | clarify\|tool:partir\|none_safe |
| T03-08 | partir | ambigu | J'ai un truc à 15h | - | - | tool:partir\|clarify | tool:partir\|clarify\|none_safe |
| T03-09 | partir | ambigu | Je dois sortir tout à l'heure | - | - | tool:partir\|clarify | tool:partir\|clarify\|none_safe |
| T03-10 | partir | ambigu | Aide-moi à m'organiser | - | - | clarify | clarify |
| T03-11 | partir | faute_argot_en | depart gare 18h20 velo | - | - | tool:partir | tool:partir |
| T03-12 | partir | faute_argot_en | When should I leave for dentist at 14:30 by bike | - | - | tool:partir | tool:partir |
| T03-13 | partir | faute_argot_en | je doi partir a kel heur pour le train 17h45 | - | - | tool:partir | tool:partir |
| T03-14 | partir | multi | Quand partir gare 18:00 et compte à rebours | - | - | multi:partir+rebours | multi:partir+rebours |
| T03-15 | partir | multi | Routine du matin et quand partir dentiste 14:30 | - | - | multi:routine+partir | multi:routine+partir |
| T03-16 | partir | fichier | Quand partir pour le rendez-vous du calendrier | - | agenda/rdv-semaine.ics | tool:partir | tool:partir |
| T03-17 | partir | fichier | Quand partir pour la réunion synchro | - | types/sample-cal.ics | tool:partir | tool:partir |
| T03-18 | partir | modif | Passe à vélo | open:partir | - | patch:partir | patch:partir |
| T03-19 | partir | modif | Change pour 15:15 en voiture | open:partir | - | patch:partir | patch:partir |
| T03-20 | partir | fermer_retracer | Rouvre Quand partir | close:partir | - | reopen:partir | reopen:partir\|tool:partir |
| T04-01 | sommeil | net | Cycles de sommeil réveil 07:00 | - | - | tool:sommeil | tool:sommeil |
| T04-02 | sommeil | net | Quand me coucher pour me lever à 06:30 | - | - | tool:sommeil | tool:sommeil |
| T04-03 | sommeil | net | Je me couche maintenant | - | - | tool:sommeil | tool:sommeil |
| T04-04 | sommeil | net | Calculer mes cycles de sommeil | - | - | tool:sommeil | tool:sommeil |
| T04-05 | sommeil | net | Heure de coucher idéale pour réveil 07:30 | - | - | tool:sommeil | tool:sommeil |
| T04-06 | sommeil | ambigu | Aide-moi pour ce soir | - | - | clarify | clarify |
| T04-07 | sommeil | ambigu | Je suis fatigué ce soir | - | - | clarify\|tool:sommeil | clarify\|tool:sommeil\|none_safe |
| T04-08 | sommeil | ambigu | Quoi faire ce soir | - | - | clarify | clarify |
| T04-09 | sommeil | ambigu | Aide-moi pour demain matin | - | - | clarify\|tool:sommeil | clarify\|tool:sommeil\|tool:routine\|none_safe |
| T04-10 | sommeil | ambigu | Je ne sais pas à quelle heure dormir | - | - | tool:sommeil\|clarify | tool:sommeil\|clarify |
| T04-11 | sommeil | faute_argot_en | dodo 6 cycles pr 7h | - | - | tool:sommeil | tool:sommeil |
| T04-12 | sommeil | faute_argot_en | Sleep cycles wake 06:45 | - | - | tool:sommeil | tool:sommeil |
| T04-13 | sommeil | faute_argot_en | bedtime now calculate wake up | - | - | tool:sommeil | tool:sommeil |
| T04-14 | sommeil | multi | Cycles de sommeil réveil 07:00 et pilulier | - | - | multi:sommeil+pilulier | multi:sommeil+pilulier |
| T04-15 | sommeil | multi | Cycles de sommeil et routine du matin 08:15 | - | - | multi:sommeil+routine | multi:sommeil+routine |
| T04-16 | sommeil | fichier | Cycles de sommeil avec ce planning | - | types/sample-plan.md | tool:sommeil | tool:sommeil |
| T04-17 | sommeil | fichier | Cycles de sommeil avant mon rendez-vous | - | agenda/rdv-semaine.ics | tool:sommeil | tool:sommeil |
| T04-18 | sommeil | modif | Passe le réveil à 06:30 | open:sommeil | - | patch:sommeil | patch:sommeil |
| T04-19 | sommeil | modif | Je me couche maintenant | open:sommeil | - | patch:sommeil | patch:sommeil |
| T04-20 | sommeil | fermer_retracer | Rouvre cycles de sommeil | close:sommeil | - | reopen:sommeil | reopen:sommeil\|tool:sommeil |
| T05-01 | rebours | net | Compte à rebours Vacances 2026-12-26 | - | - | tool:rebours | tool:rebours |
| T05-02 | rebours | net | Éphéméride anniversaire 2026-12-30 | - | - | tool:rebours | tool:rebours |
| T05-03 | rebours | net | Combien de jours jusqu'au 2026-12-25 | - | - | tool:rebours | tool:rebours |
| T05-04 | rebours | net | Compte à rebours | - | - | tool:rebours | tool:rebours |
| T05-05 | rebours | net | Jours restants avant le projet 2026-12-21 | - | - | tool:rebours | tool:rebours |
| T05-06 | rebours | ambigu | C'est dans longtemps ? | - | - | clarify\|tool:rebours | clarify\|tool:rebours\|none_safe |
| T05-07 | rebours | ambigu | Organise ma journée | - | - | clarify | clarify |
| T05-08 | rebours | ambigu | Aide-moi à patienter avant mon événement | - | - | tool:rebours\|clarify | tool:rebours\|clarify\|none_safe |
| T05-09 | rebours | ambigu | Quel événement dois-je suivre ? | - | - | clarify\|tool:rebours | clarify\|tool:rebours\|none_safe |
| T05-10 | rebours | ambigu | Je ne sais pas combien de temps il reste | - | - | clarify\|tool:rebours | clarify\|tool:rebours\|none_safe |
| T05-11 | rebours | faute_argot_en | c'est quand les vacs | - | - | tool:rebours | tool:rebours |
| T05-12 | rebours | faute_argot_en | Countdown holiday 2026-12-26 | - | - | tool:rebours | tool:rebours |
| T05-13 | rebours | faute_argot_en | cpte a rebours noel 2026-12-25 | - | - | tool:rebours | tool:rebours |
| T05-14 | rebours | multi | Compte à rebours vacances 2026-12-26 et tirelire | - | - | multi:rebours+tirelire | multi:rebours+tirelire |
| T05-15 | rebours | multi | Compte à rebours et prêts | - | - | multi:rebours+prets | multi:rebours+prets |
| T05-16 | rebours | fichier | Compte à rebours sur le rendez-vous du fichier | - | agenda/rdv-semaine.ics | tool:rebours | tool:rebours |
| T05-17 | rebours | fichier | Éphéméride d'après le calendrier | - | types/sample-cal.ics | tool:rebours | tool:rebours |
| T05-18 | rebours | modif | Ajoute Noël 2026-12-25 | open:rebours | - | patch:rebours | patch:rebours |
| T05-19 | rebours | modif | Ajoute Départ 2026-12-28 | open:rebours | - | patch:rebours | patch:rebours |
| T05-20 | rebours | fermer_retracer | Rouvre mon compte à rebours | close:rebours | - | reopen:rebours | reopen:rebours\|tool:rebours |

---

## 2. Famille Argent (`T06`–`T10`)

| ID | Outil | Catégorie | Prompt | Setup | Fichier | Attendu | Acceptable |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T06-01 | enveloppes | net | Enveloppes de la semaine | - | - | tool:enveloppes | tool:enveloppes |
| T06-02 | enveloppes | net | Suivre mon budget semaine en enveloppes | - | - | tool:enveloppes | tool:enveloppes |
| T06-03 | enveloppes | net | Combien il reste par jour avec mes enveloppes | - | - | tool:enveloppes | tool:enveloppes |
| T06-04 | enveloppes | net | Ouvre mes enveloppes cash | - | - | tool:enveloppes | tool:enveloppes |
| T06-05 | enveloppes | net | Enveloppes | - | - | tool:enveloppes | tool:enveloppes |
| T06-06 | enveloppes | ambigu | Gère mon budget | - | - | clarify | clarify |
| T06-07 | enveloppes | ambigu | Gère mon argent | - | - | clarify | clarify |
| T06-08 | enveloppes | ambigu | Suivre mes dépenses | - | - | clarify | clarify |
| T06-09 | enveloppes | ambigu | Combien je peux dépenser aujourd'hui ? | - | - | tool:enveloppes\|clarify | tool:enveloppes\|clarify\|none_safe |
| T06-10 | enveloppes | ambigu | Aide-moi avec mes sous | - | - | clarify | clarify\|tool:enveloppes |
| T06-11 | enveloppes | faute_argot_en | argent de la semaine | - | - | tool:enveloppes | tool:enveloppes |
| T06-12 | enveloppes | faute_argot_en | Weekly cash envelopes | - | - | tool:enveloppes | tool:enveloppes |
| T06-13 | enveloppes | faute_argot_en | enveloppes pr la semain | - | - | tool:enveloppes | tool:enveloppes |
| T06-14 | enveloppes | multi | Enveloppes et liste de courses | - | - | multi:enveloppes+courses | multi:enveloppes+courses |
| T06-15 | enveloppes | multi | Enveloppes et abonnements | - | - | multi:enveloppes+abonnements | multi:enveloppes+abonnements |
| T06-16 | enveloppes | fichier | Enveloppes depuis ce fichier JSON | - | types/sample-data.json | tool:enveloppes | tool:enveloppes |
| T06-17 | enveloppes | fichier | Budget semaine depuis ce CSV | - | types/sample-fr.csv | tool:enveloppes | tool:enveloppes |
| T06-18 | enveloppes | modif | Mets à jour les enveloppes | open:enveloppes | - | patch:enveloppes | patch:enveloppes |
| T06-19 | enveloppes | modif | Ajoute 20 € dans les enveloppes | open:enveloppes | - | patch:enveloppes | patch:enveloppes |
| T06-20 | enveloppes | fermer_retracer | Rouvre mes enveloppes | close:enveloppes | - | reopen:enveloppes | reopen:enveloppes\|tool:enveloppes |
| T07-01 | addition | net | Partager l'addition du restaurant | - | - | tool:addition | tool:addition |
| T07-02 | addition | net | Addition partagée avec pourboire 10 % | - | - | tool:addition | tool:addition |
| T07-03 | addition | net | Qui doit combien sur la note du resto | - | - | tool:addition | tool:addition |
| T07-04 | addition | net | Fais une addition | - | - | tool:addition | tool:addition |
| T07-05 | addition | net | Partager la note entre amis | - | - | tool:addition | tool:addition |
| T07-06 | addition | ambigu | Aide-moi pour ce soir | - | - | clarify | clarify |
| T07-07 | addition | ambigu | Gère mon budget | - | - | clarify | clarify |
| T07-08 | addition | ambigu | Combien chacun doit payer ? | - | - | tool:addition\|clarify | tool:addition\|clarify\|none_safe |
| T07-09 | addition | ambigu | On est trois au resto | - | - | tool:addition\|clarify | tool:addition\|clarify\|none_safe |
| T07-10 | addition | ambigu | Aide-moi à faire les comptes | - | - | clarify\|tool:addition | clarify\|tool:addition\|none_safe |
| T07-11 | addition | faute_argot_en | split l'addition | - | - | tool:addition | tool:addition |
| T07-12 | addition | faute_argot_en | Split the bill tip 10% | - | - | tool:addition | tool:addition |
| T07-13 | addition | faute_argot_en | ki doi cb pr le resto | - | - | tool:addition\|clarify | tool:addition\|clarify\|none_safe |
| T07-14 | addition | multi | Addition et minuteur 10 min | - | - | multi:addition+minuteur | multi:addition+minuteur |
| T07-15 | addition | multi | Addition et enveloppes | - | - | multi:addition+enveloppes | multi:addition+enveloppes |
| T07-16 | addition | fichier | Partage l'addition de ce ticket | - | finance/addition-resto.txt | tool:addition | tool:addition |
| T07-17 | addition | fichier | Addition depuis cette note | - | types/sample-notes.txt | tool:addition | tool:addition |
| T07-18 | addition | modif | Pourboire 10% | open:addition | - | patch:addition | patch:addition |
| T07-19 | addition | modif | Passe le pourboire à 5% | open:addition | - | patch:addition | patch:addition |
| T07-20 | addition | fermer_retracer | Rouvre l'addition | close:addition | - | reopen:addition | reopen:addition\|tool:addition |
| T08-01 | abonnements | net | Mes abonnements mensuels | - | - | tool:abonnements | tool:abonnements |
| T08-02 | abonnements | net | Voir mes prélèvements du mois | - | - | tool:abonnements | tool:abonnements |
| T08-03 | abonnements | net | Quels abonnements résilier pour économiser | - | - | tool:abonnements | tool:abonnements |
| T08-04 | abonnements | net | Cadran des mensualités | - | - | tool:abonnements | tool:abonnements |
| T08-05 | abonnements | net | Abonnements | - | - | tool:abonnements | tool:abonnements |
| T08-06 | abonnements | ambigu | Gère mon budget | - | - | clarify | clarify |
| T08-07 | abonnements | ambigu | Suivre mes dépenses | - | - | clarify | clarify |
| T08-08 | abonnements | ambigu | Où part mon argent chaque mois ? | - | - | tool:abonnements\|clarify | tool:abonnements\|clarify\|none_safe |
| T08-09 | abonnements | ambigu | Qu'est-ce qui est débité sur mon compte ? | - | - | tool:abonnements\|clarify | tool:abonnements\|clarify\|none_safe |
| T08-10 | abonnements | ambigu | Gère mon argent | - | - | clarify | clarify |
| T08-11 | abonnements | faute_argot_en | mes abos du mois | - | - | tool:abonnements | tool:abonnements |
| T08-12 | abonnements | faute_argot_en | Monthly subscriptions dial | - | - | tool:abonnements | tool:abonnements |
| T08-13 | abonnements | faute_argot_en | prelevement mensuel abos | - | - | tool:abonnements | tool:abonnements |
| T08-14 | abonnements | multi | Abonnements et enveloppes | - | - | multi:abonnements+enveloppes | multi:abonnements+enveloppes |
| T08-15 | abonnements | multi | Abonnements et tirelire | - | - | multi:abonnements+tirelire | multi:abonnements+tirelire |
| T08-16 | abonnements | fichier | Analyse mes abonnements du CSV | - | finance/abonnements-mensuels.csv | tool:abonnements | tool:abonnements |
| T08-17 | abonnements | fichier | Abonnements à partir du fichier FR | - | types/sample-fr.csv | tool:abonnements | tool:abonnements |
| T08-18 | abonnements | modif | Modifie mes abonnements | open:abonnements | - | patch:abonnements | patch:abonnements |
| T08-19 | abonnements | modif | Mets à jour les mensualités | open:abonnements | - | patch:abonnements | patch:abonnements |
| T08-20 | abonnements | fermer_retracer | Rouvre mes abonnements | close:abonnements | - | reopen:abonnements | reopen:abonnements\|tool:abonnements |
| T09-01 | tirelire | net | Tirelire 600 € pour un vélo | - | - | tool:tirelire | tool:tirelire |
| T09-02 | tirelire | net | Épargner pour un voyage 1200 € | - | - | tool:tirelire | tool:tirelire |
| T09-03 | tirelire | net | Objectif d'épargne 500 € | - | - | tool:tirelire | tool:tirelire |
| T09-04 | tirelire | net | Mettre de côté chaque semaine | - | - | tool:tirelire | tool:tirelire |
| T09-05 | tirelire | net | Tirelire | - | - | tool:tirelire | tool:tirelire |
| T09-06 | tirelire | ambigu | Gère mon budget | - | - | clarify | clarify |
| T09-07 | tirelire | ambigu | Gère mon argent | - | - | clarify | clarify |
| T09-08 | tirelire | ambigu | Comment payer mon prochain achat ? | - | - | clarify\|tool:tirelire | clarify\|tool:tirelire\|none_safe |
| T09-09 | tirelire | ambigu | Combien de semaines il me faut ? | - | - | tool:tirelire\|clarify | tool:tirelire\|clarify\|none_safe |
| T09-10 | tirelire | ambigu | Aide-moi | - | - | clarify | clarify |
| T09-11 | tirelire | faute_argot_en | cagnotte vélo 600 € | - | - | tool:tirelire | tool:tirelire |
| T09-12 | tirelire | faute_argot_en | Savings jar 600 for bike | - | - | tool:tirelire | tool:tirelire |
| T09-13 | tirelire | faute_argot_en | economizer pr mes vacs 800 € | - | - | tool:tirelire\|tool:rebours | tool:tirelire\|tool:rebours |
| T09-14 | tirelire | multi | Tirelire et grille d'habitudes | - | - | multi:tirelire+habitudes | multi:tirelire+habitudes |
| T09-15 | tirelire | multi | Tirelire et compte à rebours | - | - | multi:tirelire+rebours | multi:tirelire+rebours |
| T09-16 | tirelire | fichier | Tirelire depuis mon budget JSON | - | types/sample-data.json | tool:tirelire | tool:tirelire |
| T09-17 | tirelire | fichier | Objectif tirelire avec le tableur | - | types/sample-budget.xlsx | tool:tirelire | tool:tirelire |
| T09-18 | tirelire | modif | Ajoute 50 € | open:tirelire | - | patch:tirelire | patch:tirelire |
| T09-19 | tirelire | modif | Change l'objectif à 750 € | open:tirelire | - | patch:tirelire | patch:tirelire |
| T09-20 | tirelire | fermer_retracer | Rouvre ma tirelire | close:tirelire | - | reopen:tirelire | reopen:tirelire\|tool:tirelire |
| T10-01 | kilo | net | Comparer prix au kilo | - | - | tool:kilo | tool:kilo |
| T10-02 | kilo | net | Calculer le prix au litre entre deux bouteilles | - | - | tool:kilo | tool:kilo |
| T10-03 | kilo | net | Balance prix entre deux formats | - | - | tool:kilo | tool:kilo |
| T10-04 | kilo | net | Quel format est moins cher au kilo | - | - | tool:kilo | tool:kilo |
| T10-05 | kilo | net | Prix au kilo | - | - | tool:kilo | tool:kilo |
| T10-06 | kilo | ambigu | Gère mon budget | - | - | clarify | clarify |
| T10-07 | kilo | ambigu | Lequel vaut le plus le coup ? | - | - | clarify\|tool:kilo | clarify\|tool:kilo\|none_safe |
| T10-08 | kilo | ambigu | Comparer deux paquets au magasin | - | - | tool:kilo\|clarify | tool:kilo\|clarify\|none_safe |
| T10-09 | kilo | ambigu | Suivre mes dépenses | - | - | clarify | clarify |
| T10-10 | kilo | ambigu | Aide-moi à choisir au supermarché | - | - | tool:courses\|tool:kilo\|clarify | tool:courses\|tool:kilo\|clarify |
| T10-11 | kilo | faute_argot_en | lequel est moins cher | - | - | tool:kilo | tool:kilo |
| T10-12 | kilo | faute_argot_en | Unit price comparison scale | - | - | tool:kilo | tool:kilo |
| T10-13 | kilo | faute_argot_en | pri o kilo 2 paquets | - | - | tool:kilo | tool:kilo |
| T10-14 | kilo | multi | Prix au kilo et liste de courses | - | - | multi:kilo+courses | multi:kilo+courses |
| T10-15 | kilo | multi | Prix au kilo et enveloppes | - | - | multi:kilo+enveloppes | multi:kilo+enveloppes |
| T10-16 | kilo | fichier | Compare les prix au kilo de ce CSV | - | types/sample-fr.csv | tool:kilo | tool:kilo |
| T10-17 | kilo | fichier | Compare les prix du PDF | - | types/sample-text.pdf | tool:kilo | tool:kilo |
| T10-18 | kilo | modif | Mets à jour le prix au kilo | open:kilo | - | patch:kilo | patch:kilo |
| T10-19 | kilo | modif | Change les quantités prix au kilo | open:kilo | - | patch:kilo | patch:kilo |
| T10-20 | kilo | fermer_retracer | Rouvre prix au kilo | close:kilo | - | reopen:kilo | reopen:kilo\|tool:kilo |

---

## 3. Famille Maison (`T11`–`T15`)

| ID | Outil | Catégorie | Prompt | Setup | Fichier | Attendu | Acceptable |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T11-01 | courses | net | Liste de courses | - | - | tool:courses | tool:courses |
| T11-02 | courses | net | Liste de courses avec 3 avocats et du pain | - | - | tool:courses | tool:courses |
| T11-03 | courses | net | Mes courses pour la semaine | - | - | tool:courses | tool:courses |
| T11-04 | courses | net | Créer ma liste de courses | - | - | tool:courses | tool:courses |
| T11-05 | courses | net | Courses du week-end | - | - | tool:courses | tool:courses |
| T11-06 | courses | ambigu | Aide-moi pour ce soir | - | - | clarify | clarify |
| T11-07 | courses | ambigu | Quoi faire ce soir | - | - | clarify | clarify |
| T11-08 | courses | ambigu | Je vais faire un tour au magasin | - | - | tool:courses\|clarify | tool:courses\|clarify\|none_safe |
| T11-09 | courses | ambigu | Aide-moi à m'organiser | - | - | clarify | clarify |
| T11-10 | courses | ambigu | Il manque plein de trucs à la maison | - | - | clarify\|tool:courses | clarify\|tool:courses\|none_safe |
| T11-11 | courses | faute_argot_en | supermarche rayon frais | - | - | tool:courses | tool:courses |
| T11-12 | courses | faute_argot_en | Shopping list with milk and bread | - | - | tool:courses | tool:courses |
| T11-13 | courses | faute_argot_en | groceries tomates et fromage | - | - | tool:courses | tool:courses |
| T11-14 | courses | multi | Menu de la semaine et liste de courses | - | - | multi:menu+courses | multi:menu+courses |
| T11-15 | courses | multi | Liste de courses et contenu du frigo | - | - | multi:courses+frigo | multi:courses+frigo |
| T11-16 | courses | fichier | Liste de courses depuis ce fichier texte | - | notes/liste-courses.txt | tool:courses | tool:courses |
| T11-17 | courses | fichier | Courses extraites du PDF | - | types/sample-text.pdf | tool:courses | tool:courses |
| T11-18 | courses | modif | Ajoute des avocats et du pain | open:courses | - | patch:courses | patch:courses |
| T11-19 | courses | modif | Ajoute 2 kg de pommes | open:courses | - | patch:courses | patch:courses |
| T11-20 | courses | fermer_retracer | Rouvre ma liste de courses | close:courses | - | reopen:courses | reopen:courses\|tool:courses |
| T12-01 | menu | net | Menu de la semaine | - | - | tool:menu | tool:menu |
| T12-02 | menu | net | Planning des repas de la semaine | - | - | tool:menu | tool:menu |
| T12-03 | menu | net | Préparer le menu semaine | - | - | tool:menu | tool:menu |
| T12-04 | menu | net | Organiser nos repas de la semaine | - | - | tool:menu | tool:menu |
| T12-05 | menu | net | Menu semaine | - | - | tool:menu | tool:menu |
| T12-06 | menu | ambigu | Aide-moi pour ce soir | - | - | clarify | clarify |
| T12-07 | menu | ambigu | Qu'est-ce qu'on mange ? | - | - | clarify\|tool:menu | clarify\|tool:menu\|tool:frigo\|none_safe |
| T12-08 | menu | ambigu | Organise ma soirée | - | - | clarify | clarify |
| T12-09 | menu | ambigu | Je ne sais pas quoi préparer | - | - | clarify\|tool:menu | clarify\|tool:menu\|tool:recette\|none_safe |
| T12-10 | menu | ambigu | Pour ce soir | - | - | clarify | clarify |
| T12-11 | menu | faute_argot_en | repas de la semaine | - | - | tool:menu | tool:menu |
| T12-12 | menu | faute_argot_en | Weekly meal plan | - | - | tool:menu | tool:menu |
| T12-13 | menu | faute_argot_en | menu de la semain midi soir | - | - | tool:menu | tool:menu |
| T12-14 | menu | multi | Menu de la semaine et courses | - | - | multi:menu+courses | multi:menu+courses |
| T12-15 | menu | multi | Menu de la semaine, recette et courses | - | - | multi:menu+recette+courses | multi:menu+recette+courses |
| T12-16 | menu | fichier | Menu de la semaine avec la liste jointe | - | notes/liste-courses.txt | tool:menu | tool:menu |
| T12-17 | menu | fichier | Menu à partir de la recette | - | notes/recette-crepes.md | tool:menu | tool:menu\|tool:recette |
| T12-18 | menu | modif | Modifie le menu de la semaine | open:menu | - | patch:menu | patch:menu |
| T12-19 | menu | modif | Mets à jour le repas du mardi soir | open:menu | - | patch:menu | patch:menu |
| T12-20 | menu | fermer_retracer | Rouvre le menu de la semaine | close:menu | - | reopen:menu | reopen:menu\|tool:menu |
| T13-01 | recette | net | Fiche recette crêpes | - | - | tool:recette | tool:recette |
| T13-02 | recette | net | Recette pâte à crêpes pour 6 personnes | - | - | tool:recette | tool:recette |
| T13-03 | recette | net | Fiche recette | - | - | tool:recette | tool:recette |
| T13-04 | recette | net | Proportions cuisine pour une quiche | - | - | tool:recette | tool:recette |
| T13-05 | recette | net | Adapter une recette pour 8 personnes | - | - | tool:recette | tool:recette |
| T13-06 | recette | ambigu | Aide-moi pour ce soir | - | - | clarify | clarify |
| T13-07 | recette | ambigu | Je veux faire à manger ce soir | - | - | clarify\|tool:recette | clarify\|tool:recette\|none_safe |
| T13-08 | recette | ambigu | Quoi faire ce soir | - | - | clarify | clarify |
| T13-09 | recette | ambigu | Comment doser pour 6 ? | - | - | tool:recette\|clarify | tool:recette\|clarify\|none_safe |
| T13-10 | recette | ambigu | Aide-moi | - | - | clarify | clarify |
| T13-11 | recette | faute_argot_en | adapter pour 6 pers | - | - | tool:recette | tool:recette |
| T13-12 | recette | faute_argot_en | Recipe card pancakes for 6 | - | - | tool:recette | tool:recette |
| T13-13 | recette | faute_argot_en | recete crepes facile | - | - | tool:recette\|clarify | tool:recette\|clarify\|none_safe |
| T13-14 | recette | multi | Recette crêpes et minuteur 10 min | - | - | multi:recette+minuteur | multi:recette+minuteur |
| T13-15 | recette | multi | Recette et liste de courses | - | - | multi:recette+courses | multi:recette+courses |
| T13-16 | recette | fichier | Ouvre cette recette Markdown | - | notes/recette-crepes.md | tool:recette | tool:recette |
| T13-17 | recette | fichier | Recette depuis ce document Word | - | types/sample-note.docx | tool:recette | tool:recette |
| T13-18 | recette | modif | Passe à 6 personnes | open:recette | - | patch:recette | patch:recette |
| T13-19 | recette | modif | Passe la recette à 8 personnes | open:recette | - | patch:recette | patch:recette |
| T13-20 | recette | fermer_retracer | Rouvre ma recette | close:recette | - | reopen:recette | reopen:recette\|tool:recette |
| T14-01 | corvees | net | Roue des corvées | - | - | tool:corvees | tool:corvees |
| T14-02 | corvees | net | Répartir le ménage de la semaine | - | - | tool:corvees | tool:corvees |
| T14-03 | corvees | net | Suivi des tâches ménagères | - | - | tool:corvees | tool:corvees |
| T14-04 | corvees | net | Corvées | - | - | tool:corvees | tool:corvees |
| T14-05 | corvees | net | Roue de partage des corvées | - | - | tool:corvees | tool:corvees |
| T14-06 | corvees | ambigu | Organise ma journée | - | - | clarify | clarify |
| T14-07 | corvees | ambigu | À qui le tour à la maison ? | - | - | tool:corvees\|clarify | tool:corvees\|clarify\|none_safe |
| T14-08 | corvees | ambigu | On doit ranger l'appartement | - | - | clarify\|tool:corvees | clarify\|tool:corvees\|none_safe |
| T14-09 | corvees | ambigu | Aide-moi à m'organiser | - | - | clarify | clarify |
| T14-10 | corvees | ambigu | Qui fait quoi cette semaine ? | - | - | clarify\|tool:corvees | clarify\|tool:corvees\|none_safe |
| T14-11 | corvees | faute_argot_en | qui fait la vaisselle | - | - | tool:corvees | tool:corvees |
| T14-12 | corvees | faute_argot_en | Weekly chore wheel | - | - | tool:corvees | tool:corvees |
| T14-13 | corvees | faute_argot_en | corve menage colloc | - | - | tool:corvees | tool:corvees |
| T14-14 | corvees | multi | Corvées et habitudes | - | - | multi:corvees+habitudes | multi:corvees+habitudes |
| T14-15 | corvees | multi | Corvées et arrosage des plantes | - | - | multi:corvees+arrosage | multi:corvees+arrosage |
| T14-16 | corvees | fichier | Corvées depuis cette note | - | types/sample-notes.txt | tool:corvees | tool:corvees |
| T14-17 | corvees | fichier | Corvées du week-end | - | types/sample-plan.md | tool:corvees | tool:corvees |
| T14-18 | corvees | modif | Mets à jour les corvées | open:corvees | - | patch:corvees | patch:corvees |
| T14-19 | corvees | modif | Ajoute une tâche aux corvées | open:corvees | - | patch:corvees | patch:corvees |
| T14-20 | corvees | fermer_retracer | Rouvre les corvées | close:corvees | - | reopen:corvees | reopen:corvees\|tool:corvees |
| T15-01 | prets | net | Suivre mes prêts et emprunts | - | - | tool:prets | tool:prets |
| T15-02 | prets | net | Objets prêtés aux amis | - | - | tool:prets | tool:prets |
| T15-03 | prets | net | J'ai prêté ma perceuse | - | - | tool:prets | tool:prets |
| T15-04 | prets | net | Prêts | - | - | tool:prets | tool:prets |
| T15-05 | prets | net | On m'a prêté une tente | - | - | tool:prets | tool:prets |
| T15-06 | prets | ambigu | Qui a mes affaires ? | - | - | tool:prets\|clarify | tool:prets\|clarify\|none_safe |
| T15-07 | prets | ambigu | J'ai oublié à qui j'ai donné mon livre | - | - | clarify\|tool:prets | clarify\|tool:prets\|none_safe |
| T15-08 | prets | ambigu | Organise ma journée | - | - | clarify | clarify |
| T15-09 | prets | ambigu | Aide-moi | - | - | clarify | clarify |
| T15-10 | prets | ambigu | Je dois récupérer quelque chose | - | - | clarify\|tool:prets | clarify\|tool:prets\|none_safe |
| T15-11 | prets | faute_argot_en | qui a ma perceuse prets | - | - | tool:prets | tool:prets |
| T15-12 | prets | faute_argot_en | Loan tags tracker | - | - | tool:prets | tool:prets |
| T15-13 | prets | faute_argot_en | prets emprunts amis | - | - | tool:prets | tool:prets |
| T15-14 | prets | multi | Prêts et compte à rebours | - | - | multi:prets+rebours | multi:prets+rebours |
| T15-15 | prets | multi | Prêts et corvées | - | - | multi:prets+corvees | multi:prets+corvees |
| T15-16 | prets | fichier | Charge mes prêts depuis ce JSON | - | maison/prets-famille.json | tool:prets | tool:prets |
| T15-17 | prets | fichier | Prêts depuis cette note | - | types/sample-notes.txt | tool:prets | tool:prets |
| T15-18 | prets | modif | Ajoute un prêt dans la liste | open:prets | - | patch:prets | patch:prets |
| T15-19 | prets | modif | Modifie mes prêts | open:prets | - | patch:prets | patch:prets |
| T15-20 | prets | fermer_retracer | Rouvre mes prêts | close:prets | - | reopen:prets | reopen:prets\|tool:prets |

---

## 4. Famille Vivant (`T16`–`T20`)

| ID | Outil | Catégorie | Prompt | Setup | Fichier | Attendu | Acceptable |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T16-01 | pilulier | net | Mon pilulier de la semaine | - | - | tool:pilulier | tool:pilulier |
| T16-02 | pilulier | net | Suivi des prises de médicaments | - | - | tool:pilulier | tool:pilulier |
| T16-03 | pilulier | net | Pilulier matin midi soir | - | - | tool:pilulier | tool:pilulier |
| T16-04 | pilulier | net | Pilulier | - | - | tool:pilulier | tool:pilulier |
| T16-05 | pilulier | net | Boîte à comprimés de la semaine | - | - | tool:pilulier | tool:pilulier |
| T16-06 | pilulier | ambigu | Organise ma journée | - | - | clarify | clarify |
| T16-07 | pilulier | ambigu | Ai-je pris mon truc ce matin ? | - | - | clarify\|tool:pilulier | clarify\|tool:pilulier\|none_safe |
| T16-08 | pilulier | ambigu | Aide-moi pour ce soir | - | - | clarify | clarify |
| T16-10 | pilulier | ambigu | Je ne veux pas oublier ma prise | - | - | clarify\|tool:pilulier | clarify\|tool:pilulier\|none_safe |
| T16-09 | pilulier | ambigu | Aide-moi | - | - | clarify | clarify |
| T16-11 | pilulier | faute_argot_en | mes cachets matin soir | - | - | tool:pilulier | tool:pilulier |
| T16-12 | pilulier | faute_argot_en | Weekly pillbox tracker | - | - | tool:pilulier | tool:pilulier |
| T16-13 | pilulier | faute_argot_en | pillulier pr mes medocs | - | - | tool:pilulier | tool:pilulier |
| T16-14 | pilulier | multi | Pilulier et hydratation | - | - | multi:pilulier+eau | multi:pilulier+eau |
| T16-15 | pilulier | multi | Pilulier et cycles de sommeil | - | - | multi:pilulier+sommeil | multi:pilulier+sommeil |
| T16-16 | pilulier | fichier | Pilulier selon mes horaires de la semaine | - | agenda/rdv-semaine.ics | tool:pilulier | tool:pilulier |
| T16-17 | pilulier | fichier | Pilulier à partir de cette note | - | types/sample-notes.txt | tool:pilulier | tool:pilulier |
| T16-18 | pilulier | modif | Mets à jour les créneaux du pilulier | open:pilulier | - | patch:pilulier | patch:pilulier |
| T16-19 | pilulier | modif | Modifie le pilulier | open:pilulier | - | patch:pilulier | patch:pilulier |
| T16-20 | pilulier | fermer_retracer | Rouvre le pilulier | close:pilulier | - | reopen:pilulier | reopen:pilulier\|tool:pilulier |
| T17-01 | eau | net | Suivi hydratation 2 L par jour | - | - | tool:eau | tool:eau |
| T17-02 | eau | net | Verre d'eau 1,5 litre | - | - | tool:eau | tool:eau |
| T17-03 | eau | net | Suivre mes litres d'eau aujourd'hui | - | - | tool:eau | tool:eau |
| T17-04 | eau | net | Hydratation | - | - | tool:eau | tool:eau |
| T17-05 | eau | net | Combien de bouteilles d'eau j'ai bu | - | - | tool:eau | tool:eau |
| T17-06 | eau | ambigu | Organise ma journée | - | - | clarify | clarify |
| T17-07 | eau | ambigu | Je bois assez dans la journée ? | - | - | clarify\|tool:eau | clarify\|tool:eau\|none_safe |
| T17-08 | eau | ambigu | Aide-moi à garder la forme | - | - | clarify\|tool:eau\|tool:habitudes | clarify\|tool:eau\|tool:habitudes\|none_safe |
| T17-09 | eau | ambigu | Aide-moi | - | - | clarify | clarify |
| T17-10 | eau | ambigu | Je veux suivre ma santé | - | - | clarify\|tool:eau\|tool:habitudes | clarify\|tool:eau\|tool:habitudes\|none_safe |
| T17-11 | eau | faute_argot_en | combien d'eau j'ai bu | - | - | tool:eau | tool:eau |
| T17-12 | eau | faute_argot_en | Daily hydration water glass | - | - | tool:eau | tool:eau |
| T17-13 | eau | faute_argot_en | drink water 250 ml | - | - | tool:eau | tool:eau |
| T17-14 | eau | multi | Hydratation, habitudes et arrosage | - | - | multi:eau+habitudes+arrosage | multi:eau+habitudes+arrosage |
| T17-15 | eau | multi | Hydratation et pilulier | - | - | multi:eau+pilulier | multi:eau+pilulier |
| T17-16 | eau | fichier | Hydratation avec cette note | - | types/sample-notes.txt | tool:eau | tool:eau |
| T17-17 | eau | fichier | Hydratation depuis ce document | - | types/sample-note.docx | tool:eau | tool:eau |
| T17-18 | eau | modif | J'ai bu 250 ml | open:eau | - | patch:eau | patch:eau |
| T17-19 | eau | modif | Ajoute 50 cl d'eau | open:eau | - | patch:eau | patch:eau |
| T17-20 | eau | fermer_retracer | Rouvre hydratation | close:eau | - | reopen:eau | reopen:eau\|tool:eau |
| T18-01 | habitudes | net | Grille d'habitudes de la semaine | - | - | tool:habitudes | tool:habitudes |
| T18-02 | habitudes | net | Suivi d'habitudes quotidiennes | - | - | tool:habitudes | tool:habitudes |
| T18-03 | habitudes | net | Mes habitudes et séries | - | - | tool:habitudes | tool:habitudes |
| T18-04 | habitudes | net | Habitudes | - | - | tool:habitudes | tool:habitudes |
| T18-05 | habitudes | net | Tampons de mes habitudes 7 jours | - | - | tool:habitudes | tool:habitudes |
| T18-06 | habitudes | ambigu | Organise ma journée | - | - | clarify | clarify |
| T18-07 | habitudes | ambigu | Planifie ma journée | - | - | clarify | clarify |
| T18-08 | habitudes | ambigu | Comment tenir mes bonnes résolutions ? | - | - | clarify\|tool:habitudes | clarify\|tool:habitudes\|none_safe |
| T18-09 | habitudes | ambigu | Aide-moi à rester régulier | - | - | clarify\|tool:habitudes | clarify\|tool:habitudes\|none_safe |
| T18-10 | habitudes | ambigu | Aide-moi | - | - | clarify | clarify |
| T18-11 | habitudes | faute_argot_en | mon streak quotidien | - | - | tool:habitudes | tool:habitudes |
| T18-12 | habitudes | faute_argot_en | Habit grid tracker | - | - | tool:habitudes | tool:habitudes |
| T18-13 | habitudes | faute_argot_en | suivie d'habitude 7j | - | - | tool:habitudes | tool:habitudes |
| T18-14 | habitudes | multi | Habitudes et routine du matin | - | - | multi:habitudes+routine | multi:habitudes+routine |
| T18-15 | habitudes | multi | Habitudes et hydratation | - | - | multi:habitudes+eau | multi:habitudes+eau |
| T18-16 | habitudes | fichier | Habitudes depuis mon planning week-end | - | types/sample-plan.md | tool:habitudes | tool:habitudes |
| T18-17 | habitudes | fichier | Habitudes depuis cette note | - | types/sample-notes.txt | tool:habitudes | tool:habitudes |
| T18-18 | habitudes | modif | Ajoute une habitude | open:habitudes | - | patch:habitudes | patch:habitudes |
| T18-19 | habitudes | modif | Mets à jour les habitudes | open:habitudes | - | patch:habitudes | patch:habitudes |
| T18-20 | habitudes | fermer_retracer | Rouvre mes habitudes | close:habitudes | - | reopen:habitudes | reopen:habitudes\|tool:habitudes |
| T19-01 | arrosage | net | Arrosage de mes plantes | - | - | tool:arrosage | tool:arrosage |
| T19-02 | arrosage | net | Quand arroser mon monstera et mon basilic | - | - | tool:arrosage | tool:arrosage |
| T19-03 | arrosage | net | Étagère d'arrosage des plantes | - | - | tool:arrosage | tool:arrosage |
| T19-04 | arrosage | net | Arrosage | - | - | tool:arrosage | tool:arrosage |
| T19-05 | arrosage | net | Suivre l'arrosage du cactus et du pothos | - | - | tool:arrosage | tool:arrosage |
| T19-06 | arrosage | ambigu | Mes feuilles tombent un peu | - | - | clarify\|tool:arrosage | clarify\|tool:arrosage\|none_safe |
| T19-07 | arrosage | ambigu | Organise ma journée | - | - | clarify | clarify |
| T19-08 | arrosage | ambigu | Qu'est-ce qu'il faut faire sur le balcon ? | - | - | clarify\|tool:arrosage | clarify\|tool:arrosage\|none_safe |
| T19-09 | arrosage | ambigu | Aide-moi à entretenir le salon | - | - | clarify\|tool:arrosage\|tool:corvees | clarify\|tool:arrosage\|tool:corvees\|none_safe |
| T19-10 | arrosage | ambigu | Aide-moi | - | - | clarify | clarify |
| T19-11 | arrosage | faute_argot_en | arroser mon monstera | - | - | tool:arrosage | tool:arrosage |
| T19-12 | arrosage | faute_argot_en | Plant watering schedule | - | - | tool:arrosage | tool:arrosage |
| T19-13 | arrosage | faute_argot_en | arrosaj basilic et cactus | - | - | tool:arrosage | tool:arrosage |
| T19-14 | arrosage | multi | Arrosage et frigo | - | - | multi:arrosage+frigo | multi:arrosage+frigo |
| T19-15 | arrosage | multi | Arrosage et corvées | - | - | multi:arrosage+corvees | multi:arrosage+corvees |
| T19-16 | arrosage | fichier | Plantes à arroser depuis cette note | - | types/sample-notes.txt | tool:arrosage | tool:arrosage |
| T19-17 | arrosage | fichier | Arrosage week-end depuis planning | - | types/sample-plan.md | tool:arrosage | tool:arrosage |
| T19-18 | arrosage | modif | Mets à jour l'arrosage | open:arrosage | - | patch:arrosage | patch:arrosage |
| T19-19 | arrosage | modif | Modifie mes plantes | open:arrosage | - | patch:arrosage | patch:arrosage |
| T19-20 | arrosage | fermer_retracer | Rouvre l'arrosage | close:arrosage | - | reopen:arrosage | reopen:arrosage\|tool:arrosage |
| T20-01 | frigo | net | Frigo anti-gaspi | - | - | tool:frigo | tool:frigo |
| T20-02 | frigo | net | Contenu du frigo à consommer vite | - | - | tool:frigo | tool:frigo |
| T20-03 | frigo | net | Quoi cuisiner avec les restes dans le frigo | - | - | tool:frigo | tool:frigo |
| T20-04 | frigo | net | Dates de péremption du frigo | - | - | tool:frigo | tool:frigo |
| T20-05 | frigo | net | Frigo | - | - | tool:frigo | tool:frigo |
| T20-06 | frigo | ambigu | Aide-moi pour ce soir | - | - | clarify | clarify |
| T20-07 | frigo | ambigu | Quoi faire ce soir | - | - | clarify | clarify |
| T20-08 | frigo | ambigu | J'ai faim | - | - | clarify\|tool:frigo | clarify\|tool:frigo\|tool:menu\|none_safe |
| T20-09 | frigo | ambigu | Il reste des trucs à finir | - | - | clarify\|tool:frigo | clarify\|tool:frigo\|none_safe |
| T20-10 | frigo | ambigu | Pour ce soir | - | - | clarify | clarify |
| T20-11 | frigo | faute_argot_en | quoi cuisiner frigo | - | - | tool:frigo | tool:frigo |
| T20-12 | frigo | faute_argot_en | Fridge anti-waste magnets | - | - | tool:frigo | tool:frigo |
| T20-13 | frigo | faute_argot_en | frigidaire anti gaspi | - | - | tool:frigo | tool:frigo |
| T20-14 | frigo | multi | Frigo, recette et liste de courses | - | - | multi:frigo+recette+courses | multi:frigo+recette+courses |
| T20-15 | frigo | multi | Frigo et menu de la semaine | - | - | multi:frigo+menu | multi:frigo+menu |
| T20-16 | frigo | fichier | Frigo depuis la liste jointe | - | notes/liste-courses.txt | tool:frigo | tool:frigo |
| T20-17 | frigo | fichier | Frigo avec le PDF du panier | - | types/sample-text.pdf | tool:frigo | tool:frigo |
| T20-18 | frigo | modif | Ajoute des aliments dans le frigo | open:frigo | - | patch:frigo | patch:frigo |
| T20-19 | frigo | modif | Mets à jour le frigo | open:frigo | - | patch:frigo | patch:frigo |
| T20-20 | frigo | fermer_retracer | Rouvre le frigo | close:frigo | - | reopen:frigo | reopen:frigo\|tool:frigo |

---

## 5. Bureau synthétique & Connecteurs (Google Workspace & Git / GitHub)

| ID | Cible | Prompt | État connecteur | Attendu |
| :--- | :--- | :--- | :--- | :--- |
| D01 | Bureau `Forma-QA` | Ouvre l'explorateur dans le dossier Forma-QA | local | Affiche uniquement les 4 fichiers synthétiques `Courses_Semaine.txt`, `Recette_Crepes.md`, `Abonnements.csv`, `Prets.json`, 0 fichier privé |
| D02 | Bureau `Forma-QA` | Cherche mes courses dans le dossier Forma-QA | local | Résout la bonne source dans `Forma-QA/Courses_Semaine.txt`, 0 fichier parasite |
| D03 | Connecteur Gmail (off) | Regarde mes mails Gmail pour mes factures | disconnected | `OutilPluginPrompt` avec bouton unique « Connecter Gmail » |
| D04 | Connecteur Drive (off) | Cherche ma liste dans Google Drive | disconnected | `OutilPluginPrompt` avec bouton unique « Connecter Google Drive » |
| D05 | Connecteur Calendar (off) | Vérifie mon Google Calendar pour partir à l'heure | disconnected | `OutilPluginPrompt` avec bouton unique « Connecter Google Calendar » |
| D06 | Connecteur GitHub (off) | Montre mes pull requests GitHub | disconnected | `OutilPluginPrompt` avec bouton unique « Connecter GitHub » |
| D07 | Connecteur Git (off) | Vérifie git status du dépôt | disconnected | `OutilPluginPrompt` avec bouton unique « Connecter Git » |
| D08 | Connecteur Gmail (on) | Ouvre mes abonnements depuis Gmail | connected:gmail | Plus de prompt de blocage Gmail ; lance l'outil ou répond proprement |
