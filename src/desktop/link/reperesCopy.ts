/** Localized user-facing strings for linked-window repères status cards and actions. */
export const REPERES_COPY = {
  fr: {
    downT: "L'IA ne répond pas", downB: "Réessaie, ou ajoute ta clé dans Réglages.",
    quotaT: "Quota IA gratuit atteint", quotaB: "Reset à 00:00 UTC, ou ajoute ta clé dans Réglages.",
    axT: "Autorisation Accessibilité requise", axB: "Active (ou décoche puis recoche) Forma dans Réglages Système › Confidentialité et sécurité › Accessibilité, puis réessaie.",
    noTextT: "Aucun texte lisible", noTextWinB: "Cette app n'expose pas son texte à Windows. Utilise « Coller un texte » dans le menu +.",
    noTextB: "Cette fenêtre n'expose aucun texte lisible. Utilise « Coller un texte » dans le menu +.",
    unsupT: "Lecture non disponible", unsupB: "La lecture directe n'est pas disponible sur cet OS. Utilise « Coller un texte » dans le menu +.",
    offT: "Fenêtre masquée", offB: "Ramène cette fenêtre à l'écran, puis réessaie.",
    readT: "Lecture impossible", readB: "Le pont natif n'a pas pu lire cette fenêtre.",
    retry: "Réessayer", fixed: "Vérifié : plus d'erreur.", still: "Toujours en erreur après le correctif.",
    stale: "Le fichier a changé : patch périmé.", undoBlocked: "Modifié depuis : annulation impossible.",
    gone: "Je ne vois plus cette fenêtre.",
  },
  en: {
    downT: "The AI isn't answering", downB: "Try again, or add your key in Settings.",
    quotaT: "Free AI quota reached", quotaB: "Resets at 00:00 UTC, or add your key in Settings.",
    axT: "Accessibility permission required", axB: "Enable (or toggle off and back on) Forma in System Settings › Privacy & Security › Accessibility, then retry.",
    noTextT: "No readable text", noTextWinB: "This app doesn't expose its text to Windows. Use “Paste text” from the + menu.",
    noTextB: "This window exposes no readable text. Use “Paste text” from the + menu.",
    unsupT: "Reading unavailable", unsupB: "Direct window reading isn't available on this OS. Use “Paste text” from the + menu.",
    offT: "Window hidden", offB: "Bring this window back on screen, then retry.",
    readT: "Couldn't read window", readB: "The native bridge could not read this window.",
    retry: "Retry", fixed: "Checked: no more error.", still: "Still failing after the fix.",
    stale: "The file changed: patch is stale.", undoBlocked: "Changed since: cannot undo.",
    gone: "I can't see this window anymore.",
  },
} as const;
