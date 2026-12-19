import type { ContextLang, FactOrigin, SourceKind } from "@/context/types";

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

/** Splits a message into plain and highlighted segments (case-insensitive first match). */
export function splitHighlightQuote(message: string, quote: string): HighlightSegment[] {
  const needle = quote.trim();
  if (!needle) return [{ text: message, highlighted: false }];
  const lowerMsg = message.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const idx = lowerMsg.indexOf(lowerNeedle);
  if (idx === -1) return [{ text: message, highlighted: false }];
  const segments: HighlightSegment[] = [];
  if (idx > 0) segments.push({ text: message.slice(0, idx), highlighted: false });
  segments.push({ text: message.slice(idx, idx + needle.length), highlighted: true });
  const tail = message.slice(idx + needle.length);
  if (tail) segments.push({ text: tail, highlighted: false });
  return segments;
}

/** Formats Euro cents cleanly with tabular spacing: 113550 -> "1 135,50 €" (FR) / "€1,135.50" (EN). */
export function formatCents(cents: number, lang: ContextLang): string {
  const abs = Math.abs(cents) / 100;
  const hasDecimals = Math.abs(cents) % 100 !== 0;
  const formatted = abs.toLocaleString(lang === "fr" ? "fr-FR" : "en-US", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  const sign = cents < 0 ? "−" : "";
  return lang === "fr" ? `${sign}${formatted}\u00a0€` : `${sign}€${formatted}`;
}

export function formatSignedCents(cents: number, lang: ContextLang): string {
  const sign = cents > 0 ? "+" : cents < 0 ? "−" : "";
  return `${sign}${formatCents(Math.abs(cents), lang)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function formatShortDate(iso: string, lang: ContextLang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

export function formatOriginBadge(origin: FactOrigin, lang: ContextLang): string {
  if (origin === "observed") return lang === "fr" ? "Document" : "Document";
  if (origin === "calculated") return lang === "fr" ? "Calcul" : "Calculated";
  if (origin === "user") return lang === "fr" ? "Mon hypothèse" : "My assumption";
  return lang === "fr" ? "Mon hypothèse" : "My assumption";
}

export function formatSourceKindLabel(kind: SourceKind, lang: ContextLang): string {
  switch (kind) {
    case "pdf": return "PDF";
    case "csv": return "CSV";
    case "image": return "Image";
    case "video": return lang === "fr" ? "Vidéo" : "Video";
    case "audio": return "Audio";
    case "code": return "Code";
    case "doc": return "Document";
    case "markdown": return "Markdown";
    case "workspace": return lang === "fr" ? "Espace" : "Workspace";
    case "text": return lang === "fr" ? "Texte" : "Text";
  }
}

export function formatRelativeDate(value: number | string | undefined, lang: ContextLang): string {
  if (value === undefined) return "";
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return typeof value === "string" ? value : "";
  return date.toLocaleDateString(lang === "fr" ? "fr-FR" : "en-US", {
    day: "numeric",
    month: "short",
  });
}

export function getImpactCopy(lang: ContextLang) {
  const fr = lang === "fr";
  return {
    eyebrowReady: fr ? "Sortie prévue" : "Planned release",
    eyebrowPreview: fr ? "Simulation" : "Simulation",
    eyebrowApplied: fr ? "Sortie mise à jour" : "Updated release",
    eyebrowStale: fr ? "Plan modifié" : "Plan changed",
    onTime: fr ? "À temps" : "On time",
    briefInitial: fr ? "Brief initial" : "Original brief",
    myAssumption: fr ? "Mon hypothèse" : "My assumption",
    statusReady: fr ? "Message collé" : "Pasted message",
    statusPreview: fr ? "Aperçu" : "Preview",
    statusApplied: fr ? "Appliqué" : "Applied",
    statusStale: fr ? "À recalculer" : "Out of date",
    seeImpact: fr ? "Voir l’impact" : "See impact",
    backToPlan: fr ? "Revenir au plan" : "Back to plan",
    backToQuotes: fr ? "Revenir au comparatif" : "Back to comparison",
    savePlanB: fr ? "Garder en Plan B" : "Save as Plan B",
    moreActions: fr ? "Plus d’actions" : "More actions",
    apply: fr ? "Appliquer" : "Apply",
    applying: fr ? "Application…" : "Applying…",
    undoUpdate: fr ? "Annuler la mise à jour" : "Undo update",
    recalculate: fr ? "Recalculer" : "Recalculate",
    staleNotice: fr
      ? "Le plan ou la source a changé depuis cet aperçu."
      : "The plan or source changed since this preview.",
    gapLabel: fr ? "Écart" : "Gap",
    winnerLabel: fr ? "Meilleure offre" : "Best offer",
    resolvePrompt: fr
      ? "Choisissez l’interprétation avant la simulation."
      : "Choose the interpretation before simulating.",
    contradictionTitle: fr ? "Deux passages se contredisent" : "Two passages disagree",
    ambiguityTitle: fr ? "Passage à préciser" : "Passage needs clarification",
    simulateChoice: fr ? "Simuler ce choix" : "Simulate this choice",
    taskChoiceLabel: fr ? "Tâche concernée" : "Target task",
    deltaChoiceLabel: fr ? "Durée ajoutée" : "Added duration",
  };
}

export function getSourceCopy(lang: ContextLang) {
  const fr = lang === "fr";
  return {
    attachAria: fr ? "Ajouter une source locale" : "Attach a local source",
    addFile: fr ? "Ajouter un fichier" : "Add a file",
    pasteExcerpt: fr ? "Coller un extrait" : "Paste an excerpt",
    fromWorkspace: fr ? "Depuis un espace" : "From a workspace",
    trySampleBrief: fr ? "Essayer avec un brief" : "Try with a sample brief",
    useAsSource: fr ? "Utiliser comme source" : "Use as source",
    dismiss: fr ? "Ignorer" : "Dismiss",
    removeSource: fr ? "Retirer la source" : "Remove source",
    retrySource: fr ? "Réessayer" : "Retry",
    pasteModalTitle: fr ? "Coller un extrait" : "Paste an excerpt",
    pasteTitleLabel: fr ? "Titre ou auteur (facultatif)" : "Title or author (optional)",
    pasteTitlePlaceholder: fr ? "Ex. Camille · Slack" : "e.g. Alex · Message",
    pasteBodyLabel: fr ? "Contenu" : "Content",
    pasteBodyPlaceholder: fr ? "Collez un message, un brief ou des notes…" : "Paste a message, brief, or notes…",
    addSourceCta: fr ? "Ajouter la source" : "Add source",
    cancel: fr ? "Annuler" : "Cancel",
    back: fr ? "Retour" : "Back",
    close: fr ? "Fermer" : "Close",
    keepOnDevice: fr ? "Conserver l’original sur cet appareil" : "Keep original on this device",
    keepOnDeviceNote: fr
      ? "Décoché : conservé en mémoire uniquement pour cette session."
      : "Unchecked: kept in session memory only.",
    reattachSource: fr ? "Rattacher la source" : "Reattach source",
    removeDraft: fr ? "Retirer du brouillon" : "Remove from draft",
    forgetSource: fr ? "Oublier la source" : "Forget source",
    forgetNote: fr
      ? "Supprime l’original local tout en gardant vos valeurs validées."
      : "Purges the local original while keeping validated values.",
    detachedTitle: fr ? "Original non conservé après rechargement" : "Original not kept after reload",
    workspacesEmpty: fr ? "Aucun autre espace local disponible." : "No other local workspaces available.",
    workspacesTitle: fr ? "Espaces locaux" : "Local workspaces",
    pagesSelected: (n: number, total: number) =>
      fr ? `${n}/${total} pages incluses` : `${n}/${total} pages included`,
    colsSelected: (n: number, total: number) =>
      fr ? `${n}/${total} colonnes incluses` : `${n}/${total} columns included`,
    ocrNotice: fr
      ? "OCR local indisponible dans ce navigateur : confirmez le texte de la zone."
      : "Local OCR unavailable here: confirm the text in the selected area.",
    confirmRegionText: fr ? "Confirmer le texte de la zone" : "Confirm region text",
    workspaceUpdated: fr ? "Cet espace source a évolué depuis l’import." : "This source workspace changed since import.",
    viewChanges: fr ? "Voir les changements" : "View changes",
  };
}
