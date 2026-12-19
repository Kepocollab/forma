/**
 * Built-in editable synthetic demo fixtures — zero local paths, zero personal data,
 * zero confidential tokens. Clearly tagged as synthetic examples.
 */

export const SYNTHETIC_DEMO_TAG = "Exemple synthétique modifiable";

export const SAMPLE_LAUNCH_BRIEF =
  "Lancement de la bêta\n" +
  "Tests du 15 au 22 mai 2027 inclus. Prévoir ensuite deux jours pour préparer le lancement. " +
  "Publication le lendemain de la fin de la préparation. Objectif de sortie le 25 mai 2027. " +
  "La publication doit attendre la fin des tests et de la préparation.";

export const SAMPLE_LAUNCH_BRIEF_EN =
  "Beta launch\n" +
  "Testing runs May 15 through May 22, 2027. Allow two days afterward to prepare the launch. " +
  "Publish the day after preparation finishes. Target release date: May 25, 2027. " +
  "Publishing must wait until both testing and preparation are complete.";

export const getSampleLaunchBrief = (lang: "fr" | "en"): string =>
  lang === "fr" ? SAMPLE_LAUNCH_BRIEF : SAMPLE_LAUNCH_BRIEF_EN;

export const SAMPLE_LAUNCH_MESSAGE =
  "Équipe QA · 09:42\n" +
  "On a trouvé un bug sur mobile. Il nous faut deux jours de tests en plus. On tient toujours le 25 ?";

export const SAMPLE_QUOTES_CSV = [
  "Fournisseur;Prix HT (€);Livraison (€);Installation (€);Délai (jours);Garantie",
  "Atelier;980,50;60,00;120,00;12;24 mois",
  "Studio;940,00;45,00;150,00;10;24 mois",
  "Collectif;1 050,00;0,00;90,00;15;36 mois",
].join("\n");

export const SAMPLE_QUOTES_UPDATE =
  "Le fournisseur Studio ajoute 80 € de livraison. Les frais d’installation restent inchangés.";

export const SAMPLE_ACTIVITY_CSV = [
  "Séance,Durée (min),Statut",
  "Course,35,Terminé",
  "Mobilité,15,Terminé",
  "Endurance,50,À faire",
  "Repos,0,À faire",
].join("\n");

export interface SampleFixtureDescriptor {
  id: "launch-brief" | "launch-message" | "quotes-csv" | "quotes-update" | "activity-csv";
  title: string;
  tag: string;
  kind: "text" | "csv";
  content: string;
}

export const SAMPLE_FIXTURES: readonly SampleFixtureDescriptor[] = [
  {
    id: "launch-brief",
    title: "Brief lancement bêta",
    tag: SYNTHETIC_DEMO_TAG,
    kind: "text",
    content: SAMPLE_LAUNCH_BRIEF,
  },
  {
    id: "launch-message",
    title: "Message équipe QA",
    tag: SYNTHETIC_DEMO_TAG,
    kind: "text",
    content: SAMPLE_LAUNCH_MESSAGE,
  },
  {
    id: "quotes-csv",
    title: "Devis fournisseurs.csv",
    tag: SYNTHETIC_DEMO_TAG,
    kind: "csv",
    content: SAMPLE_QUOTES_CSV,
  },
  {
    id: "quotes-update",
    title: "Mise à jour livraison Studio",
    tag: SYNTHETIC_DEMO_TAG,
    kind: "text",
    content: SAMPLE_QUOTES_UPDATE,
  },
  {
    id: "activity-csv",
    title: "Semaine sport.csv",
    tag: SYNTHETIC_DEMO_TAG,
    kind: "csv",
    content: SAMPLE_ACTIVITY_CSV,
  },
] as const;
