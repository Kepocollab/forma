/* Surface language resolution from prompt text and OpenUI string literals (never raw component identifiers). */

export type SurfaceLang = "fr" | "en";

const normalizePlain = (s: string): string =>
  s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const FR_DIACRITIC_RE = /[àâçéèêëîïôùûüœæ]/gi;
const FR_ELISION_RE = /(?:^|[\s([{"'])(?:j|l|d|c|qu|n|s|m|t)'[a-z]/gi;
const FR_WORDS_RE = /\b(?:je|tu|il|elle|nous|vous|mon|ma|mes|ton|ta|tes|un|une|des|le|la|les|du|au|aux|et|ou|entre|contre|pour|avec|sans|sur|dans|ce soir|demain|matin|comparer|comparatif|hesite|choisir|choix|critere|criteres|finaliste|finalistes|prix|duree|temps|cout|confort|trajet|voiture|velo|avion|louer|acheter|meilleur|meilleure|mieux|plutot|quel|quelle|quels|quelles|comment faire|pourquoi|courses|minuteur|minutuer|routine du matin|partir|sommeil|rebours|enveloppes|addition|abonnements|tirelire|kilo|recette|corvees|prets|pilulier|eau|habitudes|arrosage|frigo|vacs|semaine|mois|taches?|notes de|carnet|cahier)\b/gi;

const EN_WORDS_RE = /\b(?:timer|kitchen|morning routine|when (?:to|should i) leave|sleep cycles?|countdown|envelopes?|split (?:the |this |a )?(?:bill|dinner|lunch|check)|subscriptions?|savings jar|unit price|shopping list|grocer(?:y|ies)|weekly menu|meal plan|meals?|recipe|chore wheel|chores|loan tags?|pill ?box|pills?|water glass|drink water|hydration|habit|dashboard|plant watering|fridge|help me|manage my|organize my|capital of|write a poem|lent|holidays?|friends?|priorities|time blocks?|tomorrow|between|minutes?|pasta|stopwatch|notebook|lined|grid|which|better|should|versus|buy|rent|monthly|weekly|cost|speed|weight|value|flexibility|longevity|comparison|finalist|finalists|criteria|criterion|for|with|from|into|about|my|your|our|the|this|that|these|and|or|people|dinner|lunch|trip|move)\b/gi;

function countMatches(text: string, re: RegExp): number {
  const hits = text.match(re);
  return hits ? hits.length : 0;
}

/** Detects `"fr"` or `"en"` when unambiguous linguistic signals are present, otherwise `null`. */
export function detectTextLang(raw: string): SurfaceLang | null {
  if (!raw || !raw.trim()) return null;
  const normalizedQuotes = raw.replace(/[’‘ʼ`´]/g, "'");
  const clean = normalizePlain(raw);
  if (clean.length < 2) return null;

  const frDiacritics = Math.min(3, countMatches(normalizedQuotes, FR_DIACRITIC_RE));
  const frElisions = countMatches(clean, FR_ELISION_RE);
  const frWords = countMatches(clean, FR_WORDS_RE);
  const frScore = frDiacritics + frElisions + frWords;

  const enScore = countMatches(clean, EN_WORDS_RE);

  if (frScore > enScore) return "fr";
  if (enScore > frScore) return "en";
  return null;
}

/** Detects prompt language with explicit fallback (defaults to `"fr"` when unspecified). */
export function detectPromptLang(prompt: string, explicit?: SurfaceLang): SurfaceLang {
  return detectTextLang(prompt) ?? explicit ?? "fr";
}

const QUOTED_LITERAL_RE = /"((?:\\.|[^"\\])*)"/g;
const EXPLICIT_TOOL_LANG_RE = /,\s*"(fr|en)"\s*\)/g;
const ID_LIKE_RE =
  /^(?:[a-z]{1,4}\d+|opt\d+|crit-\w+|custom-\w+|fr|en|lined|grid|month|week|signal|positive|warning|neutral|amber|prussian|terra|forest|verm|ink|guide|stroke|accent|soft|wash|hatch|low|high|horizontal|vertical|cycle|start|step|ok|warn|error|fix|plain|key|good|term|left|right|tie)$/i;
const SVG_PATH_LITERAL_RE =
  /^[Mm]\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[\s,]+[+-]?(?:\d+(?:\.\d+)?|\.\d+)|[+-](?:\d+(?:\.\d+)?|\.\d+)|[LlHhVvCcSsQqTtAaZz])+[MmLlHhVvCcSsQqTtAaZz0-9eE.+\-,\s]*$/;
const EDGE_LITERAL_RE = /^[A-Za-z0-9_.-]+\s*(?:->|=>|→)\s*[A-Za-z0-9_.-]+$/;

/** Extracts only quoted user-visible string literals from OpenUI Lang code (never component/var identifiers). */
export function extractProgramStringLiterals(code: string): string[] {
  if (!code) return [];
  const out: string[] = [];
  QUOTED_LITERAL_RE.lastIndex = 0;
  for (let m = QUOTED_LITERAL_RE.exec(code); m; m = QUOTED_LITERAL_RE.exec(code)) {
    const raw = m[1];
    if (!raw) continue;
    const unescaped = raw.replace(/\\(["\\nrt])/g, (_, ch: string) => (ch === "n" ? " " : ch === "r" ? " " : ch === "t" ? " " : ch)).trim();
    if (unescaped.length >= 2 && !ID_LIKE_RE.test(unescaped) && !SVG_PATH_LITERAL_RE.test(unescaped) && !EDGE_LITERAL_RE.test(unescaped) && !/^https?:\/\//i.test(unescaped)) {
      out.push(unescaped);
    }
  }
  return out;
}

/** Reads an explicit `"fr"` or `"en"` trailing argument emitted on a drawn tool or notebook call, if present. */
export function detectCodeExplicitLang(code: string): SurfaceLang | null {
  if (!code) return null;
  let fr = 0;
  let en = 0;
  EXPLICIT_TOOL_LANG_RE.lastIndex = 0;
  for (let m = EXPLICIT_TOOL_LANG_RE.exec(code); m; m = EXPLICIT_TOOL_LANG_RE.exec(code)) {
    if (m[1] === "fr") fr += 1;
    else if (m[1] === "en") en += 1;
  }
  if (fr > en) return "fr";
  if (en > fr) return "en";
  return null;
}

/**
 * Resolves the display language for a rendered OpenUI surface:
 * 1) Explicit tool `lang` literal in `code` (e.g. `KitchenTimer(..., "fr")`),
 * 2) Unambiguous language of the active user prompt,
 * 3) Unambiguous language of the quoted string literals in `code` (covers reopened saved creations),
 * 4) Fallback app UI language.
 */
export function resolveSurfaceLang(prompt: string, code: string, fallback: SurfaceLang): SurfaceLang {
  const fromExplicit = detectCodeExplicitLang(code);
  if (fromExplicit) return fromExplicit;
  const fromPrompt = detectTextLang(prompt);
  if (fromPrompt) return fromPrompt;
  const literals = extractProgramStringLiterals(code);
  if (literals.length > 0) {
    const fromCode = detectTextLang(literals.join(" "));
    if (fromCode) return fromCode;
  }
  return fallback;
}
