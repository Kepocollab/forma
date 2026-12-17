/** A fictional Google Drive for the demo. Everything here is invented. */
export const DRIVE_FILES = [
  { name: "Budget 2027.gsheet", folder: "Finances", edited: "2026-12-12", text: "Revenus nets 2 684 €/mois. Loyer 950 € → 1 010 € en février 2027. Épargne visée : 400 €/mois. Vacances Lisbonne : 620 € (vol 289 €, logement 240 €, sur place 91 €)." },
  { name: "Portfolio — études de cas.gdoc", folder: "Candidatures", edited: "2026-12-11", text: "Trois études de cas : refonte Atelier Lumen (+38 % de demandes de devis), appli de covoiturage (tests avec 12 utilisateurs), design system Pixelle (48 composants). À préparer pour l'entretien Nordis du 16/12." },
  { name: "CV Alex Martin 2026.pdf", folder: "Candidatures", edited: "2026-11-28", text: "Product Designer, 6 ans d'expérience. Figma, prototypage, recherche utilisateur, design systems. Anglais courant." },
  { name: "Checklist déménagement.gdoc", folder: "Maison", edited: "2026-10-03", text: "Bail renouvelé ou non avant le 10 janvier. Comparer 3 appartements. Préavis : 1 mois en zone tendue." },
  { name: "Lisbonne — idées.gdoc", folder: "Voyages", edited: "2026-12-09", text: "Alfama, LX Factory, pastéis à Belém, journée à Sintra (train 2,30 €). Réveillon : réserver un restaurant avant le 20/12." },
  { name: "Factures 2026", folder: "Finances", edited: "2026-12-13", text: "Dossier de 14 factures PDF, dont Atelier Lumen 2026-1142 (2 880 € TTC, acompte de 864 € payé)." },
] as const;

export const DRIVE_WORDS = /\b(drive|google docs?|gdocs?|sheets?|slides?|partag\w*|cv|portfolio|budget)\b/i;

export function driveContext(): string {
  return DRIVE_FILES.map((f) => `### ${f.folder} / ${f.name} (modifié le ${f.edited})\n${f.text}`).join("\n\n");
}
