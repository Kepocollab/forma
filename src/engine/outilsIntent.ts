/* Offline-fallback deterministic router for the 20 Outils, mergeStatements patches, and OpenUI repair. */
import { split, tokenize, parseExpression, type ASTNode } from "@openuidev/lang-core";
import { mergeStatements } from "@openuidev/react-lang";
import { formaLibrary } from "@/openui/library";
import { detectPromptLang } from "@/openui/surfaceLang";
import { normalizeOpenUiSyntax } from "./liveRepair";
import { parseFormaProgram } from "./openuiParser";
import {
  ALL_OUTIL_IDS, OUTIL_META, buildClarifyProgram, buildFallbackProgram, buildMultiOutilProgram,
  buildOutilCall, buildOutilProgram, buildPluginProgram, extractOutilArgs,
  type OutilCustomArgs, type OutilId, type OutilLang, type OutilMeta,
} from "./outilsCatalog";
import { isOutilMatchAllowed } from "./outilsIntentGuards";
import { hasRenderableSurface } from "./transport";

export { ALL_OUTIL_IDS, OUTIL_META, buildOutilProgram, buildMultiOutilProgram };
export type { OutilCustomArgs, OutilId, OutilLang, OutilMeta };

export interface RouteOutilOptions {
  /** `"offline"` (default) runs regex fallback; `"live"` bypasses regex routing for the OpenUI model. */
  readonly mode?: "live" | "offline";
  readonly lang?: OutilLang;
  readonly openToolIds?: readonly OutilId[];
  readonly currentCode?: string;
  readonly connectedPlugins?: readonly string[];
  readonly fileContext?: string;
  readonly fileError?: "empty" | "too_large" | "corrupted" | "unreadable";
}

export type OutilRouteResult =
  | { readonly kind: "tool"; readonly toolIds: readonly OutilId[]; readonly code: string; readonly title: string; readonly mode: "create" | "patch" | "reopen"; readonly reply: string }
  | { readonly kind: "clarify"; readonly code: string; readonly title: string; readonly question: string; readonly choices: readonly string[]; readonly reply: string }
  | { readonly kind: "plugin"; readonly plugin: string; readonly code: string; readonly title: string; readonly reply: string }
  | { readonly kind: "out_of_scope"; readonly reply: string }
  | { readonly kind: "none" };

const plain = (s: string): string => s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
export const detectOutilLang = (prompt: string, explicit?: OutilLang): OutilLang => detectPromptLang(prompt, explicit);

const PLUGIN_RULES: ReadonlyArray<readonly [string, string, RegExp]> = [
  ["gmail", "Gmail", /\b(?:gmail|boite mail|mes e-?mails?|mes mails?|courriels? recus?|inbox)\b/],
  ["drive", "Google Drive", /\b(?:google drive|mon drive|sur drive|gdrive|fichier drive)\b/],
  ["calendar", "Google Calendar", /\b(?:google calendar|google agenda|mon agenda google|mon calendrier google)\b/],
];

/** Offline-fallback refusal patterns (`mode: "offline"` only; never used in live mode). */
const OUT_OF_SCOPE_RE = /\b(?:capitale (?:du|de|des|d')|capital of|qui a ecrit|who wrote|combien font|president (?:du|de|des|d')|write a poem|ecris un poeme|tell a joke|raconte une blague|fais un virement|wire money|transfer money|envoie un (?:mail|email|message)|send an? (?:email|message)|supprime mes fichiers|delete my files|eteins l'ordinateur)\b/;
const HANDOFF_RE = /\b(?:carnet|cahier|notebook|scratchpad|notepad|brain ?dump|notes de cours|page blanche|blank page|rent vs buy|louer ou acheter|spatialboard|floor ?plan|m[2²]|projectplan|gantt)\b/;
const REOPEN_RE = /\b(?:rouvre|reouvre|reviens|reopen|restore|reafficher|revenir sur)\b/;
const REFINE_RE = /\b(?:ajoute|rajoute|passe(?:\s+\S+){0,3}\s+a|mets|coupe|retire|enleve|change|modifie|add|remove|set|update|\+\s*\d+|\d+\s*(?:min|ml|cl|%|pers|personnes?|euros?|€)|(?:[01]?\d|2[0-3])\s*[:h]\s*[0-5]\d)\b/;

/** Offline-fallback keyword patterns (`mode: "offline"` only; never used as a live-mode router). */
const OUTIL_PATTERNS: ReadonlyArray<readonly [OutilId, RegExp]> = [
  ["minuteur", /\b(?:minut(?:eur|uer|er)|pomodoro|t(?:i)?mer|chrono(?:metre)?|stopwatch|sablier|cuisson\s+\d+|sonnerie dans \d+|previens[- ]?moi dans \d+\s*min|brule(?:r|nt)?\s+dans\s+\d+\s*min|au four\b.*\d+\s*min|oeufs?\s+\d+\s*min|pates?\b[^.!?]{0,20}\d+\s*min)\b/],
  ["routine", /\b(?:(?:routin(?:e)?|rutin(?:e)?)\s+(?:du\s+matin|matin(?:ale?)?|du\s+reveil|reveil|avant\s+de\s+partir|depart)|(?:morning|wake[- ]?up)\s+routin(?:e)?|(?:mon\s+|un\s+)?reveil(?:\s+(?:a\s+)?\d{1,2}\s*[:h](?:\s*[0-5]\d)?|\b[^.!?]{0,24}\b(?:matin|routine|depart|partir|douche|cafe|petit[- ]?dej))|heure de lever|wake up time|preparer (?:le matin|demain matin|demain entre \d{1,2}h)|douche\b.*\b(?:petit[- ]?dej|partir))\b/],
  ["partir", /\b(?:quand partir|heure de depart|leave when|when (?:to|should i) leave|partir pour|partir\s+a\s+kel\s+heur|decoll(?:e|er)\s+a\s+quelle\s+heure|pars\s+a\s+quelle\s+heure|depart\s+(?:pour|gare|train|aero(?:port)?|rdv|medecin)\b|trajet\b.*\b(?:rdv|rendez[- ]?vous|medecin|dentiste|gare|train)|train\s+a\s+\d{1,2}h|marge trajet)\b/],
  ["sommeil", /\b(?:sommeil|cycles? de sommeil|sleep cycles?|heure de coucher|quand (?:me )?coucher|quand dormir|me couche maintenant|aller au lit\b|bien dormir\b|me lever frais\b|bedtime|dodo|endormissement)\b/],
  ["rebours", /\b(?:(?:compte|cpte)\s*a\s*rebours|decompte|ephemeride|countdown|combien de jours|combien de temps avant|dans longtemps\b|j-\d+|c'est quand les vacs|vacances dans|dans combien de jours|jours restants|jusqu'au\s+\d{1,2}\s+[a-z]+\s+20\d{2}|until\s+(?:20\d{2}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}))\b/],
  ["enveloppes", /(?<!\b(?:ouvre|ouvrir)\s+l')\benvelopp?es?\b|\b(?:cash envelopes?|budget (?:de la )?semaine|budget mensuel|budget du mois|monthly budget|monthly envelopes?|reste par jour|argent de la semaine|tenir jusqu'a dimanche|gerer mes sous cette semaine|ce qu'il me reste cette semaine)\b/],
  ["addition", /\b(?:addition|split l'addition|partager l'addition|partager la note|diviser la note|bill split|split (?:the|this) bill|split\b[^.!?]{0,28}\b(?:bill|dinner|lunch|check|tab|receipt|meal|brunch)\b|split\s+(?:a\s+)?[$€£]?\d|qui doit combien|ki\s+doi(?:t)?\s+cb|pourboire|note du resto|au resto\b.*\d+\s*(?:€|eur|euros?|e\b)|partage(?:r)?\s+\d+\s*(?:€|eur|euros?|e\b)\s+a\s+\d)/],
  ["abonnements", /\b(?:abonnements?|abos?|subscriptions?|prelevements?|resilier|mensualites|sub ?dial|paye(?:r)?\b[^.!?]{0,24}tous les mois|chaque mois\b[^.!?]{0,24}(?:netflix|spotify|salle|streaming)|(?:netflix|spotify)\b[^.!?]{0,24}(?:spotify|netflix|mois|cher))\b/],
  ["tirelire", /\b(?:tirelire|savings jar|epargner? pour|economiz(?:er|e)|economis(?:er|e)\s+(?:pour|pr|mon|ma|mes|un|une|\d)|mettre\b[^.!?]{0,16}de cote|objectif d'epargne|cagnotte)\b/],
  ["kilo", /\b(?:(?:prix|pri)\s+(?:au|o)\s+(?:kilo|litre)|au kilo|au litre|compare(?:r)?\s+les\s+prix|unit price|balance prix|moins cher entre|lequel est moins cher|\d+\s*(?:g|kg|ml|cl|l)\b[^.!?]{0,24}\d+(?:[.,]\d+)?\s*(?:€|eur|euros?)[^.!?]{0,24}\d+\s*(?:g|kg|ml|cl|l))\b/],
  ["courses", /(?<!(?:\d|[$€£]|eur|euros?|usd|dollars?|gbp)\s*)\b(?:liste de courses|liste d'achats|mes courses|faire les courses|courses(?!\s*[:\-]?\s*(?:[$€£]\s*\d|\d+\s*(?:[$€£]|eur|euros?)))|shopping list|grocer(?:y|ies)(?!\s*[:\-]?\s*(?:[$€£]\s*\d|\d+\s*(?:[$€£]|eur|euros?)))|supermarche|il me manque\b[^.!?]{0,30}(?:tomates?|lait|pain|oeufs?|beurre|avocats?|pates?)|n'oublie pas d'acheter)\b/],
  ["menu", /\b(?:menu(?:s)?\s+(?:(?:de\s+la|pour\s+(?:la|cette))\s+semaine|semaine|hebdo\w*|(?:des?|pour\s+les?)\s+(?:repas|diners?|dejeuners?)|du\s+(?:jour|soir|midi|week[- ]?end)|cuisine|repas|diner|dejeuner|familial\w*|vegetarien\w*|equilibre\w*|for\s+(?:the|this)\s+week)|(?:fais|fait|faire|cree(?:r)?|trace(?:r)?|dessine(?:r)?|prepare(?:r)?|genere(?:r)?|compose(?:r)?|planifie(?:r)?|propose(?:r)?|mets|mettre|sors|sortir)(?:[- ]?(?:moi|nous))?\s+(?:un|mon|notre|des|mes)\s+menus?|weekly\s+menu|meal\s+plan(?:ner|ning)?|(?:dinner|lunch|food)\s+menu|repas\s+(?:de\s+la\s+semaine|du\s+soir|de\s+midi)|planning\s+(?:des\s+)?repas|qu'est[- ]?ce\s+qu'on\s+mange|idees?\s+de\s+(?:diners?|repas|menus?))\b/],
  ["recette", /\b(?:recet(?:te|e)s?|recipes?|proportions? cuisine|adapter\s+pour\s+\d+\s+pers(?:onnes?)?|(?:faire des )?crepes?\b[^.!?]{0,20}\bpour\s+\d|cuisiner\b[^.!?]{0,24}pour\s+\d)\b/],
  ["corvees", /\b(?:corvee?s?|roue des corvees|chore wheel|chores|taches menageres|qui fait la vaisselle|qui sort les poubelles|qui passe l'aspirateur|tour de role menage|repartir le menage|(?:colloc|coloc)\b.*\bmenage|menage\b.*\b(?:colloc|coloc))\b/],
  ["prets", /\b(?:loan\s+tags?|prets?\s+(?:et|&|\/)\s+emprunts?|emprunts?\s+(?:et|&|\/)\s+prets?|prets?\s+(?:d'objets?|entre\s+amis|aux\s+amis)|(?:suivi|suivre|liste|gerer|gestion|etiquettes?|tracker)\s+(?:de\s+(?:mes\s+|nos\s+|les\s+)?|des\s+|d'|mes\s+|les\s+|nos\s+|un\s+)?(?:prets?|emprunts?)|(?:mes|nos)\s+(?:prets|emprunts)|objets?\s+pretes?|affaires?\s+pretees?|trucs?\s+pretes?|j'ai\s+prete|on\s+m'a\s+prete|prete(?:r|e|s)?\s+(?:un|une|mon|ma|mes|le|la|les|des)\b|m'a\s+emprunte|emprunte(?:r|e|s)?\s+(?:un|une|mon|ma|mes|le|la|les|des)\b|who\s+borrowed\b|(?:i\s+)?lent\s+(?:my|a|the)\b|borrowed\s+(?:my|a|the)\b|(?:lent|borrowed)\s+items?|laisse\b[^.!?]{0,24}\bchez\s+\w+|doit\s+me\s+rendre)\b/],
  ["pilulier", /\b(?:pill?ulier|pill ?box|medocs?|medicaments?|comprimes?|prises? de medicaments?|cachets?|gelules?|pilules?|traitement matin)\b/],
  ["eau", /\b(?:hydratation|combien d'eau|boire de l'eau|verre d'eau|water glass|drink water|litres? d'eau|bouteilles? d'eau|presque rien bu|pas assez bu|pense a boire|combien j'ai bu)\b/],
  ["habitudes", /\b(?:habitudes?|habit(?:s|\s+(?:grid|tracker|dashboard|log|board))|suivi d'habitudes|streaks?|casser ma serie|tous les jours\b[^.!?]{0,24}(?:serie|rythme|courir|lire|sport))\b/],
  ["arrosage", /\b(?:arros(?:age|aj|er)|plant\s+watering|water(?:ing)?\s+(?:my\s+|the\s+)?plants?|houseplants?|potted\s+plants?|indoor\s+plants?|my\s+plants|plant\s+(?:care|schedule)|monstera|basilic|cactus|pothos|ficus|orchidee|feuilles?\s+qui\s+tombent|terre\s+seche|(?:mes|les|nos|des|ces)\s+plantes\b|(?:ma|une|la|cette)\s+plante\b|plantes?\s+(?:d'interieur|vertes?|en\s+pot|du\s+salon|du\s+balcon))\b/],
  ["frigo", /\b(?:frigo|frigidaire|fridge|quoi cuisiner.*frigo|reste dans le frigo|anti[- ]?gaspi|peremption|periment?|bientot perime|date limite|bac a legumes)\b/],
];

/** Offline-fallback ambiguity prompts (`mode: "offline"` only; never used in live mode). */
const CLARIFY_RULES: ReadonlyArray<{ test: RegExp; qFr: string; qEn: string; cFr: string[]; cEn: string[] }> = [
  { test: /\b(?:organise ma semaine|organize my week|planifie ma semaine|plan my week|gere ma semaine|manage my week)\b/, qFr: "Pour organiser ta semaine, par quoi veux-tu commencer ?", qEn: "To organize your week, where would you like to start?", cFr: ["Tâches & planning", "Repas de la semaine", "Budget de la semaine", "Agenda Google Calendar"], cEn: ["Tasks & weekly plan", "Weekly meal plan", "Weekly budget envelopes", "Google Calendar schedule"] },
  { test: /\b(?:aide-moi pour ce soir|help me for tonight|quoi faire ce soir|organise ma soiree|pour ce soir)\b/, qFr: "Pour ce soir, tu préfères ouvrir quoi ?", qEn: "What would help for tonight?", cFr: ["Menu de la semaine", "Recette du soir", "Contenu du frigo"], cEn: ["Weekly menu", "Evening recipe", "Fridge check"] },
  { test: /\b(?:organise ma journee|organize my day|planifie ma journee|aide-moi a m'organiser)\b/, qFr: "Quel outil veux-tu pour ta journée ?", qEn: "Which daily tool should I open?", cFr: ["Routine du matin", "Quand partir", "Grille d'habitudes"], cEn: ["Morning routine", "When to leave", "Habit grid"] },
  { test: /\b(?:gere mon budget|manage my budget|gere mon argent|suivre mes depenses)\b/, qFr: "Par quel outil budget veux-tu commencer ?", qEn: "Which budget tool do you need?", cFr: ["Enveloppes semaine", "Mes abonnements", "Ma tirelire"], cEn: ["Weekly envelopes", "Subscriptions", "Savings jar"] },
  { test: /^(?:aide-moi|help me|je ne sais pas|what should i use)(?:\s+(?:stp|svp|s'il te plait|please))?[?!.\s]*$/, qFr: "Quel outil veux-tu dessiner ?", qEn: "Which tool should I draw?", cFr: ["Liste de courses", "Minuteur", "Enveloppes semaine", "Routine du matin"], cEn: ["Shopping list", "Kitchen timer", "Weekly envelopes", "Morning routine"] },
];

function detectOrderedOutils(clean: string): OutilId[] {
  const hits: Array<{ id: OutilId; idx: number }> = [];
  for (const [id, rx] of OUTIL_PATTERNS) {
    const m = rx.exec(clean);
    if (m && isOutilMatchAllowed(id, clean)) hits.push({ id, idx: m.index });
  }
  hits.sort((a, b) => a.idx - b.idx);
  return Array.from(new Set(hits.map((h) => h.id))).slice(0, 5);
}

function findOpenOutilsInCode(code?: string): OutilId[] {
  if (!code) return [];
  return ALL_OUTIL_IDS.filter((id) => code.includes(`${OUTIL_META[id].component}(`));
}

const strLit = (n?: ASTNode): string | undefined => (n?.k === "Str" ? n.v : undefined);
const numLit = (n?: ASTNode): number | undefined => (n?.k === "Num" ? n.v : undefined);
const arrStrLit = (n?: ASTNode): string[] | undefined => (n?.k === "Arr" ? n.els.flatMap((e) => (e.k === "Str" ? [e.v] : [])) : undefined);
const arrNumLit = (n?: ASTNode): number[] | undefined => (n?.k === "Arr" ? n.els.flatMap((e) => (e.k === "Num" ? [e.v] : [])) : undefined);

/** Updates an already-open Outil in place via `mergeStatements` without duplicating the component. */
export function patchOpenOutilProgram(currentCode: string, toolId: OutilId, prompt: string, lang: OutilLang = "fr"): string {
  const meta = OUTIL_META[toolId];
  const extracted = extractOutilArgs(toolId, prompt, undefined, lang);
  let stmtId = meta.stmtId, stateVar = meta.stateVar;
  let prevArgs: readonly ASTNode[] = [];
  try {
    for (const stmt of split(tokenize(currentCode))) {
      const expr = parseExpression(stmt.tokens);
      if (expr?.k === "Comp" && expr.name === meta.component) {
        stmtId = stmt.id; prevArgs = expr.args;
        const foundState = expr.args.find((a) => a.k === "StateRef");
        if (foundState?.k === "StateRef") stateVar = foundState.n;
        break;
      }
    }
  } catch { /* fallback to deterministic ids */ }
  const merged = mergeExtractedArgs(toolId, prevArgs, extracted, prompt);
  const callLine = `${stmtId} = ${buildOutilCall(toolId, lang, stateVar, merged)}`;
  const hasStateDecl = new RegExp(`^\\s*${stateVar.replace("$", "\\$")}\\s*=`, "m").test(currentCode);
  const patchCode = hasStateDecl ? callLine : `${stateVar} = ""\n${callLine}`;
  if (prevArgs.length > 0) {
    try { return mergeStatements(currentCode, patchCode, "root"); } catch { /* fall through */ }
  }
  const base = currentCode.trim() ? currentCode : `root = Surface([${stmtId}])`;
  return mergeStatements(base, `${patchCode}\nroot = Surface([${stmtId}])`, "root");
}

function mergeExtractedArgs(toolId: OutilId, prev: readonly ASTNode[], next: OutilCustomArgs, prompt: string): OutilCustomArgs {
  const addMode = /\b(?:ajoute|rajoute|add)\b/i.test(prompt);
  if (toolId === "minuteur") return { title: next.title ?? strLit(prev[0]), minutes: next.minutes ?? numLit(prev[1]) };
  if (toolId === "routine") return { departure: next.departure ?? strLit(prev[0]), steps: next.steps ?? arrStrLit(prev[1]) };
  if (toolId === "partir") return { event: next.event ?? strLit(prev[0]), at: next.at ?? strLit(prev[1]), mode: next.mode ?? strLit(prev[2]), margin: next.margin ?? numLit(prev[3]) };
  if (toolId === "sommeil") return { wake: next.wake ?? strLit(prev[0]), mode: next.mode ?? strLit(prev[1]) };
  if (toolId === "rebours") {
    const old = arrStrLit(prev[0]) ?? [];
    return { events: next.events ? Array.from(new Set([...old, ...next.events])) : old };
  }
  if (toolId === "addition") return { place: strLit(prev[0]), people: arrStrLit(prev[1]), items: next.items ?? arrStrLit(prev[2]), tip: next.tip ?? numLit(prev[3]) };
  if (toolId === "tirelire") {
    const prevSaved = numLit(prev[2]) ?? 0;
    const extra = addMode ? /(\d{1,4})\s*(?:€|eur|euros?)?/i.exec(prompt)?.[1] : undefined;
    return { goal: next.goal ?? strLit(prev[0]), target: addMode ? numLit(prev[1]) : (next.target ?? numLit(prev[1])), saved: extra ? prevSaved + Number(extra) : prevSaved, weekly: next.weekly ?? numLit(prev[3]) };
  }
  if (toolId === "courses") {
    const old = arrStrLit(prev[1]) ?? [];
    return { title: next.title ?? strLit(prev[0]), items: next.items ? (addMode ? Array.from(new Set([...old, ...next.items])) : next.items) : old };
  }
  if (toolId === "recette") return { title: next.title ?? strLit(prev[0]), servings: next.servings ?? numLit(prev[1]), ingredients: next.ingredients ?? arrStrLit(prev[2]), steps: next.steps ?? arrStrLit(prev[3]) };
  if (toolId === "eau") return { goalMl: next.goalMl ?? numLit(prev[0]), drinks: next.drinks ? [...(arrNumLit(prev[1]) ?? []), ...next.drinks] : (arrNumLit(prev[1]) ?? []) };
  return next;
}

/**
 * Offline-fallback deterministic router for the 20 Outils (`mode: "offline"`, default).
 * In `"live"` mode, bypasses all regex routing (returns `{ kind: "none" }`) except hard local `fileError`.
 */
export function routeOutilPrompt(prompt: string, opts: RouteOutilOptions = {}): OutilRouteResult {
  const clean = plain(prompt);
  const lang = detectOutilLang(prompt, opts.lang);
  const fr = lang === "fr";
  if (opts.fileError) {
    const note = opts.fileError === "empty" ? (fr ? "Ce fichier est vide." : "This file is empty.")
      : opts.fileError === "too_large" ? (fr ? "Fichier trop volumineux pour lecture directe." : "File too large to read directly.")
      : (fr ? "Impossible de lire ce fichier localement." : "Unable to read this file locally.");
    const title = fr ? "Lecture impossible" : "File unreadable";
    return { kind: "tool", toolIds: [], code: buildFallbackProgram(title, note, lang), title, mode: "create", reply: note };
  }
  if (opts.mode === "live" || clean.length < 2) return { kind: "none" };
  const connected = new Set((opts.connectedPlugins ?? []).map((p) => p.toLowerCase()));
  for (const [id, label, rx] of PLUGIN_RULES) {
    if (rx.test(clean) && !connected.has(id) && !connected.has(label.toLowerCase())) {
      const reason = fr ? `Connecte ${label} pour utiliser ces données ici.` : `Connect ${label} to use that data here.`;
      return { kind: "plugin", plugin: label, code: buildPluginProgram(label, reason, lang), title: label, reply: reason };
    }
  }
  let toolIds = detectOrderedOutils(clean);
  if (toolIds.length === 0 && OUT_OF_SCOPE_RE.test(clean)) {
    return { kind: "out_of_scope", reply: fr ? "Je dessine tes outils du quotidien, pas de recherche libre ni d’action externe." : "I draw everyday studio tools, not general trivia or external actions." };
  }
  if (toolIds.length === 0 && HANDOFF_RE.test(clean)) return { kind: "none" };
  const openSet = new Set([...(opts.openToolIds ?? []), ...findOpenOutilsInCode(opts.currentCode)]);
  if (toolIds.length === 0 && openSet.size > 0 && REFINE_RE.test(clean)) toolIds = [Array.from(openSet)[0]!];
  if (toolIds.length > 0) {
    const first = toolIds[0]!;
    if (toolIds.length === 1 && openSet.has(first) && opts.currentCode) {
      const code = patchOpenOutilProgram(opts.currentCode, first, prompt, lang);
      const title = fr ? OUTIL_META[first].titleFr : OUTIL_META[first].titleEn;
      return { kind: "tool", toolIds, code, title, mode: "patch", reply: fr ? `${title} mis à jour sur place.` : `${title} updated in place.` };
    }
    const argsByTool = Object.fromEntries(toolIds.map((id) => [id, extractOutilArgs(id, prompt, opts.fileContext, lang)])) as Partial<Record<OutilId, OutilCustomArgs>>;
    const code = buildMultiOutilProgram(toolIds, lang, argsByTool);
    const mode = toolIds.length === 1 && !openSet.has(first) && REOPEN_RE.test(clean) ? "reopen" : "create";
    const title = toolIds.map((id) => (fr ? OUTIL_META[id].titleFr : OUTIL_META[id].titleEn)).join(" · ");
    const reply = fr ? `${title} prêt sur ton bureau.` : `${title} ready on your workspace.`;
    return { kind: "tool", toolIds, code, title, mode, reply };
  }
  for (const rule of CLARIFY_RULES) {
    if (rule.test.test(clean)) {
      const question = fr ? rule.qFr : rule.qEn;
      const choices = fr ? rule.cFr : rule.cEn;
      return { kind: "clarify", code: buildClarifyProgram(question, choices, lang), title: question, question, choices, reply: question };
    }
  }
  return { kind: "none" };
}

function containsBrokenOp(node: ASTNode | undefined): boolean {
  if (!node) return true;
  if (node.k === "BinOp") return node.left.k === "Null" || node.right.k === "Null" || containsBrokenOp(node.left) || containsBrokenOp(node.right);
  if (node.k === "Arr") return node.els.some(containsBrokenOp);
  if (node.k === "Comp") return node.args.some(containsBrokenOp);
  if (node.k === "UnaryOp") return containsBrokenOp(node.operand);
  return false;
}

function hasValidSurfaceProgram(src: string, known: ReadonlySet<string>): boolean {
  try {
    const byId = new Map<string, ASTNode>();
    let rootExpr: ASTNode | undefined;
    for (const stmt of split(tokenize(src))) {
      const expr = parseExpression(stmt.tokens);
      if (!expr || containsBrokenOp(expr)) return false;
      if (stmt.id === "root") rootExpr = expr;
      else {
        if (!stmt.id.startsWith("$") && expr.k === "Comp" && !expr.fn && !known.has(expr.name)) return false;
        byId.set(stmt.id, expr);
      }
    }
    if (rootExpr?.k !== "Comp" || rootExpr.name !== "Surface" || rootExpr.args[0]?.k !== "Arr" || rootExpr.args[0].els.length === 0) return false;
    return rootExpr.args[0].els.every((el) => {
      if (el.k === "Comp") return !el.fn && known.has(el.name);
      if (el.k === "Ref") { const t = byId.get(el.n); return t?.k === "Comp" && !t.fn && known.has(t.name); }
      return false;
    });
  } catch { return false; }
}

/** Repairs partial/envelope OpenUI output or falls back cleanly to OutilFallback (never empty). */
export function repairOrFallbackOpenUi(raw: string, lang: OutilLang = "fr"): { ok: boolean; repaired: boolean; usedFallback: boolean; code: string } {
  const fr = lang === "fr";
  const fb = (note: string) => ({ ok: false, repaired: false, usedFallback: true, code: buildFallbackProgram(fr ? "Repli local" : "Local fallback", note, lang) });
  const cleaned = normalizeOpenUiSyntax(raw);
  if (!cleaned) return fb(fr ? "Aucune interface valide reçue — ouvre un outil local." : "No valid interface received — open locally.");
  const known = new Set(Object.keys(formaLibrary.components));
  const initial = parseFormaProgram(cleaned);
  if (initial.meta.errors.length === 0 && initial.meta.unresolved.length === 0 && hasRenderableSurface(cleaned) && hasValidSurfaceProgram(cleaned, known)) {
    return { ok: true, repaired: false, usedFallback: false, code: cleaned };
  }
  const kept = new Set<string>(), compIds = new Set<string>(), lines: string[] = [];
  const tryCollect = (src: string) => {
    for (const stmt of split(tokenize(src))) {
      const expr = parseExpression(stmt.tokens);
      if (!expr || containsBrokenOp(expr)) continue;
      if (expr.k === "Comp" && !expr.fn && !known.has(expr.name)) continue;
      if (stmt.id !== "root") {
        kept.add(stmt.id);
        if (expr.k === "Comp" && !expr.fn) compIds.add(stmt.id);
        lines.push(src.slice(stmt.start, stmt.end).trim());
      }
    }
  };
  try { tryCollect(cleaned); } catch {
    const trimmed = cleaned.split("\n").slice(0, -1).join("\n");
    if (trimmed) { try { tryCollect(trimmed); } catch { /* fallback below */ } }
  }
  const declared = new Set(kept);
  const refs = Array.from(lines.join("\n").matchAll(/\$[A-Za-z_]\w*/g)).map((m) => m[0]);
  const missingVars = Array.from(new Set(refs)).filter((v) => !declared.has(v)).map((v) => `${v} = ""`);
  const topIds = Array.from(compIds).filter((id) => {
    const otherLines = lines.filter((l) => !l.startsWith(`${id} =`)).join("\n");
    return !new RegExp(`\\b${id}\\b`).test(otherLines);
  });
  if (topIds.length === 0) return fb(fr ? "Composant inconnu remplacé par un repli sûr." : "Unknown component replaced with safe fallback.");
  const candidate = [`root = Surface([${topIds.join(", ")}])`, ...missingVars, ...lines].join("\n");
  const check = parseFormaProgram(candidate);
  if (check.meta.errors.length === 0 && check.meta.unresolved.length === 0 && hasRenderableSurface(candidate) && hasValidSurfaceProgram(candidate, known)) {
    return { ok: true, repaired: true, usedFallback: false, code: candidate };
  }
  return fb(fr ? "Réparation impossible — relance ou ouvre en local." : "Repair failed — retry or open locally.");
}
