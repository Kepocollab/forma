/** A fictional Google Calendar for the demo. Everything here is invented. */
export const CALENDAR_EVENTS = [
  { when: "2026-12-15 09:30–10:00", title: "Stand-up équipe Pixelle", where: "Visio" },
  { when: "2026-12-15 19:00–20:30", title: "Escalade avec Camille", where: "Salle Bloc Est" },
  { when: "2026-12-16 14:00–15:30", title: "Entretien final Nordis", where: "12 rue des Lilas, Paris 11e" },
  { when: "2026-12-17 12:30–13:30", title: "Déjeuner avec Inès (Atelier Lumen)", where: "Café Oberkampf" },
  { when: "2026-12-18 10:00–11:00", title: "Revue de sprint", where: "Salle Horizon" },
  { when: "2026-12-19 18:00", title: "Rappel : résilier Club Forme+ avant le 20/12", where: "" },
  { when: "2026-12-20", title: "Échéance facture Atelier Lumen (2 016 €)", where: "" },
  { when: "2026-12-24 → 2026-12-26", title: "Noël chez les parents", where: "Lyon" },
  { when: "2026-12-27 07:15", title: "Vol AS4821 Paris-Orly → Lisbonne", where: "Orly" },
  { when: "2027-01-02 19:30", title: "Vol retour AS4826", where: "Lisbonne" },
] as const;

export const CALENDAR_WORDS = /\b(agenda|calendrier|calendar|rendez-vous|rdv|r[ée]unions?|meetings?|[ée]v[ée]nements?|planning|semaine|demain|dispos?|disponible|libre|cr[ée]neaux?)\b/i;

export function calendarContext(): string {
  return CALENDAR_EVENTS.map((e) => `- ${e.when} · ${e.title}${e.where ? ` · ${e.where}` : ""}`).join("\n");
}
