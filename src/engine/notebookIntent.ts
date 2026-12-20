/**
 * Intent detection and OpenUI program builder for NotebookBoard.
 * Recognizes both explicit notebook requests AND ambiguous drafting / brain-dump /
 * meeting-prep / study-note prompts while never stealing structured instruments.
 */

const plain = (text: string): string =>
  text.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Structured tools that own their own native instrument and must not be hijacked. */
const STRUCTURED_EXCLUDE =
  /\b(?:vs\.?|versus|compar(?:e|er|aison)|meilleur choix|budget|devis|depenses?|quote|quotes|gantt|jalon|floor ?plan|plan de piece|itineraire|moodboard|galerie|gallery|photos?|laptop|thinkpad|ordinateur|pc portable|ram|gpu|cpu)\b|[€$£]|\bm[2²]\b|\bdu\s+\d{1,2}\s+au\s+\d{1,2}\b/i;

/** Hard visual/workspace instruments that stay excluded even beside a notebook word. */
const HARD_NOTEBOOK_EXCLUDE =
  /\b(?:gantt|floor ?plan|plan de piece|moodboard|galerie|gallery|google drive|mon drive|sur drive|gmail)\b|\bm[2²]\b/i;

/** Direct notebook / notes requests (FR & EN). Checklists intentionally excluded for ChecklistBoard. */
const DIRECT_NOTEBOOK =
  /\b(?:note\s*bo+k|carnet|cahier|bloc[- ]?notes?|scratchpad|notepad|journal(?: de bord| intime)?|prise de notes?|prendre des notes?|take notes?|quick notes?|mes notes|un carnet|mon carnet)\b/i;

/** Explicit notebook/notes requests that override topic/currency exclusions (e.g. MacBook €1500). */
const EXPLICIT_NOTEBOOK =
  /\b(?:note\s*bo+k|carnet|cahier|bloc[- ]?notes?|scratchpad|notepad|prise de notes?|prendre des notes?|take notes?|quick notes?|mes notes)\b/i;

/** Ambiguous writing / brainstorming / drafting prompts that never say "notebook". */
const AMBIGUOUS_NOTEBOOK =
  /\b(?:priorities|priority list|time blocks?|plan my \d+ priorities|planifie(?:r)?\s+(?:mes\s+)?\d*\s*priorites?|creneaux|taches?\s*(?:&|et|\/)\s*planning|tasks?\s*(?:&|and|\/)\s*(?:weekly\s+)?plan(?:ning)?|vider ma tete|poser mes idees|idees? en vrac|brain ?dump|brainstorm(?:ing|er)?|jot(?:\s+\S+){0,3}\s+down|brouillon|rough draft|page blanche|blank page|(?:endroit|espace|truc|feuille|support|quelque chose) pour (?:ecrire|noter)|de quoi (?:ecrire|noter)|(?:besoin|envie) d'(?:ecrire|noter)|ecrire quelque part|noter quelque part|(?:somewhere|place|something) to (?:write|jot|note)|need to write|ecrire librement|free ?write|pense[- ]?bete|memo|compte[- ]?rendu|meeting (?:notes?|prep)|notes? de (?:cours|reunion|lecture)|(?:lecture|study) notes?|fiches? de revision|preparer (?:ma|une|mon|le) (?:reunion|entretien|discours|presentation|pitch|interview|cours|expose)|prep(?:are)? (?:for )?(?:my |a )?(?:meeting|interview|talk|speech|pitch|presentation)|structurer mes (?:idees|pensees)|outline my (?:ideas|thoughts)|rediger (?:un |une |mon |ma )?(?:texte|brouillon|discours|pitch|mail|article|notes?)|draft (?:my |a )?(?:thoughts|ideas|talk|speech|pitch|outline|post)|liste d'idees)\b/i;

const FR_HINT =
  /\b(?:je|j'|mon|ma|mes|un|une|des|pour|avec|reunion|idees?|carnet|cahier|brouillon|ecrire|noter|cours|discours|tete|quadrille|pointille|vierge|ligne)\b/i;

export type NotebookPaper = "lined" | "grid" | "dotted" | "blank";

/** Returns true when a prompt (direct OR ambiguous) calls for a live NotebookBoard. */
export function isNotebookIntent(prompt: string): boolean {
  const clean = plain(prompt.trim());
  if (clean.length < 3) return false;
  if (HARD_NOTEBOOK_EXCLUDE.test(clean)) return false;
  if (EXPLICIT_NOTEBOOK.test(clean)) return true;
  if (STRUCTURED_EXCLUDE.test(clean)) return false;
  return DIRECT_NOTEBOOK.test(clean) || AMBIGUOUS_NOTEBOOK.test(clean);
}

function detectPaper(clean: string): NotebookPaper {
  if (/\b(?:grille|quadrille|grid|carreaux)\b/.test(clean)) return "grid";
  return "lined";
}

function detectLang(clean: string): "fr" | "en" {
  return FR_HINT.test(clean) ? "fr" : "en";
}

function starterContent(clean: string, lang: "fr" | "en"): { title: string; lines: string[] } {
  const fr = lang === "fr";
  if (/\b(?:priorit(?:y|ies|es?)|time blocks?|creneaux)\b/.test(clean)) {
    return fr
      ? { title: "Plan de demain", lines: ["3 PRIORITÉS", "[ ] Travail de fond · 09:00", "[ ] Point clé · 11:30", "[ ] Finalisation · 15:00", "• Marge et notes rapides"] }
      : { title: "Tomorrow's plan", lines: ["TOP 3 PRIORITIES", "[ ] Deep work — Priority 1 · 09:00", "[ ] Core review — Priority 2 · 11:30", "[ ] Wrap & ship — Priority 3 · 15:00", "• Buffer & quick notes"] };
  }
  if (/\b(?:reunion|meeting|compte[- ]?rendu)\b/.test(clean)) {
    return fr
      ? { title: "Préparation de réunion", lines: ["ORDRE DU JOUR", "[ ] Clarifier l’objectif principal", "[ ] Valider les prochaines étapes", "• Points à soulever", "• Décisions à acter"] }
      : { title: "Meeting notes", lines: ["AGENDA", "[ ] Align on the core goal", "[ ] Confirm owners and next steps", "• Key discussion points", "• Decisions & follow-ups"] };
  }
  if (/\b(?:idees?|vrac|tete|brain ?dump|brainstorm|pensees|thoughts)\b/.test(clean)) {
    return fr
      ? { title: "Idées en vrac", lines: ["À POSER ICI", "• Première piste à explorer", "• Contrainte ou question ouverte", "[ ] Retenir les 2 meilleures idées"] }
      : { title: "Brain dump", lines: ["RAW IDEAS", "• First angle worth exploring", "• Open question or constraint", "[ ] Pick the top two directions"] };
  }
  if (/\b(?:cours|revision|study|lecture|expose)\b/.test(clean)) {
    return fr
      ? { title: "Notes de cours", lines: ["NOTIONS CLÉS", "• Concept principal et définition", "• Exemple concret à retenir", "[ ] Revoir les points flous"] }
      : { title: "Study notes", lines: ["KEY CONCEPTS", "• Core idea and definition", "• Concrete example to remember", "[ ] Review open questions"] };
  }
  if (/\b(?:discours|pitch|presentation|entretien|interview|talk|speech|rediger|draft)\b/.test(clean)) {
    return fr
      ? { title: "Brouillon de prise de parole", lines: ["STRUCTURE", "• Accroche d’ouverture", "• 3 messages essentiels", "[ ] Répéter la conclusion"] }
      : { title: "Draft outline", lines: ["STRUCTURE", "• Opening hook", "• Three core points", "[ ] Tighten the closing line"] };
  }
  return fr
    ? { title: "Carnet d’atelier", lines: ["PRIORITÉS DU JOUR", "[ ] Poser les points essentiels", "• Idée ou note rapide", "• Suite à creuser"] }
    : { title: "Studio notebook", lines: ["TODAY’S FOCUS", "[ ] Capture the key items", "• Quick thought or note", "• Follow-up to explore"] };
}

/** Builds a valid OpenUI Lang 1.0 program rendering a live NotebookBoard. */
export function buildNotebookProgram(prompt: string, explicitLang?: "fr" | "en"): { id: string; title: string; code: string } {
  const clean = plain(prompt.trim());
  const lang = explicitLang ?? detectLang(clean);
  const paper = detectPaper(clean);
  const { title, lines } = starterContent(clean, lang);
  const code = [
    `root = Surface([nb])`,
    `$notebook = ""`,
    `nb = NotebookBoard(${JSON.stringify(title)}, ${JSON.stringify(paper)}, ${JSON.stringify(lines)}, $notebook, ${JSON.stringify(lang)})`,
  ].join("\n");
  return { id: "notebook", title, code };
}
