import { asMinutes } from "@/day/clock";
import { addDays } from "@/plan/planDates";
import { NOTEBOOK_COVERS } from "./defaults";
import { isTaskScheduled } from "./dispatcher";
import type { CardSize, EntityAction, EntityGraph, LayoutCardKind, PaperStyle, TaskEntity } from "./types";

const PRIORITY_ORDER = { high: 0, normal: 1, low: 2 } as const;

const COVER_MAP: Array<[RegExp, string]> = [
  [/\b(?:vert\s+sauge|sauge|sage)\b/, NOTEBOOK_COVERS.sage],
  [/\b(?:terracotta|terre\s+cuite)\b/, NOTEBOOK_COVERS.terracotta],
  [/\b(?:ardoise|slate)\b/, NOTEBOOK_COVERS.slate],
  [/\b(?:expresso|espresso|cafe|marron)\b/, NOTEBOOK_COVERS.espresso],
  [/\b(?:lin|linen|sable|sand)\b/, NOTEBOOK_COVERS.linen],
  [/\b(?:noir|obsidian|anthracite)\b/, NOTEBOOK_COVERS.obsidian],
];

const PAPER_MAP: Array<[RegExp, PaperStyle]> = [
  [/\b(?:quadrille\w*|grid|carreaux?)\b/, "grid"],
  [/\b(?:pointille\w*|dotted|points)\b/, "dotted"],
  [/\b(?:vierge|blank|uni)\b/, "blank"],
  [/\b(?:ligne\w*|lined|raye\w*)\b/, "lined"],
];

const CATEGORY_MAP: Array<[RegExp, string]> = [
  [/\b(?:seances?\s+de\s+travail|travail|work)\b/, "work"],
  [/\b(?:reunions?|meetings?|appel|call)\b/, "meeting"],
  [/\b(?:focus|concentr\w*)\b/, "focus"],
  [/\b(?:perso\w*|personal)\b/, "personal"],
];

const COLOR_MAP: Array<[RegExp, string]> = [
  [/\b(?:violet\w*|purple)\b/, "#7C3AED"],
  [/\b(?:bleu\w*|blue)\b/, "#2563EB"],
  [/\b(?:vert\w*|green)\b/, "#16A34A"],
  [/\b(?:ambre|amber|orange)\b/, "#D97706"],
  [/\b(?:rouge|red|corail|coral)\b/, "#DC2626"],
];

const COUNT_WORDS: Record<string, number> = {
  un: 1, une: 1, one: 1, deux: 2, two: 2, trois: 3, three: 3, quatre: 4, four: 4, cinq: 5, five: 5, six: 6,
};

const EMOJI_RULES: Array<[RegExp, string]> = [
  [/\b(?:appel|call|tel\w*|phone)\b/, "📞"],
  [/\b(?:mail|email|courriel|message)\b/, "✉️"],
  [/\b(?:reunion|meeting|sync|point)\b/, "🗓️"],
  [/\b(?:design|maquette|ui|figma|croquis)\b/, "🎨"],
  [/\b(?:code|dev|bug|test|deploy|build|api)\b/, "💻"],
  [/\b(?:doc\w*|rapport|report|ecrire|write|redig\w*|note)\b/, "📝"],
  [/\b(?:cours\w*|achat|budget|facture|devis|shop)\b/, "🛒"],
  [/\b(?:sport|run|marche|yoga|sante)\b/, "🏃"],
];

const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const say = (lang: "fr" | "en", fr: string, en: string): string => (lang === "fr" ? fr : en);
const countMsg = (lang: "fr" | "en", n: number, fr: [string, string, string], en: [string, string, string]): string => {
  const [zero, one, many] = lang === "fr" ? fr : en;
  return (n === 0 ? zero : n === 1 ? one : many).replace("{n}", String(n));
};
const activePage = (g: EntityGraph) => g.notebookPages.find((p) => p.id === g.visuals.notebook.activePageId) ?? g.notebookPages[0]!;
const capitalize = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function inferCategory(title: string): string {
  const f = fold(title);
  return CATEGORY_MAP.find(([rx]) => rx.test(f))?.[1] ?? "work";
}

function pickEmoji(task: TaskEntity): string {
  const f = fold(task.title);
  const hit = EMOJI_RULES.find(([rx]) => rx.test(f))?.[1];
  if (hit) return hit;
  if (task.priority === "high") return "⚡";
  if (task.category === "personal") return "🌿";
  return task.category === "meeting" ? "🗓️" : "📌";
}

function parseTimeRange(raw: string): { startMin: number; endMin: number; cleanTitle: string } | null {
  const clk = "(?:\\d{1,2}:\\d{2}(?:\\s*(?:am|pm))?|\\d{1,2}\\s*h(?:eures?)?(?:\\s*\\d{1,2})?|\\d{1,2}\\s*(?:am|pm)|midi|minuit|noon|midnight)";
  const rx = new RegExp(`(${clk}|\\b\\d{1,2})\\s*(?:-|–|—|à|a|to)\\s*(${clk})`, "i");
  const m = rx.exec(raw);
  if (!m?.[1] || !m[2]) return null;
  const period = /(?:am|pm)$/i.exec(m[2])?.[0];
  const leftRaw = period && !/[ap]m$/i.test(m[1]) ? `${m[1]}${period}` : m[1];
  const startMin = asMinutes(leftRaw);
  const endMin = asMinutes(m[2]);
  if (startMin === null || endMin === null || endMin <= startMin) return null;
  const stripped = raw.replace(m[0], " ")
    .replace(/^\s*(?:ajoute[rz]?|add|planifie[rz]?|schedule|cree[rz]?|create)\b\s*/i, "")
    .replace(/\b(?:demain|tomorrow|aujourd['’]?hui|today|de|from|entre|between)\b/gi, " ")
    .replace(/\s+/g, " ").trim();
  return { startMin, endMin, cleanTitle: capitalize(stripped) || "Bloc" };
}

function findFreeSlot(occupied: Array<[number, number]>, duration: number, startFrom = 540): number | null {
  for (let s = startFrom; s + duration <= 1440; s += 15) {
    if (!occupied.some(([a, b]) => s < b && a < s + duration)) return s;
  }
  return null;
}

function compileResize(norm: string, graph: EntityGraph): EntityAction[] {
  const actions: EntityAction[] = [];
  const clauses = norm.split(/\b(?:et|and|,|puis|then)\b/);
  const kinds: Array<[RegExp, LayoutCardKind]> = [
    [/\b(?:taches?|tasks?)\b/, "tasks"],
    [/\b(?:calendrier|calendar|agenda)\b/, "calendar"],
    [/\b(?:carnet|notebook)\b/, "notebook"],
    [/\b(?:notes?)\b/, "note"],
  ];
  for (const clause of clauses) {
    const big = /\b(?:agrandi\w*|enlarg\w*|expand\w*|bigger|plus\s+grand\w*)\b/.test(clause);
    const small = /\b(?:redui\w*|shrink\w*|smaller|plus\s+petit\w*|compact\w*)\b/.test(clause);
    if (!big && !small) continue;
    const size: CardSize = big ? "L" : "S";
    for (const [rx, kind] of kinds) {
      if (!rx.test(clause)) continue;
      for (const card of graph.visuals.layout.cards.filter((c) => c.kind === kind)) {
        actions.push({ type: "resize_card", cardId: card.id, size });
      }
    }
  }
  return actions;
}

export function compileEntityCommand(prompt: string, graph: EntityGraph, lang: "fr" | "en" = "fr"): { actions: EntityAction[]; summary: string } | null {
  const raw = prompt.trim();
  if (!raw) return null;
  const f = fold(raw);
  const page = activePage(graph);
  const selectedDate = graph.visuals.calendar.selectedDate;

  if (/\b(?:transform\w*|convert\w*|pass\w*|turn|make)\b.*\b(?:carnet|notebook)\b.*\bjournal\b/.test(f)) {
    return { actions: [{ type: "transform_entity", kind: "notebook", entityId: page.id, toKind: "journal" }], summary: say(lang, "Carnet transformé en journal personnel.", "Transformed notebook into a personal journal.") };
  }
  if (/\b(?:organis\w*|structur\w*|convert\w*|transform\w*)\b.*\b(?:idee\w*|idea\w*|carnet|notebook)\b/.test(f)) {
    const actions: EntityAction[] = page.items
      .filter((it) => (it.kind === "text" || it.kind === "bullet") && it.text.trim() && !it.entityId)
      .map((it) => ({ type: "transform_entity", kind: "notebook_item", entityId: it.id, pageId: page.id, toKind: "task" }));
    return { actions, summary: countMsg(lang, actions.length, ["Aucune idée à organiser dans le carnet.", "1 idée organisée en tâche liée.", "{n} idées organisées en tâches liées."], ["No notebook ideas to organize.", "Organized 1 idea into a linked task.", "Organized {n} ideas into linked tasks."]) };
  }
  if (/\bpriorit\w*\b.*\b(?:carnet|notebook|page)\b|\b(?:carnet|notebook)\b.*\bpriorit\w*\b/.test(f)) {
    const linked = new Set(page.items.filter((it) => it.kind === "task_ref" && it.entityId).map((it) => it.entityId!));
    const highs = graph.tasks.filter((t) => t.status !== "done" && t.priority === "high");
    const pool = highs.length ? highs : graph.tasks.filter((t) => t.status !== "done").slice(0, 5);
    const actions: EntityAction[] = pool.filter((t) => !linked.has(t.id)).map((t) => ({ type: "link_entity", sourceKind: "task", sourceId: t.id, targetKind: "notebook", pageId: page.id }));
    return { actions, summary: countMsg(lang, actions.length, ["Aucune nouvelle priorité à ajouter au carnet.", "1 priorité ajoutée au carnet.", "{n} priorités ajoutées au carnet."], ["No new priority items to add to notebook.", "Added 1 priority item to notebook.", "Added {n} priority items to notebook."]) };
  }
  if (/\b(?:planifi\w*|schedul\w*)\b.*\b(?:toutes?\s+mes\s+taches?|all\s+(?:my\s+)?tasks?|mes\s+taches?|my\s+tasks?)\b/.test(f)) {
    const occupied: Array<[number, number]> = graph.timeBlocks.filter((b) => b.date === selectedDate).map((b) => [b.startMin, b.endMin]);
    const pending = [...graph.tasks.filter((t) => t.status !== "done" && !isTaskScheduled(graph, t.id))]
      .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.createdAt - b.createdAt);
    const actions: EntityAction[] = [];
    for (const task of pending) {
      const dur = task.estimatedMinutes ?? 30;
      const start = findFreeSlot(occupied, dur, 540);
      if (start === null) continue;
      occupied.push([start, start + dur]);
      actions.push({ type: "schedule_task", taskId: task.id, date: selectedDate, startMin: start, endMin: start + dur });
    }
    return { actions, summary: countMsg(lang, actions.length, ["Aucune tâche à planifier.", "1 tâche planifiée sans conflit.", "{n} tâches planifiées sans conflit."], ["No tasks to schedule.", "Scheduled 1 task without conflicts.", "Scheduled {n} tasks without conflicts."]) };
  }
  const capMatch = /\b(?:plus\s+que|seulement|only\s+have|only|reste)\b.*?(\d+(?:[.,]\d+)?)\s*(?:h(?:eures?)?|hours?)(?:\s*(\d{1,2}))?\b|\b(\d+(?:[.,]\d+)?)\s*(?:heures?|hours?)\b.*\b(?:aujourd|today|dispo\w*|available)\b/.exec(f);
  if (capMatch) {
    const hrs = Number((capMatch[1] ?? capMatch[3] ?? "0").replace(",", "."));
    const mins = Number(capMatch[2] ?? "0");
    const maxMinutes = Math.max(15, Math.round(hrs * 60 + mins));
    return { actions: [{ type: "trim_schedule_capacity", date: selectedDate, maxMinutes }], summary: say(lang, `Programme ajusté à ${maxMinutes} min sans supprimer de tâches.`, `Trimmed schedule to ${maxMinutes} min without deleting tasks.`) };
  }
  if (/\b(?:decal\w*|report\w*|mov\w*|postpon\w*|push)\b.*\b(?:pas\s+termin\w*|non\s+termin\w*|unfinished|incomplete|pending|restant\w*)\b.*\b(?:demain|tomorrow)\b/.test(f)) {
    const toDate = addDays(selectedDate, 1);
    return { actions: [{ type: "reschedule_pending", fromDate: selectedDate, toDate }], summary: say(lang, `Tâches non terminées décalées au ${toDate}.`, `Moved unfinished tasks to ${toDate}.`) };
  }
  if (/\b(?:fais(?:-moi)?|cree\w*|ajoute\w*|make|create|write|take)\b.*\bnote\b.*\b(?:sur|about|for|pour|reunion|meeting|appel|call)\b/.test(f)) {
    const words = f.split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !["note", "pour", "about", "avec", "fais", "make", "create"].includes(w));
    const dayBlocks = graph.timeBlocks.filter((b) => b.date === selectedDate);
    const pool = dayBlocks.length ? dayBlocks : graph.timeBlocks;
    const matched = pool.find((b) => words.some((w) => fold(b.title).includes(w)))
      ?? (/\b(?:reunion|meeting|appel|call)\b/.test(f) ? pool.find((b) => b.category === "meeting") : undefined)
      ?? pool[0];
    const title = matched ? `Notes · ${matched.title}` : say(lang, "Notes de réunion", "Meeting notes");
    return { actions: [{ type: "add_note", title, content: "", noteType: "text", linkedEventId: matched?.id, addLayoutCard: true, cardSize: "S" }], summary: say(lang, `Note créée${matched ? ` et liée à "${matched.title}"` : ""}.`, `Created note${matched ? ` linked to "${matched.title}"` : ""}.`) };
  }
  if (/\b(?:allege\w*|epur\w*|simplif\w*|declutter|minimal\w*|cleaner)\b/.test(f)) {
    const actions: EntityAction[] = graph.visuals.layout.cards
      .filter((c) => c.kind === "note" || c.kind === "indicator")
      .map((c) => ({ type: "set_card_visibility", cardId: c.id, visible: false }));
    actions.push({ type: "update_layout_visuals", showProgressIndicator: false, compactMode: true });
    return { actions, summary: say(lang, "Espace allégé sans supprimer vos données.", "Decluttered workspace without deleting any data.") };
  }
  if (/\b(?:reorganis\w*|reorganiz\w*|concentr\w*|focus)\b/.test(f)) {
    const cards = graph.visuals.layout.cards;
    const cal = cards.find((c) => c.kind === "calendar");
    const tsk = cards.find((c) => c.kind === "tasks");
    const nb = cards.find((c) => c.kind === "notebook");
    const ind = cards.find((c) => c.kind === "indicator");
    const actions: EntityAction[] = [{ type: "update_layout_visuals", showProgressIndicator: true, compactMode: false }];
    if (cal) actions.push({ type: "resize_card", cardId: cal.id, size: "L" });
    if (tsk) actions.push({ type: "resize_card", cardId: tsk.id, size: "S" });
    const ordered = [cal?.id, tsk?.id, ind?.id, nb?.id].filter((id): id is string => Boolean(id));
    if (ordered.length) actions.push({ type: "reorder_cards", cardIds: ordered });
    return { actions, summary: say(lang, "Espace réorganisé pour la concentration.", "Reorganized workspace for focus.") };
  }
  if (/\b(?:carnet|notebook|couverture|cover)\b/.test(f)) {
    const coverColor = COVER_MAP.find(([rx]) => rx.test(f))?.[1];
    const paperStyle = PAPER_MAP.find(([rx]) => rx.test(f))?.[1];
    if (coverColor || paperStyle) return { actions: [{ type: "update_notebook_visuals", ...(coverColor ? { coverColor } : {}), ...(paperStyle ? { paperStyle } : {}) }], summary: say(lang, "Style du carnet mis à jour.", "Updated notebook appearance.") };
  }
  const paperOnly = /\bpapier\b|\bpaper\b|\b(?:quadrille\w*|pointille\w*|vierge|ligne\w*|dotted|blank)\b/.test(f) ? PAPER_MAP.find(([rx]) => rx.test(f))?.[1] : undefined;
  if (paperOnly) return { actions: [{ type: "update_notebook_visuals", paperStyle: paperOnly }], summary: say(lang, "Papier du carnet mis à jour.", "Updated notebook paper.") };
  if (/\b(?:arrach\w*|detache\w*|tear(?:\s+off)?)\b.*\b(?:page|feuille|sheet)\b/.test(f)) {
    const looseSheet = /\b(?:volante|loose|bureau|desk)\b/.test(f);
    return { actions: [{ type: "tear_off_page", pageId: page.id, saveSheet: true, looseSheet }], summary: say(lang, "Page arrachée et enregistrée.", "Tore off page and saved it.") };
  }
  const resizeActions = compileResize(f, graph);
  if (resizeActions.length) return { actions: resizeActions, summary: say(lang, "Taille des cartes mise à jour.", "Updated card sizes.") };
  const notesMatch = /\b(?:ajoute\w*|cree\w*|add|create)\s+(\d+|un|une|one|deux|two|trois|three|quatre|four|cinq|five|six)\s+(?:petites?\s+|small\s+)?notes?\b/.exec(f);
  if (notesMatch?.[1]) {
    const count = Math.min(8, Number(notesMatch[1]) || COUNT_WORDS[notesMatch[1]] || 1);
    const small = /\b(?:petite\w*|small|mini)\b/.test(f);
    const actions: EntityAction[] = Array.from({ length: count }, (_, i) => ({
      type: "add_note", title: say(lang, `Idée ${i + 1}`, `Idea ${i + 1}`), content: "", noteType: "memo", addLayoutCard: true, cardSize: small ? "S" : "M",
    }));
    return { actions, summary: countMsg(lang, count, ["Aucune note ajoutée.", "1 note ajoutée.", "{n} notes ajoutées."], ["No notes added.", "Added 1 note.", "Added {n} notes."]) };
  }
  const catHit = CATEGORY_MAP.find(([rx]) => rx.test(f))?.[1];
  const colorHit = COLOR_MAP.find(([rx]) => rx.test(f))?.[1];
  if (catHit && colorHit && !/\b(?:ajoute|add|tache|task)\b/.test(f)) {
    return { actions: [{ type: "update_calendar_visuals", categoryColors: { [catHit]: colorHit } }], summary: say(lang, `Couleur de "${catHit}" mise à jour.`, `Updated color for "${catHit}".`) };
  }
  if (/\b(?:emoji\w*|icone\w*)\b.*\b(?:taches?|tasks?)\b|\b(?:taches?|tasks?)\b.*\b(?:emoji\w*)\b/.test(f)) {
    const actions: EntityAction[] = graph.tasks.filter((t) => !t.emoji).map((t) => ({ type: "update_task", taskId: t.id, emoji: pickEmoji(t) }));
    return { actions, summary: countMsg(lang, actions.length, ["Toutes vos tâches ont déjà un emoji.", "Emoji ajouté à 1 tâche.", "Emojis ajoutés à {n} tâches."], ["All tasks already have an emoji.", "Added an emoji to 1 task.", "Added emojis to {n} tasks."]) };
  }
  const rangeHit = parseTimeRange(raw);
  if (rangeHit) {
    const date = /\b(?:demain|tomorrow)\b/.test(f) ? addDays(selectedDate, 1) : selectedDate;
    return { actions: [{ type: "add_time_block", title: rangeHit.cleanTitle, date, startMin: rangeHit.startMin, endMin: rangeHit.endMin, category: inferCategory(rangeHit.cleanTitle) }], summary: say(lang, `Bloc "${rangeHit.cleanTitle}" ajouté.`, `Added block "${rangeHit.cleanTitle}".`) };
  }
  const taskMatch = /^(?:ajoute[rz]?|cree[rz]?|nouvelle|add|new|create)\s+(?:une\s+|a\s+)?(?:t[âa]che|task)\s*[:\-]?\s*(.+)$/i.exec(raw);
  if (taskMatch?.[1]) {
    let title = taskMatch[1].trim();
    const durHit = /\b(\d{1,3})\s*(?:min(?:utes?)?|mn|m)\b|\b(\d{1,2})\s*h(?:eures?)?\b/i.exec(title);
    let estimatedMinutes: number | undefined;
    if (durHit) {
      estimatedMinutes = durHit[1] ? Number(durHit[1]) : Number(durHit[2]) * 60;
      title = title.replace(durHit[0], "").replace(/\(\s*\)/g, "").replace(/\s+/g, " ").trim();
    }
    const priority = /\b(?:urgent|prioritaire|high)\b/i.test(title) ? "high" : "normal";
    return { actions: [{ type: "add_task", title: capitalize(title), priority, category: inferCategory(title), ...(estimatedMinutes ? { estimatedMinutes } : {}) }], summary: say(lang, `Tâche "${capitalize(title)}" ajoutée.`, `Added task "${capitalize(title)}".`) };
  }
  return null;
}
