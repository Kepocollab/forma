/**
 * Reads a log request in plain words ("trace-moi les logs", "qu'est-ce qui a cassé ?",
 * "j'ai poussé quoi hier ?") and builds the OpenUI program that shows them.
 * Deterministic and local: the lines themselves are read by `LogStream`, never invented here.
 */
import { LOG_SOURCE_IDS, type LogLang, type LogSourceId } from "@/logs/logSources";

export interface LogRequest {
  readonly sources: readonly LogSourceId[];
  readonly level: "all" | "err";
}

/** Lowercase, unaccented, plain apostrophes. */
const plain = (s: string): string => s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

// Unambiguous: the word itself asks for logs.
const LOG_WORD = /\b(?:logs?|git log|journaux|logfiles?|stack ?traces?|tail -f)\b/;
// "log in", "se loguer", "login": an account, not a log.
const LOGIN = /\b(?:log ?in|log ?out|login|logout|se log(?:uer|ger)?|logue)\b/;
// A diary or a logbook of the person's life belongs to the notebook.
const DIARY = /\b(?:journal (?:intime|de bord perso|de gratitude|alimentaire)|carnet|mon journal\b(?! (?:de|du|des) (?:build|serveur|app|git|erreurs?)))/;

// Technical context words: a vague word ("historique", "erreurs") only counts beside one of them.
const TECH = /\b(?:git|github|commits?|repo|depots?|branches?|code|build|pipeline|deploy(?:ment)?|deploiement|serveur|server|app|appli|application|forma|prs?|pull requests?|issues?|merge|push|stash|compil\w*|generations?|mes espaces)\b|(?<!-)\bci\b/;
const HISTORY = /\b(?:historique|history|activite|activity|journal|traces?|chronologie|timeline)\b/;
const ERRORS = /\b(?:erreurs?|errors?|bugs?|crash\w*|plante\b|plantage|foire|cass\w*|broke|broken|fail\w*|echou\w*|echec|ko|rouge|red)\b/;
// Human phrasings that only name the tool world: they always mean "show me what happened".
const HUMAN = [
  /\bca a (?:plante|crashe|casse|foire)\b/,
  /\b(?:j'ai|on a|qu'est-ce que j'ai|qu'ai-je) (?:push|pushe|pousse|commite?|merge)\b/,
  /\b(?:derniers?|dernieres?|recent(?:e|es|s)?) (?:commits?|modifs?|modifications|changements|pushs?)\b/,
  /\bwhat did i (?:push|commit|break|change)\b|\brecent (?:activity|commits|changes)\b/,
  /\bpourquoi (?:la ci|le build|les tests?|ca) (?:echoue|plante|casse|est rouge|fail)\w*/,
  /\bwhy (?:did|is|does) (?:the )?(?:ci|build|tests?) (?:fail|failing|red|broken)\w*/,
  /\b(?:quoi de neuf|des nouvelles) (?:sur|dans|cote) (?:git|github|le repo|le code|mon code|le depot|forma|l'app)\b/,
];
// Subjectless questions ("qu'est-ce qui s'est passé ?") only count alone or beside a tool word:
// "qu'est-ce qui s'est passé avec Paul" is a conversation, not a log.
const OPEN_QUESTION = /\b(?:(?:qu'est-ce qui|qu'est ce qui|quoi|ce qui) (?:s'est passe|a bouge|a change|a casse|a plante|cloche|coince)|quoi de neuf|what(?:'s| is| has)? (?:happened|changed|broke|new|going on))\b/;
const FILLER = /\b(?:dis[- ]moi|montre[- ]moi|alors|bon|du coup|et|aujourd'hui|hier|cette nuit|ce matin|depuis hier|today|yesterday|overnight|so|then)\b|[?!.,;:\s]/g;
const isOpenQuestion = (text: string, tech: boolean): boolean =>
  OPEN_QUESTION.test(text) && (tech || text.replace(OPEN_QUESTION, "").replace(FILLER, "") === "");
// The life domains Forma already covers: an "historique" of these is not a log.
const LIFE = /\b(?:depenses?|achats?|budget|argent|courses|poids|sommeil|eau|(?:ma|mes|la|les) plantes?|repas|recettes?|abonnements?|medicaments?|habitudes?|sport|calories|navigation|recherche|youtube|netflix)\b/;

const SOURCE_WORDS: ReadonlyArray<readonly [LogSourceId, RegExp]> = [
  ["git", /\b(?:git(?! ?hub)|commits?|commite?|branches?|stash|depot local|repo local|modifs?|modifications|changements|push\w*|pousse|merge|rebase|diff)\b/],
  ["github", /\b(?:github|pipeline|actions|prs?|pull requests?|issues?|reviews?|checks?)\b|(?<!-)\bci\b/],
  ["forma", /\b(?:forma|l'app|l'appli|l'application|the app|mes espaces|my spaces|generations?|espaces?)\b/],
];

const GITHUB_BENCH_RE = /\b(?:github\s+actions|pull\s+requests?|open\s+prs?|pr\s*#\d+)\b/;

/** Null when the words are not a log request; otherwise which sources and which level to open. */
export function readLogRequest(prompt: string): LogRequest | null {
  const text = plain(prompt);
  if (!text || text.length > 160 || LOGIN.test(text) || DIARY.test(text)) return null;
  const strong = LOG_WORD.test(text);
  if (!strong && GITHUB_BENCH_RE.test(text)) return null;
  const tech = TECH.test(text);
  const human = HUMAN.some((rx) => rx.test(text)) || isOpenQuestion(text, tech);
  const vague = (HISTORY.test(text) || ERRORS.test(text)) && tech;
  if (!strong && !human && !vague) return null;
  if (!strong && LIFE.test(text) && !tech) return null;
  const named = SOURCE_WORDS.filter(([, rx]) => rx.test(text)).map(([id]) => id);
  return { sources: named.length ? LOG_SOURCE_IDS.filter((id) => named.includes(id)) : LOG_SOURCE_IDS, level: ERRORS.test(text) ? "err" : "all" };
}

const TITLE: Record<LogLang, (req: LogRequest) => string> = {
  fr: (req) => (req.level === "err" ? "Logs" : req.sources.length === 1 ? `Logs ${label(req.sources[0])}` : "Logs"),
  en: (req) => (req.level === "err" ? "Logs" : req.sources.length === 1 ? `${label(req.sources[0])} logs` : "Logs"),
};
const label = (id: LogSourceId | undefined): string => (id === "github" ? "GitHub" : id === "forma" ? "TRAIT" : "Git");

export function logTitle(req: LogRequest, lang: LogLang): string { return TITLE[lang](req); }

/** The OpenUI Lang program of one log stream; only literals the parser accepts. */
export function buildLogProgram(req: LogRequest, lang: LogLang): string {
  const sources = req.sources.map((s) => `"${s}"`).join(", ");
  return [
    "root = Surface([logs])",
    `logs = LogStream("${logTitle(req, lang)}", [${sources}], "${req.level}", "${lang}")`,
  ].join("\n");
}

const REPLY: Record<LogLang, (req: LogRequest) => string> = {
  fr: (req) => (req.level === "err" ? "Je trace les erreurs" : "Je trace les logs"),
  en: (req) => (req.level === "err" ? "Tracing the errors" : "Tracing the logs"),
};
export function logReply(req: LogRequest, lang: LogLang): string { return REPLY[lang](req); }
