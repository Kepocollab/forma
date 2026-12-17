/* Définitions OpenUI paresseuses (React.lazy + Suspense) des 10 outils Git (5) & GitHub (5). */
import { lazy, Suspense, type ComponentType } from "react";
import { defineComponent, reactive, type ComponentRenderProps } from "@openuidev/react-lang";
import { z } from "zod";

function defineLazyGitOutil<T extends z.ZodObject<z.ZodRawShape>>(
  name: string,
  description: string,
  props: T,
  loader: () => Promise<ComponentType<ComponentRenderProps<z.infer<T>>>>,
) {
  const Lazy = lazy(async () => ({ default: await loader() }));
  return defineComponent({
    name,
    description,
    props,
    component: (renderProps) => (
      <Suspense fallback={<div className="min-h-[200px] w-full max-w-[468px]" aria-busy="true" />}>
        <Lazy {...renderProps} />
      </Suspense>
    ),
  });
}

const langSchema = z.enum(["fr", "en"]).default("fr");
const stateSchema = reactive(z.string());

/* ── Git · Local (5) ── */
export const GitCommitBox = defineLazyGitOutil(
  "GitCommitBox",
  "Two-tray Git commit bench (stage files & seal snapshot). Pass repo, branch, files[], $state, lang.",
  z.object({ repo: z.string().default("portfolio-site"), branch: z.string().default("etude-lumen"), files: z.array(z.string()).default([]), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/git").then((m) => m.GitCommitBox.component),
);

export const GitTimeMachine = defineLazyGitOutil(
  "GitTimeMachine",
  "Git history time ruler to inspect past snapshots or safely revert. Pass repo, $state, lang.",
  z.object({ repo: z.string().default("portfolio-site"), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/git").then((m) => m.GitTimeMachine.component),
);

export const GitBranchSwitch = defineLazyGitOutil(
  "GitBranchSwitch",
  "Visual railway of Git branches with animated HEAD glide & merge. Pass repo, activeBranch, $state, lang.",
  z.object({ repo: z.string().default("portfolio-site"), activeBranch: z.string().default("etude-lumen"), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/git").then((m) => m.GitBranchSwitch.component),
);

export const GitSyncBridge = defineLazyGitOutil(
  "GitSyncBridge",
  "Visual Local Git <-> GitHub bridge with animated Push/Pull arcs. Pass repo, ahead, behind, $state, lang.",
  z.object({ repo: z.string().default("portfolio-site"), ahead: z.number().default(2), behind: z.number().default(1), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/git").then((m) => m.GitSyncBridge.component),
);

export const GitConflictArbiter = defineLazyGitOutil(
  "GitConflictArbiter",
  "Side-by-side Git merge conflict resolver (Yours vs Online vs Both). Pass branch, $state, lang.",
  z.object({ branch: z.string().default("etude-lumen"), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/git").then((m) => m.GitConflictArbiter.component),
);

/* ── GitHub · Online (5) ── */
export const GitHubPrGate = defineLazyGitOutil(
  "GitHubPrGate",
  "Pull Request readiness desk (checks, review notes & merge stamp). Pass title, route, $state, lang.",
  z.object({ title: z.string().default("PR #14 · Étude de cas Lumen"), route: z.string().default("etude-lumen → main"), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/github").then((m) => m.GitHubPrGate.component),
);

export const GitHubDiffLens = defineLazyGitOutil(
  "GitHubDiffLens",
  'Visual code diff (curtain wipe, plain summary, lines + margin notes). Pass title, mode ("curtain"|"summary"|"lines"), $state, lang.',
  z.object({ title: z.string().default("Ce qui a changé"), mode: z.enum(["curtain", "summary", "lines"]).default("curtain"), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/github").then((m) => m.GitHubDiffLens.component),
);

export const GitHubIssuesBoard = defineLazyGitOutil(
  "GitHubIssuesBoard",
  "GitHub issues & bugs board with FLIP sorting and inline add. Pass title, items[], $state, lang.",
  z.object({ title: z.string().default("Tickets ouverts"), items: z.array(z.string()).default([]), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/github").then((m) => m.GitHubIssuesBoard.component),
);

export const GitHubCiBench = defineLazyGitOutil(
  "GitHubCiBench",
  "4-station GitHub Actions CI bench with plain failure fix & rerun. Pass repo, failingStep, $state, lang.",
  z.object({ repo: z.string().default("budget-cli"), failingStep: z.string().default("csv::parses_french_amounts"), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/github").then((m) => m.GitHubCiBench.component),
);

export const GitHubRepoShelf = defineLazyGitOutil(
  "GitHubRepoShelf",
  "GitHub repository & releases overview (version, stars, PRs/issues, health). Pass repo, $state, lang.",
  z.object({ repo: z.string().default("portfolio-site"), state: stateSchema, lang: langSchema }),
  () => import("./components/outils/github").then((m) => m.GitHubRepoShelf.component),
);

export const ALL_GIT_OUTIL_COMPONENTS = [
  GitCommitBox, GitTimeMachine, GitBranchSwitch, GitSyncBridge, GitConflictArbiter,
  GitHubPrGate, GitHubDiffLens, GitHubIssuesBoard, GitHubCiBench, GitHubRepoShelf,
] as const;

export const ALL_GIT_OUTIL_REFS = [
  GitCommitBox.ref, GitTimeMachine.ref, GitBranchSwitch.ref, GitSyncBridge.ref, GitConflictArbiter.ref,
  GitHubPrGate.ref, GitHubDiffLens.ref, GitHubIssuesBoard.ref, GitHubCiBench.ref, GitHubRepoShelf.ref,
] as const;

export function preloadGitOutilChunks(): void {
  void import("./components/outils/git");
  void import("./components/outils/github");
}
