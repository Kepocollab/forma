import { detectLang } from "./planPrompt";
import { hasKey, hasPair, numberAt, secondsAt, tokenize, type Token } from "./planTokens";
import type { PlanLang } from "./planTypes";

export type ShotKind = "prompt" | "diagram" | "schedule" | "board" | "blocks";
export const SHOT_KINDS: readonly ShotKind[] = ["prompt", "diagram", "schedule", "board", "blocks"];

export interface StoryShotSpec {
  title: string;
  start: number;
  end: number;
  kind: ShotKind;
  caption: string;
}

export interface StoryPlan {
  lang: PlanLang;
  label: string;
  title: string;
  total: number;
  shots: StoryShotSpec[];
}

const SUBJECT_KEYS = ["presenter", "present", "introduce", "showcase", "presente", "lancer", "launch", "pour", "for", "about", "sur"];
const SUBJECT_STOP = new Set(["le", "la", "les", "l", "un", "une", "de", "du", "des", "notre", "nos", "mon", "ma", "mes", "the", "a", "an", "our", "my", "en", "in", "et", "and"]);

export function isStoryboardPrompt(prompt: string): boolean {
  const tokens = tokenize(prompt);
  return hasKey(tokens, ["storyboard", "storyboards", "scenarimage"]) || hasPair(tokens, "story", "board");
}

function subjectOf(tokens: readonly Token[]): string {
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    if (!SUBJECT_KEYS.includes(tokens[i]?.key ?? "")) continue;
    const words: string[] = [];
    for (let k = i + 1; k < tokens.length && words.length < 4; k += 1) {
      const token = tokens[k];
      if (!token || token.sep !== "" || SUBJECT_KEYS.includes(token.key)) break;
      if (words.length === 0 && SUBJECT_STOP.has(token.key)) continue;
      if (token.num !== null) break;
      words.push(token.raw);
    }
    if (words.length > 0) return words.join(" ");
  }
  return "";
}

function shotCount(tokens: readonly Token[]): number {
  for (let i = 0; i < tokens.length; i += 1) {
    const value = numberAt(tokens, i);
    const unit = tokens[i + 1]?.key ?? "";
    if (value !== null && ["plans", "scenes", "shots", "sequences", "cases", "panels", "frames"].includes(unit)) {
      return Math.max(1, Math.min(6, value));
    }
  }
  return 3;
}

/** Boundaries: a short hook (20 %) then equal parts, so 15 s → 0–3, 3–9, 9–15. */
export function shotBoundaries(total: number, count: number): number[] {
  if (count <= 1) return [0, total];
  // Short prompts may ask for more shots than seconds. Allocate in 100 ms
  // ticks only in that case, with strict bounds and the same final time.
  const scale = count > total ? 10 : 1;
  const end = Math.round(total * scale);
  const first = Math.min(end - count + 1, Math.max(1, Math.round(end * 0.2)));
  const out = [0, first / scale];
  for (let k = 1; k < count; k += 1) out.push((first + Math.round(((end - first) * k) / (count - 1))) / scale);
  return out;
}

const FORMA_TITLES: Record<PlanLang, string[]> = {
  fr: ["La demande", "Le diagramme", "Le planning", "Le kanban", "Les blocs", "La sortie"],
  en: ["The request", "The diagram", "The schedule", "The board", "The blocks", "The launch"],
};
const STORY_TITLES: Record<PlanLang, string[]> = {
  fr: ["L’accroche", "La démonstration", "Le résultat", "Les détails", "La preuve", "L’appel à l’action"],
  en: ["The hook", "The demo", "The result", "The details", "The proof", "The call to action"],
};
const KIND_ORDER: ShotKind[] = ["prompt", "diagram", "schedule", "board", "blocks", "schedule"];

export function parseStoryboardPrompt(prompt: string): StoryPlan {
  const tokens = tokenize(prompt);
  const lang = detectLang(tokens);
  let total = 15;
  for (let i = 0; i < tokens.length; i += 1) {
    const seconds = secondsAt(tokens, i);
    if (seconds !== null) {
      total = Math.max(3, Math.min(180, seconds));
      break;
    }
  }
  const count = shotCount(tokens);
  const subject = subjectOf(tokens);
  const product = subject.length > 0 ? subject : lang === "fr" ? "Votre projet" : "Your project";
  const aboutForma = /forma/i.test(subject) || hasKey(tokens, ["diagramme", "diagram", "planning"]);
  const titles = aboutForma ? FORMA_TITLES[lang] : STORY_TITLES[lang];
  const bounds = shotBoundaries(total, count);
  const promptLine = aboutForma
    ? lang === "fr" ? "Planifie ma sortie" : "Plan my launch"
    : lang === "fr" ? `Présente ${product}` : `Introduce ${product}`;
  const shots: StoryShotSpec[] = [];
  for (let k = 0; k < count; k += 1) {
    const kind = KIND_ORDER[k] ?? "schedule";
    shots.push({ title: titles[k] ?? `${lang === "fr" ? "Plan" : "Shot"} ${k + 1}`, start: bounds[k] ?? 0, end: bounds[k + 1] ?? total, kind, caption: kind === "prompt" ? promptLine : "" });
  }
  const launch = hasKey(tokens, ["presenter", "present", "lancer", "launch", "lancement", "introduce"]);
  const label = lang === "fr" ? (launch ? "Film de lancement" : "Storyboard") : launch ? "Launch film" : "Storyboard";
  const title = lang === "fr" ? `${product} en ${total} s` : `${product} in ${total} s`;
  return { lang, label, title, total, shots };
}

export function buildStoryboardProgram(story: StoryPlan): string {
  const refs = story.shots.map((_shot, index) => `shot${index + 1}`);
  const lines = [
    "root = Surface([board])",
    `board = StoryBoard(${JSON.stringify(story.label)}, ${JSON.stringify(story.title)}, ${story.total}, [${refs.join(", ")}], ${JSON.stringify(story.lang)})`,
  ];
  story.shots.forEach((shot, index) => {
    lines.push(`shot${index + 1} = StoryShot(${JSON.stringify(shot.title)}, ${shot.start}, ${shot.end}, ${JSON.stringify(shot.kind)}, ${JSON.stringify(shot.caption)})`);
  });
  return lines.join("\n");
}

/** Shots announced by the board vs shots whose statement has fully arrived in the buffer. */
export function storyboardProgress(code: string): { done: number; total: number } | null {
  const board = /^board = StoryBoard\(.*\[([^\]]*)\]/m.exec(code);
  if (!board?.[1]) return null;
  const total = board[1].split(",").map((part) => part.trim()).filter(Boolean).length;
  const done = code.split("\n").filter((line) => /^shot\d+ = StoryShot\(.*\)\s*$/.test(line)).length;
  return { done: Math.min(done, total), total };
}
