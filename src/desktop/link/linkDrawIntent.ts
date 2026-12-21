/**
 * Detects unambiguous requests on a linked window that clearly call for drawing a live
 * OpenUI tool/surface without unlinking Trait from the window. Plain questions, summaries,
 * explanations, or ambiguous prompts return null so they stay in linked repères Q&A.
 */
import { routeGitOutilPrompt } from "@/engine/gitOutilsIntent";
import { routeMonidPrompt } from "@/engine/monidIntent";
import { routeSystemPrompt } from "@/engine/systemOutilsIntent";
import { isNotebookIntent } from "@/engine/notebookIntent";
import { sanitizeUntrustedData } from "@/engine/openuiSanitize";
import { routeOutilPrompt } from "@/engine/outilsIntent";
import type { DrawableToolId } from "@/engine/toolCatalog";
import { routeWorkspacePrompt } from "@/engine/workspaceIntent";
import type { DesktopOpenUiMode } from "../companionAction";
import { redactSecrets } from "./windowBlocks";

export interface LinkDrawDetail {
  readonly brief: string;
  readonly context: string;
  readonly mode?: DesktopOpenUiMode;
  readonly targetToolId?: DrawableToolId;
  readonly prebuiltCode?: string;
}

export interface LinkDrawSnapshot {
  readonly title: string;
  readonly app?: string;
  readonly place?: string;
  readonly extra?: string;
  readonly blocks: readonly { readonly text: string }[];
}

const plain = (s: string): string =>
  s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const QUESTION_END_RE = /\?\s*[!.)"'»]*$/;
const PURE_QA_RE =
  /^(?:c'est quoi|qu'est[- ]ce qu[e']|que |quoi |ou est|ou sont|combien|pourquoi|pk |pq |pourkoi |qui |quel est|quelle est|quels sont|quelles sont|comment |quand |est[- ]ce qu[e']|ya |y a[- ]?(?:t[- ]?il)?|il y a|c'est |c |peux[- ]?tu|tu peux|en gros|att |attends |dis[- ]?moi|resume[rz]?|explique[rz]?|tradui(?:s|re)|corrige[rz]?|verifie[rz]?|verif |decri(?:s|re)|lis |analyse[rz]?|what'?s |whats |what is|what are|where'?s |where is|where are|how |how many|how much|why |who |when |which |can you|could you|is it |is this |is there |are there |does |do i |did |summarize|sum this up|tldr|tl;dr|explain|translate|check |describe|read |analyze|fix that)\b/;

const DIAGNOSTIC_VETO_RE =
  /\b(?:marche pas|ne marche pas|sonne pas|ne sonne pas|plante|casse[er]?|bloque[er]?|vide|erreur|bugs?|rouge|echoue\w*|comprends pas|ne comprends pas|deja (?:achete|fait|lu|vu)|j'ai (?:ecrit|ajoute|note|mis|fait|ouvert|achete|deja)|c'est faux|dans mon (?:carnet|cahier|bloc[- ]?notes?)|faux|trop cher|est cher|broken|not working|doesn't work|won't work|stuck|empty|failing|error)\b/;

const PAST_OR_NEG_VERB_RE =
  /\b(?:j'ai|tu as|il a|elle a|on a|nous avons|vous avez|ils ont|elles ont|n'ai pas|pas|deja)\s+(?:deja\s+|pas\s+)?(?:fait|mis|lance|sorti|pose|ouvert|cree|ajoute|partage|prepare|adapte|calcule|trace|dessine|genere|montre|affiche|transforme|converti|extrait)\b/g;

const DRAW_VERB_RE =
  /\b(?:fais(?:[- ]?(?:moi|en))?(?!\s+(?:quoi\b|(?:un\s+)?(?:point|resume|recap|bilan)\b))|fait(?:[- ]?moi)?(?!\s+(?:quoi\b|(?:un\s+)?(?:point|resume|recap|bilan)\b))|faire(?=\s+(?:un|une|le|la|les|des|du|mon|ma|mes)\b)(?!\s+(?:un\s+)?(?:point|resume|recap|bilan)\b)|trace(?:[- ]?moi|r)?|dessine(?:[- ]?moi|r)?|cree(?:[- ]?moi|r)?|genere(?:[- ]?moi|r)?|ouvre(?:[- ]?moi|r)?|mets(?:[- ]?moi)?|mettre|prepare(?:[- ]?moi|r)?|lance(?:[- ]?moi|r)?|sors(?:[- ]?moi)?|pose(?:[- ]?moi)?|montre(?:[- ]?moi)?|affiche(?:[- ]?moi)?|adapte(?:r)?|calcule(?:r)?|ajoute(?:r)?|partage(?:r)?|extrai(?:s|re)|transforme(?:\s+\S+){0,4}\s+en|convertis(?:\s+\S+){0,4}\s+en|turn(?:\s+\S+){0,4}\s+(?:into|en)|convert(?:\s+\S+){0,4}\s+(?:into|en)|make(?: me)?|draw(?: me)?|create(?: me)?|build(?: me)?|generate(?: me)?|extract|open(?: me)?|pull up|put(?:\s+\S+){0,4}\s+(?:in|into|en)|start(?: a)?|set(?: a)?|split|add)\b/;

const EXPLICIT_MONID_RE =
  /\b(?:monid|meilleur prix|best price|moins cher|cheapest|bon plan|promo|avis (?:clients?|en ligne|verifies?|utilisateurs?|acheteurs?|sur|de|du|des|d'|[a-z0-9]{2,})|reviews? (?:of|for|on|youtube|tiktok|x)|(?:check|les)\s+(?:avis|reviews?)|tendances? (?:tiktok|youtube|twitter|sur x|x)|(?:tiktok|youtube|twitter|x) trends?|top (?:tiktok|youtube|x)|ca buzz sur (?:tiktok|youtube|x)|veille (?:concurrentielle|marche|web|monid|techno|produit|ia|marque|sur)|dernieres? (?:news|infos)|actualites?|actu\b|latest news|market news|scrap\w*)\b/;
const MONID_LIVE_ALLOW_QA_RE =
  /\b(?:meilleur prix|best price|moins cher|cheapest|tendances?|trends?|ca buzz|bon plan|promo|avis (?:clients?|en ligne|verifies?|utilisateurs?|acheteurs?)|avis\s+(?:sur|de|du|pour)\s+(?:ce|cet)\s+(?:produit|casque|modele|appareil|article)|reviews? (?:of|for|on) (?:this|that|it)|reviews? (?:youtube|tiktok)|check (?:les )?(?:avis|reviews?)|veille (?:concurrentielle|marche|web|techno|produit|ia|marque))\b/;
const MONID_NON_PRODUCT_QA_RE =
  /\b(?:c'est quoi|qu'est[- ]ce qu[e']|explique[rz]?|resume[rz]?|tradui(?:s|re)|corrige[rz]?|decri(?:s|re)|lis |summarize|explain|translate|read )\b/;

const DIRECT_NOTEBOOK_RE =
  /\b(?:carnet|cahier|bloc[- ]?notes?|note\s*bo+k|scratchpad|notepad|prise de notes?|prendre des notes?|take notes?|quick notes?|fiche de notes?|fiche de revision|compte[- ]?rendu)\b/;
const INTO_NOTEBOOK_RE =
  /\b(?:en|dans un|ds un|into a|as a|in a)\s+(?:carnet|cahier|bloc[- ]?notes?|note\s*bo+k|scratchpad|notepad|fiche de (?:notes?|revision)|compte[- ]?rendu)\b/;

const DIRECT_TOOL_COMMAND_RE =
  /\b(?:minut(?:eur|uer)|pomodoro|t(?:i)?mer|chrono(?:metre)?|liste de courses|shopping list|grocer(?:y|ies)(?: list)?|enveloppes? (?:budget|semaine)|mes enveloppes?|budget semaine|split l'addition|partager l'addition|split (?:the|this) bill|bill split|tirelire|savings jar|pri(?:x)? (?:au|o) (?:kilo|litre)|au kilo|unit price|pill?ulier|pill ?box|compte a rebours|countdown|routine du matin|morning routine|roue des corvees|chore wheel|grille d'habitudes|habit grid|habit tracker|cycles? de sommeil|sleep cycles?|quand partir|heure de depart|menu de la semaine|menu semaine|weekly menu|meal plan|adapte(?:r)? la recet(?:te|e)|recet(?:te|e) pour \d+|partage(?:r)? \d+\s*(?:€|eur|euros?|e\b)\s+a\s+\d+)\b/;

const LINKED_SOURCE_REF_RE =
  /\b(?:avec|ac|depuis|sur|pour|de|du|a partir de|d'apres|from|based on|using)\s+(?:ce|cet|cette|ces|le|la|l'|les|this|that|these)\s+[a-z0-9'-]+\b|\b(?:turn|convert)\s+(?:this|that|these)\s+[a-z0-9'-]+\s+(?:into|en)\b|\b(?:transforme|convertis)\s+(?:ce|cet|cette|ces|la|le)\s+[a-z0-9'-]+\s+en\b/g;

const RICH_SURFACE_RE =
  /\b(?:table(?:au(?:x)?)?|matrice|matrix|compar(?:atifs?|aisons?|er)|gra(?:ph|f)(?:ique|e)?|chart|timeline|frise|planning|gantt|plan de projet|dashboard|tableau de bord|budget|widget|outil|interface|trace|fiche|scorecard|check(?:li|il)st|to[- ]?do(?: list)?|liste de(?:s)? taches?|task list)\b/;
const CANVAS_SURFACE_RE =
  /\b(?:schema|croquis|diagram(?:me)?|sketch|illustre(?:r)?|dessin|pareto|scatter(?:\s*plot)?|nuage de points|rayon\s*x|x[- ]?ray|calculat(?:eur|or)|simulat(?:eur|or)|formule interactive|flux d'erreur|error flow|diptyque|balance comparative)\b/;
const RICH_PRIORITY_OVER_TOOL_RE =
  /\b(?:table(?:au(?:x)?)?|matrice|matrix|compar(?:atifs?|aisons?|er)|gra(?:ph|f)(?:ique|e)?|chart|timeline|frise|gantt|dashboard|tableau de bord|scorecard|check(?:li|il)st|to[- ]?do(?: list)?|liste de(?:s)? taches?|task list)\b/;
const LINK_PAGE_ANCHOR_RE =
  /\b(?:de|sur|dans|depuis|d'apres|a partir de|from|on|in)\s+(?:cette|ce|cet|this|the)\s+(?:page|fenetre|doc(?:ument)?|fichier|facture|tableau|table|csv|pdf|site|liste|note|mail|email|projet|roadmap|file|sheet|invoice|receipt|window|screen|ecran)\b/;
const LINK_COMPARE_ITEM_RE =
  /\b(?:offres?|options?|plans?|tarifs?|prix|devis|modeles?|produits?|scenarios?|formules?|solutions?|tiers?)\b/;
const LINK_TASKS_RE =
  /\b(?:liste[rz]?|list)\b[^.!?]{0,32}\b(?:taches?|etapes?|actions?|a faire|tasks?|steps?|action items?|todos?|to[- ]?dos?)\b/;
const LINK_TIMELINE_RE =
  /\b(?:planifi(?:e|er|ez)|schedule|plan)\b[^.!?]{0,36}\b(?:dates?|echeances?|jalons?|etapes?|deadlines?|milestones?|timeline|planning|calendrier|schedule)\b/;
const BARE_GIT_CMD_RE = /^(?:git (?:diff|status|log|branch|merge|push|pull|commit)|pr #\d+)$/;
const REAL_BOILERPLATE_RE =
  /^(?:fen[êe]tre r[ée]elle\s*:|real window\s*:|contenu non lisible|content unreadable|aucun texte accessible|no accessible text|r[ée]ponds uniquement|answer only from)/i;

const EXPLICIT_WORKSPACE_RE =
  /\b(?:gmail|google drive|mon drive|google calendar|google agenda|agenda google)\b/;

const PASSIVE_INSPECT_VERB_RE = /\b(?:montre(?:[- ]?moi)?|affiche(?:[- ]?moi)?|show(?: me)?)\b/;
const INSPECT_TARGET_RE =
  /\b(?:erreurs?|errors?|bugs?|logs?|alertes?|warnings?|sur cette page|dans (?:cette|la|ce)|ici|on this page|in this|here)\b/;
const EXPLICIT_CREATE_RE =
  /\b(?:fais|cree|dessine|transforme|convertis|tableau comparatif|dashboard|chart|graphique|carnet|checklist|git|diff|monid)\b/;
const TRACE_NOUN_RE = /\b(?:la|le|une|un|cette|ce|ma|ta|sa|du|des|stack)\s+trace\b/g;
const hasExplicitCreate = (s: string): boolean =>
  EXPLICIT_CREATE_RE.test(s) || /\btrace\b/.test(s.replace(TRACE_NOUN_RE, " "));

const hasLinkedRichCommand = (clean: string): boolean =>
  LINK_PAGE_ANCHOR_RE.test(clean) && (
    (/\bcompar(?:e|er|ez)\b/.test(clean) && LINK_COMPARE_ITEM_RE.test(clean)) ||
    LINK_TASKS_RE.test(clean) ||
    LINK_TIMELINE_RE.test(clean)
  );

const EXTRA_MAX_LINES = 14, EXTRA_MAX_CHARS = 2400, TOTAL_MAX_LINES = 28, TOTAL_MAX_CHARS = 3600;

/** Packs title, location, priority `snap.extra` (file/page content first), and visible blocks for a desktop draw. */
export function buildLinkedDrawContext(snap: LinkDrawSnapshot): string {
  const parts: string[] = [];
  const title = redactSecrets(snap.title.trim());
  const place = redactSecrets((snap.place || snap.app || "").trim());
  if (title) parts.push(title);
  if (place && place.toLowerCase() !== title.toLowerCase()) parts.push(place);
  const seen = new Set<string>(parts.map((p) => p.toLowerCase()));
  const cleanLine = (raw: string): string => redactSecrets(raw.replace(/\s+/g, " ").trim());

  if (snap.extra) {
    let extraLines = 0, extraChars = 0;
    for (const raw of snap.extra.split(/\r?\n/)) {
      if (extraLines >= EXTRA_MAX_LINES || parts.length >= TOTAL_MAX_LINES) break;
      const line = cleanLine(raw);
      if (!line || line.length < 2 || REAL_BOILERPLATE_RE.test(line)) continue;
      const key = line.toLowerCase();
      if (seen.has(key)) continue;
      const add = extraChars === 0 && line.length > EXTRA_MAX_CHARS ? line.slice(0, EXTRA_MAX_CHARS) : line;
      if (extraChars > 0 && extraChars + add.length + 1 > EXTRA_MAX_CHARS) break;
      seen.add(key);
      parts.push(add);
      extraLines += 1;
      extraChars += add.length + (extraLines > 1 ? 1 : 0);
    }
  }
  for (const b of snap.blocks) {
    if (parts.length >= TOTAL_MAX_LINES) break;
    const line = cleanLine(b.text);
    if (!line || line.length < 2 || REAL_BOILERPLATE_RE.test(line)) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(line);
  }
  return sanitizeUntrustedData(parts.join("\n"), title || "linked-window", TOTAL_MAX_CHARS).text;
}

/**
 * Returns a `LinkDrawDetail` ONLY when `question` unambiguously asks to draw a specific
 * Forma tool, Monid card, notebook, or structured OpenUI surface from the linked window.
 */
export function detectUnambiguousLinkDraw(
  question: string,
  snap: LinkDrawSnapshot,
  lang: "fr" | "en",
): LinkDrawDetail | null {
  const raw = question.trim();
  const clean = plain(raw);
  if (clean.length < 3) return null;

  const withoutPast = clean.replace(PAST_OR_NEG_VERB_RE, " ");
  const hasPastOrNeg = withoutPast !== clean;
  const hasDrawVerb = DRAW_VERB_RE.test(withoutPast);
  const isQuestion = QUESTION_END_RE.test(raw) || PURE_QA_RE.test(clean);
  const hasDiagnosticVeto = DIAGNOSTIC_VETO_RE.test(clean);
  const hasMonidWord = /\bmonid\b/.test(clean);
  const context = buildLinkedDrawContext(snap);

  // 0. Explicit /boost, /disk, or unmistakable local system/disk commands draw immediately even while linked.
  const sysHit = routeSystemPrompt(raw, lang);
  if (sysHit && (sysHit.confidence === "explicit" || hasDrawVerb)) {
    return { brief: raw, context, mode: sysHit.toolIds.length >= 2 ? "multi" : "auto", targetToolId: sysHit.toolIds.length === 1 ? sysHit.toolIds[0] : undefined };
  }

  // 1. Explicit Monid requests (gated so non-product Q&A like "avis sur ma PR ?" or "actu de cette page ?" stays in Q&A).
  const monidHit = routeMonidPrompt(raw);
  const onlyGenericComparatif =
    /\bcompar(?:e|er|ez|atifs?|aisons?)\b/.test(clean) &&
    !/\b(?:monid|avis|reviews?|meilleur prix|best price|moins cher|acheter|promo|deal|bon plan)\b/.test(clean);
  const monidAllowed =
    hasMonidWord ||
    (EXPLICIT_MONID_RE.test(clean) &&
      monidHit?.confidence === "explicit" &&
      (hasDrawVerb || !MONID_NON_PRODUCT_QA_RE.test(clean) || MONID_LIVE_ALLOW_QA_RE.test(clean)) &&
      (!isQuestion || hasDrawVerb || MONID_LIVE_ALLOW_QA_RE.test(clean)));
  if (monidHit && !onlyGenericComparatif && monidAllowed) {
    return { brief: raw, context, mode: "auto", targetToolId: monidHit.toolId };
  }

  // 2. Plain questions, summaries, diagnostics, or past statements without an active draw/target format stay in repères Q&A.
  const wantsLinkedNotebook = INTO_NOTEBOOK_RE.test(clean) && !hasDiagnosticVeto && !hasPastOrNeg;
  const wantsLinkedRich = !isQuestion && !hasDiagnosticVeto && !hasPastOrNeg && hasLinkedRichCommand(clean);
  if (!hasDrawVerb && !wantsLinkedNotebook && !wantsLinkedRich && (isQuestion || hasDiagnosticVeto)) return null;
  if (PASSIVE_INSPECT_VERB_RE.test(clean) && INSPECT_TARGET_RE.test(clean) && !hasExplicitCreate(clean)) return null;

  // 3. Concrete daily Outil + optional Notebook combination.
  const toolProbe = clean.replace(LINKED_SOURCE_REF_RE, " ").replace(/\s+/g, " ").trim() || clean;
  const outil = routeOutilPrompt(toolProbe, { lang });
  const wantsNotebook = wantsLinkedNotebook || (DIRECT_NOTEBOOK_RE.test(clean) && (hasDrawVerb || isNotebookIntent(raw)));
  const wantsOutil = outil.kind === "tool" && (hasDrawVerb || DIRECT_TOOL_COMMAND_RE.test(clean));
  if (wantsOutil && wantsNotebook) return { brief: raw, context, mode: "auto" };
  if (wantsNotebook) return { brief: raw, context, mode: "notebook" };
  if (wantsLinkedRich) return { brief: raw, context, mode: "rich" };
  // Explicit structured surface ("tableau des abonnements", "checklist", "dashboard csv") beats broad single-word tool hits.
  if (hasDrawVerb && RICH_PRIORITY_OVER_TOOL_RE.test(clean) && !/\b(?:arrosage|plantes?|menu de la semaine|meal plan)\b/.test(clean)) {
    return { brief: raw, context, mode: "rich" };
  }
  if (wantsOutil) {
    return {
      brief: raw,
      context,
      mode: "auto",
      ...(outil.toolIds.length === 1 ? { targetToolId: outil.toolIds[0] } : {}),
    };
  }

  // 4. Explicit Git / GitHub Outil (requires active draw verb or bare command — never hijacks prose).
  const git = routeGitOutilPrompt(raw, lang);
  if (git && git.confidence === "explicit" && (hasDrawVerb || BARE_GIT_CMD_RE.test(clean))) {
    return {
      brief: raw,
      context,
      mode: "auto",
      ...(git.toolIds.length === 1 ? { targetToolId: git.toolIds[0] } : {}),
    };
  }

  // 5. Explicit Google Workspace tool (requires active draw verb + provider name).
  if (hasDrawVerb && EXPLICIT_WORKSPACE_RE.test(clean)) {
    const ws = routeWorkspacePrompt(raw, { lang });
    if (ws.kind === "workspace" || ws.kind === "plugin") {
      const targetToolId = ws.kind === "plugin" ? ws.toolId : (ws.toolIds.length === 1 ? ws.toolIds[0] : undefined);
      return { brief: raw, context, mode: "auto", ...(targetToolId ? { targetToolId } : {}) };
    }
  }

  // 6. Priority TRAIT Canvas visual plate (diagrams, sketches, Pareto scatter, X-ray, error flows, live calculators).
  if (hasDrawVerb && CANVAS_SURFACE_RE.test(clean)) {
    return { brief: raw, context, mode: "canvas" };
  }

  // 7. Explicit structured OpenUI visualization ("turn this into a table", "fais un chart", "trace moi un budget").
  if (hasDrawVerb && RICH_SURFACE_RE.test(clean)) {
    return { brief: raw, context, mode: "rich" };
  }

  return null;
}
