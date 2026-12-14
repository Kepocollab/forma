import type { ContextLang } from "@/context/types";

export interface ChromeCopy {
  homeAria: string;
  createPlanB: string;
  planBShort: string;
  compare: string;
  compareAria: string;
  exportLabel: string;
  exportAria: string;
  copyShareLink: string;
  copyMarkdown: string;
  downloadMd: string;
  downloadOpenUi: string;
  importOpenUi: string;
  resetAria: string;
  openInspectorAria: string;
  closeInspectorAria: string;
  connectionSettings: string;
  liveActiveTitle: string;
  switchLight: string;
  switchDark: string;
  newTab: string;
  savedWorkspaces: string;
  workspaceActions: string;
  duplicatePlan: string;
  lockDecision: string;
  unlockDecision: string;
  rename: string;
  locked: string;
  exploring: string;
  modified: string;
  addNote: string;
  noteLabel: string;
  notePlaceholder: string;
  save: string;
  refine: string;
  askForma: string;
  patching: string;
  ready: string;
  patchedCount: (n: number) => string;
  stop: string;
  closePrompt: string;
  sendPrompt: string;
  placeholderInstant: string;
  placeholderInstantMobile: string;
  placeholderLive: string;
  placeholderLiveMobile: string;
  placeholderHomeDefault: string;
  placeholderHomeAttached: string;
  homeHeading: string;
  recentLabel: string;
  sourcesLabel: (count: number) => string;
  impactView: string;
  diagramViews: string;
  simulateMessage: string;
  undo: string;
}

const EN_COPY: ChromeCopy = {
  homeAria: "Forma — home",
  createPlanB: "Create Plan B",
  planBShort: "Plan B",
  compare: "Compare",
  compareAria: "Compare saved workspaces",
  exportLabel: "Export",
  exportAria: "Export workspace",
  copyShareLink: "Copy share link",
  copyMarkdown: "Copy Markdown",
  downloadMd: "Download .md",
  downloadOpenUi: "Download .openui",
  importOpenUi: "Import .openui…",
  resetAria: "Reset workspace",
  openInspectorAria: "Open OpenUI Lang inspector",
  closeInspectorAria: "Close OpenUI Lang inspector",
  connectionSettings: "Connection settings",
  liveActiveTitle: "Live engine active — connection settings",
  switchLight: "Light theme",
  switchDark: "Dark theme",
  newTab: "New space",
  savedWorkspaces: "Saved workspaces",
  workspaceActions: "Workspace actions",
  duplicatePlan: "Duplicate this plan",
  lockDecision: "Lock decision",
  unlockDecision: "Unlock decision",
  rename: "Rename",
  locked: "Locked",
  exploring: "Exploring",
  modified: "Modified",
  addNote: "+ Note",
  noteLabel: "Note",
  notePlaceholder: "Why this call? e.g. wait for rates under 5.8%",
  save: "Save",
  refine: "Refine",
  askForma: "Ask Forma",
  patching: "Updating…",
  ready: "Ready",
  patchedCount: (n) => `${n} edits`,
  stop: "Stop",
  closePrompt: "Close prompt",
  sendPrompt: "Send prompt",
  placeholderInstant: '"Lisbon or Tokyo?" or "Japan trip, €4,500"',
  placeholderInstantMobile: "Rent vs buy, trip, sprint…",
  placeholderLive: "Describe the decision you're weighing…",
  placeholderLiveMobile: "Describe a workspace…",
  placeholderHomeDefault: "Describe what you want to work out — or add a file",
  placeholderHomeAttached: "What should it help you decide?",
  homeHeading: "What are you working out?",
  recentLabel: "Recent",
  sourcesLabel: (count) => (count === 1 ? "Source (1)" : `Sources (${count})`),
  impactView: "Impact view",
  diagramViews: "Diagram & views",
  simulateMessage: "Simulate a message",
  undo: "Undo",
};

const FR_COPY: ChromeCopy = {
  homeAria: "Forma — accueil",
  createPlanB: "Créer Plan B",
  planBShort: "Plan B",
  compare: "Comparer",
  compareAria: "Comparer les espaces enregistrés",
  exportLabel: "Exporter",
  exportAria: "Exporter l’espace",
  copyShareLink: "Copier le lien de partage",
  copyMarkdown: "Copier en Markdown",
  downloadMd: "Télécharger .md",
  downloadOpenUi: "Télécharger .openui",
  importOpenUi: "Importer .openui…",
  resetAria: "Réinitialiser l’espace",
  openInspectorAria: "Ouvrir l’inspecteur OpenUI Lang",
  closeInspectorAria: "Fermer l’inspecteur OpenUI Lang",
  connectionSettings: "Paramètres de connexion",
  liveActiveTitle: "Moteur Live actif — paramètres de connexion",
  switchLight: "Thème clair",
  switchDark: "Thème sombre",
  newTab: "Nouvel espace",
  savedWorkspaces: "Espaces enregistrés",
  workspaceActions: "Actions de l’espace",
  duplicatePlan: "Dupliquer cet espace",
  lockDecision: "Verrouiller la décision",
  unlockDecision: "Déverrouiller la décision",
  rename: "Renommer",
  locked: "Verrouillé",
  exploring: "En cours",
  modified: "Modifié",
  addNote: "+ Note",
  noteLabel: "Note",
  notePlaceholder: "Pourquoi ce choix ? Ex. j’attends les tests avant de valider",
  save: "Enregistrer",
  refine: "Affiner",
  askForma: "Demander à Forma",
  patching: "Mise à jour…",
  ready: "Prêt",
  patchedCount: (n) => `${n} modif.`,
  stop: "Arrêter",
  closePrompt: "Fermer la saisie",
  sendPrompt: "Envoyer",
  placeholderInstant: '« Lisbonne ou Tokyo ? » ou « Japon, 4 500 € »',
  placeholderInstantMobile: "Projet, devis, budget…",
  placeholderLive: "Décris la décision que tu pèses…",
  placeholderLiveMobile: "Décris un espace…",
  placeholderHomeDefault: "Dis ce que tu veux clarifier, ou ajoute un fichier",
  placeholderHomeAttached: "Qu’est-ce que ça doit t’aider à trancher ?",
  homeHeading: "Qu’est-ce que tu cherches à savoir\u202F?",
  recentLabel: "Récents",
  sourcesLabel: (count) => (count === 1 ? "Source (1)" : `Sources (${count})`),
  impactView: "Vue impact",
  diagramViews: "Diagramme & vues",
  simulateMessage: "Simuler un message",
  undo: "Annuler",
};

export function getChromeCopy(lang: ContextLang): ChromeCopy {
  return lang === "fr" ? FR_COPY : EN_COPY;
}
