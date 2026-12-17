/**
 * A fictional Gmail mailbox for the hackathon demo. Every person, company and
 * address here is invented (`example.com` / `example.org` are reserved domains).
 */

export type MailFolder = "inbox" | "archive" | "trash" | "spam";

export interface DemoMail {
  id: string;
  folder: MailFolder;
  from: string;
  fromEmail: string;
  subject: string;
  /** ISO date, relative to the demo's "today". */
  date: string;
  unread?: boolean;
  starred?: boolean;
  attachment?: string;
  body: string;
}

export const DEMO_ACCOUNT = { name: "Alex Martin", email: "alex.martin@example.com" } as const;

export const DEMO_MAILBOX: readonly DemoMail[] = [
  {
    id: "m01", folder: "inbox", unread: true, starred: true,
    from: "Atelier Lumen", fromEmail: "facturation@lumen.example.com",
    subject: "Facture n° 2026-1142 — échéance le 20 décembre",
    date: "2026-12-13T09:12:00", attachment: "Facture-2026-1142.pdf",
    body: "Bonjour Alex,\nVeuillez trouver ci-joint la facture n° 2026-1142 pour la refonte du site vitrine : 2 400 € HT (2 880 € TTC). Échéance : 20 décembre 2026. Virement sur le compte habituel, référence LUMEN-1142.\nUn acompte de 30 % a déjà été réglé le 2 novembre, il reste donc 2 016 € TTC à payer.\nMerci et belle journée,\nInès — Atelier Lumen",
  },
  {
    id: "m02", folder: "inbox", unread: true,
    from: "Air Solenne", fromEmail: "reservations@airsolenne.example.com",
    subject: "Votre vol Paris → Lisbonne du 27 décembre est confirmé",
    date: "2026-12-12T18:40:00", attachment: "Carte-embarquement-AS4821.pdf",
    body: "Réservation K7Q2PL confirmée.\nVol AS4821 — dimanche 27 décembre 2026, départ Paris-Orly 07:15, arrivée Lisbonne 08:55 (heure locale).\nRetour AS4826 — samedi 2 janvier 2027, départ 19:30, arrivée 23:05.\nPassager : Alex Martin. Bagage cabine 10 kg inclus, bagage en soute non inclus (+38 € par trajet).\nEnregistrement en ligne ouvert 48 h avant le départ.",
  },
  {
    id: "m03", folder: "inbox",
    from: "Banque Horizon", fromEmail: "alertes@horizon-banque.example.com",
    subject: "Alerte : solde inférieur à 500 €",
    date: "2026-12-11T07:03:00",
    body: "Le solde de votre compte courant ****4471 est de 412,60 € au 11/12/2026.\nPrélèvements à venir cette semaine : loyer 950 € (15/12), assurance habitation 21,40 € (16/12).\nPensez à alimenter votre compte pour éviter des frais de découvert.",
  },
  {
    id: "m04", folder: "inbox", unread: true, starred: true,
    from: "Sofia Renard", fromEmail: "sofia.renard@nordis.example.org",
    subject: "Entretien final — mercredi 16 décembre, 14h",
    date: "2026-12-10T16:25:00",
    body: "Bonjour Alex,\nSuite à nos échanges, nous serions ravis de vous rencontrer pour l'entretien final du poste de Product Designer.\nMercredi 16 décembre à 14h, dans nos locaux au 12 rue des Lilas, 75011 Paris (3e étage). Durée : 1 h 30, avec une étude de cas de 30 minutes.\nFourchette de salaire : 52 à 58 k€ brut annuel, télétravail 2 jours par semaine.\nPouvez-vous me confirmer votre présence d'ici vendredi ?\nSofia Renard — Talent, Nordis",
  },
  {
    id: "m05", folder: "inbox",
    from: "Agence Clés du Marais", fromEmail: "gestion@clesdumarais.example.com",
    subject: "Renouvellement de votre bail — hausse de loyer 2027",
    date: "2026-12-09T11:50:00", attachment: "Avenant-bail-2027.pdf",
    body: "Madame, Monsieur,\nVotre bail arrive à échéance le 31 janvier 2027. Le propriétaire propose un renouvellement de 3 ans avec un loyer révisé de 950 € à 1 010 € charges comprises (indexation IRL + travaux de fenêtres réalisés en septembre).\nMerci de nous retourner l'avenant signé avant le 10 janvier 2027.",
  },
  {
    id: "m06", folder: "inbox",
    from: "Léo (coloc)", fromEmail: "leo.bernard@example.org",
    subject: "Courses + facture internet",
    date: "2026-12-08T21:14:00",
    body: "Yo ! J'ai avancé la facture internet de décembre (39,99 €) et les courses de samedi (86,20 €). Tu me dois la moitié, donc 63,10 €. Pas de stress, quand tu peux. Et on fait quoi pour le réveillon du 31 ?",
  },
  {
    id: "m07", folder: "inbox",
    from: "Mutuelle Alto", fromEmail: "remboursements@alto-sante.example.com",
    subject: "Remboursement de 72,50 € effectué",
    date: "2026-12-06T10:02:00",
    body: "Votre remboursement pour la consultation ophtalmologique du 28/11 a été viré : 72,50 € sur 90,00 € dépensés. Reste à charge : 17,50 €.\nÉquipement optique : il vous reste 150 € de forfait pour 2026, valable jusqu'au 31 décembre.",
  },
  {
    id: "m08", folder: "inbox",
    from: "Newsletter Le Rail", fromEmail: "hello@lerail.example.com",
    subject: "Les 7 outils de productivité qu'on a aimés en 2026",
    date: "2026-12-05T08:00:00",
    body: "Cette semaine : notre sélection d'outils, un guide pour préparer sa revue de fin d'année et une interview sur le travail asynchrone. Désinscription en un clic en bas de cet e-mail.",
  },
  {
    id: "m09", folder: "archive",
    from: "Studio Pixelle", fromEmail: "paie@pixelle.example.com",
    subject: "Bulletin de salaire — novembre 2026",
    date: "2026-11-30T17:30:00", attachment: "Bulletin-2026-11.pdf",
    body: "Votre bulletin de salaire de novembre est disponible. Net à payer : 2 684,12 €, versé le 30/11. Congés restants : 9 jours à poser avant le 31 mai 2027.",
  },
  {
    id: "m10", folder: "archive",
    from: "Maison Ferro", fromEmail: "commandes@maisonferro.example.com",
    subject: "Commande #48213 livrée — lampe Arc laiton",
    date: "2026-11-21T14:45:00",
    body: "Votre commande #48213 (lampe Arc laiton, 189 €) a été livrée le 21/11. Vous disposez de 30 jours pour un retour gratuit, soit jusqu'au 21 décembre 2026.",
  },
  {
    id: "m11", folder: "archive",
    from: "Impôts — espace particulier (démo)", fromEmail: "ne-pas-repondre@impots.example.org",
    subject: "Avis de taxe d'habitation / foncière disponible",
    date: "2026-10-18T09:00:00",
    body: "Votre avis est disponible dans votre espace. Montant : 0 € de taxe d'habitation, redevance audiovisuelle supprimée. Aucun paiement requis.",
  },
  {
    id: "m12", folder: "archive",
    from: "Camille Durand", fromEmail: "camille.durand@example.org",
    subject: "Photos du week-end à Annecy 🏔️",
    date: "2026-09-29T20:11:00",
    body: "Hello ! Voilà le lien vers l'album du week-end. On remet ça au printemps ? Le gîte proposait -15 % si on réserve avant le 1er février.",
  },
  {
    id: "m13", folder: "trash",
    from: "Énergie Claire", fromEmail: "client@energieclaire.example.com",
    subject: "Votre échéancier électricité 2027",
    date: "2026-12-07T12:20:00", attachment: "Echeancier-2027.pdf",
    body: "Nouveau prélèvement mensuel à partir de janvier 2027 : 64 € (contre 58 € en 2026), suite à la hausse du tarif réglementé. Régularisation annuelle de 2026 : remboursement de 23,40 € en janvier.",
  },
  {
    id: "m14", folder: "trash",
    from: "Club Forme+", fromEmail: "abonnement@formeplus.example.com",
    subject: "Votre abonnement sera reconduit le 1er janvier",
    date: "2026-12-03T08:30:00",
    body: "Sans action de votre part, votre abonnement annuel (420 €, soit 35 €/mois) sera reconduit automatiquement le 1er janvier 2027. Résiliation possible jusqu'au 20 décembre depuis votre espace.",
  },
  {
    id: "m15", folder: "trash",
    from: "Air Solenne", fromEmail: "promo@airsolenne.example.com",
    subject: "-30 % sur vos prochains vols d'hiver",
    date: "2026-11-25T10:00:00",
    body: "Code HIVER30 valable jusqu'au 15 décembre sur une sélection de destinations.",
  },
  {
    id: "m16", folder: "spam",
    from: "Service Colis", fromEmail: "suivi@colis-livraison.example.net",
    subject: "Votre colis est bloqué — frais de 1,99 € à régler",
    date: "2026-12-12T03:41:00",
    body: "Votre colis ne peut être livré. Réglez 1,99 € de frais de douane via le lien. (Message frauduleux typique : l'expéditeur n'est pas un transporteur connu.)",
  },
];

export const FOLDER_LABEL: Record<MailFolder, { fr: string; en: string }> = {
  inbox: { fr: "Boîte de réception", en: "Inbox" },
  archive: { fr: "Archives", en: "Archive" },
  trash: { fr: "Corbeille", en: "Trash" },
  spam: { fr: "Spam", en: "Spam" },
};
