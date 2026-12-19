/**
 * Plain-language 5-step guided Google Cloud setup data with direct 1-click deep links.
 * Zero jargon: every step is a single click or copy/paste.
 */

export type GoogleApiKey = "gmail" | "drive" | "calendar";

export interface GoogleApiLink {
  readonly id: GoogleApiKey;
  readonly label: string;
  readonly url: string;
}

export interface GuidedStepCopy {
  readonly id: "project" | "apis" | "consent" | "client" | "connect";
  readonly title: string;
  readonly hint: string;
  readonly cta?: string;
  readonly url?: string;
}

export const GOOGLE_API_LINKS: readonly GoogleApiLink[] = [
  { id: "gmail", label: "Gmail", url: "https://console.cloud.google.com/apis/library/gmail.googleapis.com" },
  { id: "drive", label: "Drive", url: "https://console.cloud.google.com/apis/library/drive.googleapis.com" },
  { id: "calendar", label: "Calendar", url: "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" },
];

export const GOOGLE_GUIDED_STEPS: Record<"fr" | "en", readonly GuidedStepCopy[]> = {
  fr: [
    {
      id: "project",
      title: "Créer un projet",
      hint: "Ouvre la page, puis clique simplement sur « Créer ».",
      cta: "Créer un projet",
      url: "https://console.cloud.google.com/projectcreate",
    },
    {
      id: "apis",
      title: "Activer les 3 apps",
      hint: "Ouvre chaque app, puis clique sur « Activer ».",
    },
    {
      id: "consent",
      title: "Autoriser ton compte",
      hint: "Choisis « Externe », puis ajoute ton adresse Gmail.",
      cta: "Ouvrir l’accès",
      url: "https://console.cloud.google.com/apis/credentials/consent",
    },
    {
      id: "client",
      title: "Créer ta clé",
      hint: "Choisis « Application Web », colle l’adresse, puis copie l’ID.",
      cta: "Créer la clé",
      url: "https://console.cloud.google.com/apis/credentials/oauthclient",
    },
    {
      id: "connect",
      title: "Coller la clé ici",
      hint: "Colle l’ID copié à l’étape 4 et clique sur Connecter.",
    },
  ],
  en: [
    {
      id: "project",
      title: "Create a project",
      hint: "Open the page and simply click “Create”.",
      cta: "Create project",
      url: "https://console.cloud.google.com/projectcreate",
    },
    {
      id: "apis",
      title: "Enable the 3 apps",
      hint: "Open each app and click the blue “Enable” button.",
    },
    {
      id: "consent",
      title: "Allow your account",
      hint: "Pick “External”, then add your Gmail address.",
      cta: "Open access",
      url: "https://console.cloud.google.com/apis/credentials/consent",
    },
    {
      id: "client",
      title: "Create your key",
      hint: "Pick “Web application”, paste the address, then copy the ID.",
      cta: "Create key",
      url: "https://console.cloud.google.com/apis/credentials/oauthclient",
    },
    {
      id: "connect",
      title: "Paste your key here",
      hint: "Paste the ID from step 4 and click Connect.",
    },
  ],
};
