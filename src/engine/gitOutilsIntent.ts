/* Catalogue & routeur déterministe/secours des 10 outils Git (5) & GitHub (5) OpenUI. */
import type { OutilLang } from "./outilsCatalog";

export type GitOutilId =
  | "git-commit" | "git-temps" | "git-branches" | "git-pont" | "git-conflit"
  | "gh-pr" | "gh-diff" | "gh-issues" | "gh-ci" | "gh-depot";

export interface GitOutilMeta {
  readonly id: GitOutilId;
  readonly component: string;
  readonly domain: "git" | "github";
  readonly ink: "terra" | "amber" | "prussian" | "forest" | "verm";
  readonly titleFr: string;
  readonly titleEn: string;
  readonly stmtId: string;
  readonly stateVar: string;
}

export const ALL_GIT_OUTIL_IDS: readonly GitOutilId[] = [
  "git-commit", "git-temps", "git-branches", "git-pont", "git-conflit",
  "gh-pr", "gh-diff", "gh-issues", "gh-ci", "gh-depot",
] as const;

export const GIT_OUTIL_META: Readonly<Record<GitOutilId, GitOutilMeta>> = {
  "git-commit": { id: "git-commit", component: "GitCommitBox", domain: "git", ink: "terra", titleFr: "Boîte à Commit", titleEn: "Commit Box", stmtId: "gCommit", stateVar: "$stGitCommit" },
  "git-temps": { id: "git-temps", component: "GitTimeMachine", domain: "git", ink: "amber", titleFr: "Machine à Temps Git", titleEn: "Git Time Machine", stmtId: "gTemps", stateVar: "$stGitTemps" },
  "git-branches": { id: "git-branches", component: "GitBranchSwitch", domain: "git", ink: "prussian", titleFr: "Plan d’Aiguillage", titleEn: "Branch Switch", stmtId: "gBranches", stateVar: "$stGitBranches" },
  "git-pont": { id: "git-pont", component: "GitSyncBridge", domain: "git", ink: "prussian", titleFr: "Pont Local ↔ GitHub", titleEn: "Local ↔ GitHub Bridge", stmtId: "gPont", stateVar: "$stGitPont" },
  "git-conflit": { id: "git-conflit", component: "GitConflictArbiter", domain: "git", ink: "verm", titleFr: "Arbitre de Conflit", titleEn: "Conflict Arbiter", stmtId: "gConflit", stateVar: "$stGitConflit" },
  "gh-pr": { id: "gh-pr", component: "GitHubPrGate", domain: "github", ink: "forest", titleFr: "Guichet de PR", titleEn: "Pull Request Gate", stmtId: "gPr", stateVar: "$stGhPr" },
  "gh-diff": { id: "gh-diff", component: "GitHubDiffLens", domain: "github", ink: "prussian", titleFr: "Loupe Avant / Après", titleEn: "Visual Diff Lens", stmtId: "gDiff", stateVar: "$stGhDiff" },
  "gh-issues": { id: "gh-issues", component: "GitHubIssuesBoard", domain: "github", ink: "amber", titleFr: "Porte-fiches Issues", titleEn: "GitHub Issues", stmtId: "gIssues", stateVar: "$stGhIssues" },
  "gh-ci": { id: "gh-ci", component: "GitHubCiBench", domain: "github", ink: "verm", titleFr: "Banc d’Essai CI", titleEn: "CI Check Bench", stmtId: "gCi", stateVar: "$stGhCi" },
  "gh-depot": { id: "gh-depot", component: "GitHubRepoShelf", domain: "github", ink: "terra", titleFr: "Fiche de Dépôt", titleEn: "Repository Shelf", stmtId: "gDepot", stateVar: "$stGhDepot" },
};

const J = JSON.stringify;

export function buildGitOutilCall(id: GitOutilId, lang: OutilLang, stateVar: string, repo?: string): string {
  const fr = lang !== "en";
  const r = repo?.trim();
  const fallbackRepo = r || (fr ? "mon-depot" : "my-repo");
  switch (id) {
    case "git-commit": return `GitCommitBox(${J(fallbackRepo)}, "main", [], ${stateVar}, ${J(lang)})`;
    case "git-temps": return `GitTimeMachine(${J(fallbackRepo)}, ${stateVar}, ${J(lang)})`;
    case "git-branches": return `GitBranchSwitch(${J(fallbackRepo)}, "main", ${stateVar}, ${J(lang)})`;
    case "git-pont": return `GitSyncBridge(${J(fallbackRepo)}, 2, 1, ${stateVar}, ${J(lang)})`;
    case "git-conflit": return `GitConflictArbiter("main", ${stateVar}, ${J(lang)})`;
    case "gh-pr": return `GitHubPrGate(${J(r ? `${r} · ${fr ? "Pull requests" : "Pull requests"}` : (fr ? "Pull request active" : "Active pull request"))}, ${J(r ? `${r} · HEAD → main` : "HEAD → main")}, ${stateVar}, ${J(lang)})`;
    case "gh-diff": return `GitHubDiffLens(${J(r ? `${r} · ${fr ? "Diff" : "Diff"}` : (fr ? "Ce qui a changé" : "What changed"))}, "curtain", ${stateVar}, ${J(lang)})`;
    case "gh-issues": return `GitHubIssuesBoard(${J(r ? `${r} · ${fr ? "Issues" : "Issues"}` : (fr ? "Tickets ouverts" : "Open issues"))}, [], ${stateVar}, ${J(lang)})`;
    case "gh-ci": return `GitHubCiBench(${J(fallbackRepo)}, "tests", ${stateVar}, ${J(lang)})`;
    case "gh-depot": return `GitHubRepoShelf(${J(fallbackRepo)}, ${stateVar}, ${J(lang)})`;
  }
}

export function buildGitOutilProgram(id: GitOutilId, lang: OutilLang = "fr", repo?: string): string {
  const m = GIT_OUTIL_META[id];
  return [`root = Surface([${m.stmtId}])`, `${m.stateVar} = ""`, `${m.stmtId} = ${buildGitOutilCall(id, lang, m.stateVar, repo)}`].join("\n");
}

export function buildMultiGitOutilProgram(ids: readonly GitOutilId[], lang: OutilLang = "fr", repo?: string): string {
  const uniq = Array.from(new Set(ids)).slice(0, 3);
  if (uniq.length <= 1) return buildGitOutilProgram(uniq[0] ?? "gh-depot", lang, repo);
  const metas = uniq.map((id) => GIT_OUTIL_META[id]);
  return [
    `root = Surface([${metas.map((m) => m.stmtId).join(", ")}])`,
    ...metas.map((m) => `${m.stateVar} = ""`),
    ...metas.map((m) => `${m.stmtId} = ${buildGitOutilCall(m.id, lang, m.stateVar, repo)}`),
  ].join("\n");
}

const plain = (s: string): string => s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Explicit tool names open immediately; ambiguous asks let Live AI decide first and fall back here offline. */
const EXPLICIT_PATTERNS: ReadonlyArray<readonly [GitOutilId, RegExp]> = [
  ["git-commit", /\b(?:boite a commit|gitcommitbox|preparer (?:un |mon )?commit|stage(?:r)? mes fichiers|stage(?:\s+and)?\s+commit|commit\s+(?:my\s+)?(?:local\s+)?(?:git\s+)?changes|stage\s+(?:my\s+)?(?:local\s+)?(?:git\s+)?(?:files?|changes?)|git add|git commit)\b/],
  ["git-temps", /\b(?:machine a temps git|gittimemachine|remonter l'historique git|git revert|git reset)\b/],
  ["git-branches", /\b(?:plan d'aiguillage|gitbranchswitch|gerer mes branches|creer une branche|fusionner ma branche|git branch|git merge)\b/],
  ["git-pont", /\b(?:pont local|gitsyncbridge|git push|git pull|synchroniser avec github)\b/],
  ["git-conflit", /\b(?:arbitre de conflit|gitconflictarbiter|conflit (?:git|de merge|de fusion)|merge conflict)\b/],
  ["gh-pr", /\b(?:guichet de pr|githubprgate|pull requests?|open\s+prs?|mes prs?\b|pr #\d+|ma pr\b)\b/],
  ["gh-diff", /\b(?:loupe avant|githubdifflens|git diff|voir le diff|diff visuel)\b/],
  ["gh-issues", /\b(?:porte-fiches issues|githubissuesboard|issues? github|tickets? github|mes bugs github)\b/],
  ["gh-ci", /\b(?:banc d'essai ci|githubcibench|github actions|checks? ci|tests? ci|ci (?:checks?|tests?|runs?|status|failures?|errors?))\b/],
  ["gh-depot", /\b(?:fiche de (?:mon |ce |le )?depot|githubreposhelf|(?:mon|mes|ce) (?:depots?|repos?|projets?) github|(?:this|my|the) (?:github )?(?:repo|repository)|github (?:repo|repository)|publier une release|nouvelle release)\b/],
];

const AMBIGUOUS_PATTERNS: ReadonlyArray<readonly [readonly GitOutilId[], RegExp]> = [
  [["git-conflit"], /\b(?:conflit\s+(?:de\s+)?(?:git|merge|fusion|code|branche|version|fichier)|deux personnes ont modifie|meme ligne|meme fichier|ca bloque a la fusion|<<<<<<)\b/],
  [["git-temps"], /\b(?:j'ai casse (?:mon code|un truc|le site)|revenir en arriere.*(?:code|git|version|hier)|annuler (?:un |mon )?(?:changement|commit)|historique (?:de mon projet|git)|peur de perdre mon code)\b/],
  [["git-commit"], /\b(?:sauvegarder mes (?:modifs|changements|fichiers)|faire un commit|qu'est-ce que j'ai modifie|fichiers modifies|git status)\b/],
  [["git-branches"], /\b(?:branches?|piste d'essai|tester une idee sans casser|sans toucher au site|c'est quoi main|fusionner)\b/],
  [["git-pont"], /\b(?:mes (?:modifs|changements) sont pas sur github|envoyer (?:mon code|mes modifs) sur github|pousser sur github|recuperer (?:les modifs|ce qu'a fait)|difference entre git et github|(?:push|pull)\s+(?:sur|vers|to|from)\s+(?:github|origin|main|remote))\b/],
  [["gh-pr"], /\b(?:(?:relecture|review)\s+(?:de\s+|du\s+|des\s+|d')?(?:ma\s+|la\s+|cette\s+|mon\s+|le\s+)?(?:pr|pull request|code|diff|branche|commit|mr|repo|depot)|(?:code|pr|pull request)\s+(?:review|relecture)|est-ce que ma pr|valider avant d'integrer|integrer dans main|demande d'integration)\b/],
  [["gh-diff"], /\b(?:ce qui a change dans le code|compare(?:r)? avant et apres.*(?:code|fichier)|changements ligne par ligne)\b/],
  [["gh-issues"], /\b(?:quels bugs|liste des bugs|noter un bug|ouvrir un ticket|suivre les bugs)\b/],
  [["gh-ci"], /\b(?:pourquoi c'est rouge|build (?:en echec|rouge|casse)|tests? (?:en echec|qui echouent|rouges?)|ci (?:en echec|rouge|echoue)|robot github)\b/],
  [["gh-depot", "gh-pr"], /\b(?:qu'est[- ]?ce qui se passe sur github|quoi de neuf sur github|etat de (?:mon |mes )?(?:github|depots?|repos?)|mon github|vue d'ensemble github|sur github|publier une nouvelle version)\b/],
];

const GIT_BROAD_HINT = /\b(?:git|github|commit|branche|pull request|merge|(?:push|pull)\s+(?:sur|vers|to|from)\s+(?:github|origin|main|remote)|release|issue|diff|depot|repo)\b/;

export interface GitOutilRouteResult {
  readonly toolIds: readonly GitOutilId[];
  readonly confidence: "explicit" | "ambiguous";
  readonly code: string;
  readonly title: string;
  readonly reply: string;
}

function extractRepoHint(clean: string): string | undefined {
  return /\b([a-z0-9_.-]+\/[a-z0-9_.-]+)\b/.exec(clean)?.[1];
}

export function isGitHubOrGitTopic(prompt: string): boolean {
  const clean = plain(prompt);
  return (
    GIT_BROAD_HINT.test(clean) ||
    EXPLICIT_PATTERNS.some(([, rx]) => rx.test(clean)) ||
    AMBIGUOUS_PATTERNS.some(([, rx]) => rx.test(clean))
  );
}

export function openGitToolsInCode(code: string): GitOutilId[] {
  return ALL_GIT_OUTIL_IDS.filter((id) => code.includes(`${GIT_OUTIL_META[id].component}(`));
}

export function routeGitOutilPrompt(prompt: string, lang: OutilLang = "fr"): GitOutilRouteResult | null {
  const clean = plain(prompt);
  if (clean.length < 3) return null;
  const fr = lang !== "en";
  const repo = extractRepoHint(clean);

  const explicitMatches: Array<{ id: GitOutilId; idx: number }> = [];
  for (const [id, rx] of EXPLICIT_PATTERNS) {
    const m = rx.exec(clean);
    if (m) explicitMatches.push({ id, idx: m.index });
  }
  if (explicitMatches.length > 0) {
    explicitMatches.sort((a, b) => a.idx - b.idx);
    const ids = explicitMatches.map((h) => h.id).slice(0, 3);
    const title = ids.map((id) => (fr ? GIT_OUTIL_META[id].titleFr : GIT_OUTIL_META[id].titleEn)).join(" · ");
    return {
      toolIds: ids,
      confidence: "explicit",
      code: buildMultiGitOutilProgram(ids, lang, repo),
      title,
      reply: fr ? `${title} prêt sur ton atelier.` : `${title} ready on your workspace.`,
    };
  }

  for (const [ids, rx] of AMBIGUOUS_PATTERNS) {
    if (rx.test(clean)) {
      const title = ids.map((id) => (fr ? GIT_OUTIL_META[id].titleFr : GIT_OUTIL_META[id].titleEn)).join(" · ");
      return {
        toolIds: ids,
        confidence: "ambiguous",
        code: buildMultiGitOutilProgram(ids, lang, repo),
        title,
        reply: fr ? `${title} prêt sur ton atelier.` : `${title} ready on your workspace.`,
      };
    }
  }

  return null;
}
