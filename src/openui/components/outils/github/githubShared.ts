/* Hook live GitHub, validateurs URL sûrs & données démo de repli (lecture seule) pour les 5 outils GitHub. */
import { useCallback, useEffect, useState } from "react";
import {
  clearGitBridgeCache, configureGitHubConnection, fetchGitDiff, fetchGitHubOverview, fetchGitHubPrDiff, fetchGitHubStatus,
  fetchGitHubUserRepos, fetchGitStatus, GITHUB_STATUS_EVENT, isOwnerRepo,
  type GitDiffPayload, type GitHubOverviewPayload, type GitHubUserRepo,
} from "@/engine/gitBridgeClient";
import type { GitLang } from "../git/gitShared";

export interface PrReviewNote { readonly id: string; readonly who: string; readonly msg: string; readonly done: boolean; }
export interface DiffFileModel {
  readonly id: string;
  readonly label: string;
  readonly fullPath?: string;
  readonly plus?: number;
  readonly minus?: number;
  readonly redacted?: boolean;
  readonly beforeTitle: string;
  readonly beforeNote: string;
  readonly afterTitle: string;
  readonly afterNote: string;
  readonly before: string;
  readonly after: string;
  readonly summaries: ReadonlyArray<{ readonly title: string; readonly stat: string }>;
  readonly lines: ReadonlyArray<{ readonly t: "ctx" | "add" | "del"; readonly txt: string }>;
}
export interface IssueEntry {
  readonly id: string; readonly num: number; readonly title: string;
  readonly repo: string; readonly urgent: boolean; readonly done: boolean; readonly note: string;
}
export interface RepoEntry {
  readonly id: string; readonly name: string; readonly version: readonly [number, number, number];
  readonly stars: number; readonly prs: number; readonly issues: number;
  readonly health: string; readonly healthOk: boolean;
  readonly langs: ReadonlyArray<{ readonly n: string; readonly pct: number; readonly col: string }>;
  readonly notes: readonly string[];
}

export function safeGhUrl(raw: string | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase();
    return host === "github.com" || host.endsWith(".github.com") ? u.toString() : null;
  } catch { return null; }
}

const FILE_EXT_RX = /\.(?:ts|tsx|js|jsx|mjs|css|scss|html|astro|md|json|yaml|yml|rs|py|svg|png|webp)$/i;
export function extractOwnerRepoHint(...inputs: readonly (string | undefined)[]): string | undefined {
  for (const input of inputs) {
    if (!input) continue;
    const trimmed = input.trim();
    if (isOwnerRepo(trimmed) && !FILE_EXT_RX.test(trimmed)) return trimmed;
    for (const m of trimmed.matchAll(/\b([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\b/g)) {
      if (m[1] && isOwnerRepo(m[1]) && !FILE_EXT_RX.test(m[1])) return m[1];
    }
  }
  return undefined;
}

export interface LiveGitHubOverviewState {
  readonly data: GitHubOverviewPayload | null;
  readonly repo: string;
  readonly activeRepo: string;
  readonly connectedRepos: readonly GitHubUserRepo[];
  readonly isConnected: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly refresh: () => void;
  readonly selectRepo: (fullName: string) => void;
}

function toGhError(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) return err.message.trim();
  return typeof err === "string" && err.trim().length > 0 ? err.trim() : "Network error";
}

export function useLiveGitHubOverview(repoHint?: string): LiveGitHubOverviewState {
  const [data, setData] = useState<GitHubOverviewPayload | null>(null);
  const [repo, setRepo] = useState("");
  const [connectedRepos, setConnectedRepos] = useState<readonly GitHubUserRepo[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [picked, setPicked] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => { clearGitBridgeCache(); setTick((n) => n + 1); }, []);
  const selectRepo = useCallback((fullName: string) => {
    const clean = fullName.trim();
    if (!isOwnerRepo(clean)) return;
    setPicked(clean);
    void configureGitHubConnection({ defaultRepo: clean });
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent<{ connected?: boolean }>).detail;
      if (detail && !detail.connected) setPicked("");
      setTick((n) => n + 1);
    };
    window.addEventListener(GITHUB_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(GITHUB_STATUS_EVENT, onStatus);
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    let alive = true;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const direct = repoHint?.trim();
        let target = direct && isOwnerRepo(direct) ? direct : picked;
        const status = await fetchGitHubStatus(ac.signal);
        if (!alive || ac.signal.aborted) return;
        const connected = status?.connected === true;
        const repos = connected ? ((await fetchGitHubUserRepos(status?.username || undefined, ac.signal)) ?? []) : [];
        if (!alive || ac.signal.aborted) return;
        if (!target) {
          const preferred = status?.defaultRepo ?? "";
          target = isOwnerRepo(preferred) ? preferred : repos[0]?.fullName ?? "";
        }
        if (!target) {
          const st = await fetchGitStatus(ac.signal);
          if (!alive || ac.signal.aborted) return;
          if (st && isOwnerRepo(st.remoteRepo)) target = st.remoteRepo.trim();
        }
        if (alive) { setIsConnected(connected); setConnectedRepos(repos); }
        if (!target) { if (alive) { setData(null); setRepo(""); setError(null); setLoading(false); } return; }
        const overview = await fetchGitHubOverview(target, ac.signal);
        if (!alive || ac.signal.aborted) return;
        setRepo(target); setData(overview); setError(null); setLoading(false);
      } catch (err: unknown) {
        if (alive && !ac.signal.aborted) { setData(null); setError(toGhError(err)); setLoading(false); }
      }
    })();
    return () => { alive = false; ac.abort(); };
  }, [repoHint, picked, tick]);

  return { data, repo, activeRepo: repo, connectedRepos, isConnected, loading, error, refresh, selectRepo };
}

export function useLiveDiffFiles(title: string, lang: GitLang) {
  const [files, setFiles] = useState<readonly DiffFileModel[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => { clearGitBridgeCache(); setTick((n) => n + 1); }, []);
  useEffect(() => {
    const ac = new AbortController();
    let alive = true;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const prNum = Number.parseInt(/#(\d+)/.exec(title)?.[1] ?? "", 10);
        let repoHint = extractOwnerRepoHint(title);
        if (!repoHint && Number.isFinite(prNum)) {
          const ghSt = await fetchGitHubStatus(ac.signal);
          if (!alive || ac.signal.aborted) return;
          if (ghSt?.connected && isOwnerRepo(ghSt.defaultRepo)) repoHint = ghSt.defaultRepo.trim();
        }
        if (!repoHint && Number.isFinite(prNum)) {
          const st = await fetchGitStatus(ac.signal);
          if (!alive || ac.signal.aborted) return;
          if (st && isOwnerRepo(st.remoteRepo)) repoHint = st.remoteRepo.trim();
        }
        const payload = Number.isFinite(prNum) && repoHint
          ? await fetchGitHubPrDiff(repoHint, prNum, ac.signal)
          : await fetchGitDiff(ac.signal);
        if (!alive || ac.signal.aborted) return;
        setFiles(payload ? mapBridgeDiffToModels(payload.files, lang) : null);
        setError(null);
        setLoading(false);
      } catch (err: unknown) {
        if (alive && !ac.signal.aborted) { setFiles(null); setError(toGhError(err)); setLoading(false); }
      }
    })();
    return () => { alive = false; ac.abort(); };
  }, [title, lang, tick]);
  return { files, loading, error, refresh } as const;
}

export function fmtGhDate(iso: string | undefined, lang: GitLang): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(lang === "en" ? "en-US" : "fr-FR", { day: "numeric", month: "short" });
}

const INK_PALETTE = ["var(--prussian)", "var(--forest)", "var(--amber)", "var(--terra)", "var(--verm)"] as const;
const LANG_COLOR_MAP: Readonly<Record<string, string>> = {
  typescript: "var(--prussian)", javascript: "var(--amber)", rust: "var(--terra)",
  css: "var(--forest)", python: "var(--prussian)", html: "var(--verm)",
};
export function langColor(name: string, idx: number): string {
  return LANG_COLOR_MAP[name.toLowerCase()] ?? INK_PALETTE[idx % INK_PALETTE.length]!;
}

export function mapBridgeDiffToModels(files: GitDiffPayload["files"], lang: GitLang): readonly DiffFileModel[] {
  const fr = lang !== "en";
  return files.slice(0, 8).map((f) => {
    const redacted = Boolean(f.redacted);
    const lines = redacted ? [] : f.lines.slice(0, 90).map((l) => ({ t: l.kind === "ins" ? ("add" as const) : l.kind === "del" ? ("del" as const) : ("ctx" as const), txt: l.text }));
    const dels = lines.filter((l) => l.t === "del").slice(0, 2).map((l) => l.txt).join("\n");
    const adds = lines.filter((l) => l.t === "add").slice(0, 2).map((l) => l.txt).join("\n");
    return {
      id: f.path, label: f.path.split("/").pop() || f.path, fullPath: f.path, plus: f.plus, minus: f.minus, redacted,
      beforeTitle: redacted ? (fr ? "Fichier sensible masqué" : "Sensitive file redacted") : (fr ? "Avant (supprimé)" : "Before (removed)"),
      beforeNote: `−${f.minus}`,
      afterTitle: redacted ? (fr ? "Fichier sensible masqué" : "Sensitive file redacted") : (fr ? "Après (ajouté)" : "After (added)"),
      afterNote: `+${f.plus}`,
      before: redacted ? (fr ? "Contenu masqué" : "Content redacted") : (dels || (fr ? "(aucune suppression)" : "(no deletions)")),
      after: redacted ? (fr ? "Contenu masqué" : "Content redacted") : (adds || (fr ? "(aucun ajout)" : "(no additions)")),
      summaries: [{ title: redacted ? `${f.path} · ${fr ? "Fichier sensible masqué" : "Sensitive file redacted"}` : f.path, stat: `+${f.plus} −${f.minus}` }],
      lines,
    };
  });
}

export function buildDefaultPrNotes(lang: GitLang): readonly PrReviewNote[] {
  const fr = lang !== "en";
  return [
    { id: "n1", who: "@sam-k · lumen-cover.webp", msg: fr ? "Compresser l’image de couverture pour mobile" : "Compress cover image for mobile", done: false },
    { id: "n2", who: "@sam-k · index.astro", msg: fr ? "Raccourcir le titre de la carte à 1 ligne" : "Shorten card headline to 1 line", done: false },
  ];
}

export function buildDefaultDiffFiles(lang: GitLang): readonly DiffFileModel[] {
  const fr = lang !== "en";
  return [
    {
      id: "astro", label: "index.astro", beforeTitle: fr ? "Mes derniers travaux" : "My latest projects", beforeNote: fr ? "Ancien titre long" : "Long old title",
      afterTitle: fr ? "Étude de cas · Lumen" : "Case study · Lumen", afterNote: fr ? "Titre court + WebP" : "Short title + WebP",
      before: "<h2>Mes derniers travaux</h2>", after: "<h2>Étude · Lumen</h2>",
      summaries: [{ title: fr ? "Nouvelle section « Étude Lumen »" : "Added Lumen case study section", stat: "+14 −1" }, { title: fr ? "Titre raccourci sur 1 ligne" : "Shortened title to 1 line", stat: "+1 −2" }],
      lines: [
        { t: "ctx", txt: '<section class="featured">' }, { t: "del", txt: "  <h2>Mes derniers travaux et essais</h2>" },
        { t: "add", txt: "  <h2>Étude de cas · Lumen</h2>" }, { t: "add", txt: '  <img src="/lumen-cover.webp" loading="lazy" />' }, { t: "ctx", txt: "</section>" },
      ],
    },
    {
      id: "tokens", label: "tokens.json", beforeTitle: fr ? "Rouge pâle #D96666" : "Pale red #D96666", beforeNote: fr ? "Contraste 3.4:1" : "3.4:1 contrast",
      afterTitle: fr ? "Vermillon #B8333A" : "Vermilion #B8333A", afterNote: fr ? "Contraste AA 5.1:1" : "AA 5.1:1 contrast",
      before: '"ink": "#D96666"', after: '"ink": "#B8333A"',
      summaries: [{ title: fr ? "Contraste alerte renforcé (AA 5.1:1)" : "Alert ink contrast raised (AA 5.1:1)", stat: "+2 −2" }],
      lines: [{ t: "ctx", txt: '"alert": {' }, { t: "del", txt: '  "ink": "#D96666",' }, { t: "add", txt: '  "ink": "#B8333A",' }, { t: "add", txt: '  "contrast": "AA 5.1:1"' }, { t: "ctx", txt: "}" }],
    },
  ];
}

export function buildDefaultIssues(rawItems: readonly string[], lang: GitLang): readonly IssueEntry[] {
  const fr = lang !== "en";
  if (rawItems.length > 0) {
    return rawItems.slice(0, 8).map((raw, i) => {
      const [title, repo] = raw.split("|").map((s) => s.trim());
      return { id: `i-custom-${i}`, num: 25 + i, title: title || raw, repo: repo || "portfolio-site", urgent: i === 0, done: false, note: fr ? "Exemple de démonstration · lecture seule." : "Read-only demo sample." };
    });
  }
  return [
    { id: "i9", num: 9, title: fr ? "Montants FR avec espace cassent le CSV" : "FR amounts with spaces break CSV import", repo: "budget-cli", urgent: true, done: false, note: fr ? "Affecte « 1 250,50 € » dans le parser principal." : "Affects “1 250,50 €” in the main CSV parser." },
    { id: "i22", num: 22, title: fr ? "Images lentes sur mobile" : "Slow images on mobile", repo: "portfolio-site", urgent: false, done: false, note: fr ? "Lié à PR #14 — conversion WebP en cours." : "Linked to PR #14 — WebP conversion active." },
    { id: "i61", num: 61, title: fr ? "Contraste couleurs d’alerte AA" : "Alert token AA contrast", repo: "design-tokens", urgent: false, done: false, note: fr ? "Relecture demandée par @sam-k il y a 3 jours." : "Review requested by @sam-k 3 days ago." },
  ];
}

export function buildDefaultRepos(lang: GitLang): readonly RepoEntry[] {
  const fr = lang !== "en";
  return [
    { id: "portfolio", name: "portfolio-site", version: [1, 4, 0], stars: 42, prs: 2, issues: 3, health: fr ? "Sain" : "Healthy", healthOk: true, langs: [{ n: "Astro / TS", pct: 68, col: "var(--prussian)" }, { n: "CSS", pct: 24, col: "var(--amber)" }, { n: "Markdown", pct: 8, col: "var(--terra)" }], notes: fr ? ["Étude de cas Lumen ajoutée à l’accueil", "Marges mobiles ajustées"] : ["Lumen case study added to home", "Mobile grid spacing fixed"] },
    { id: "budget", name: "budget-cli", version: [0, 9, 2], stars: 7, prs: 0, issues: 1, health: fr ? "CI rouge" : "CI failing", healthOk: false, langs: [{ n: "Rust", pct: 88, col: "var(--terra)" }, { n: "Tests", pct: 12, col: "var(--forest)" }], notes: fr ? ["Import CSV français avec espaces insécables", "Export mensuel sans dépendance"] : ["French CSV parsing with spaces", "Zero-dep monthly summary export"] },
    { id: "tokens", name: "design-tokens", version: [2, 1, 0], stars: 118, prs: 1, issues: 0, health: fr ? "1 relecture" : "1 review", healthOk: true, langs: [{ n: "JSON", pct: 74, col: "var(--forest)" }, { n: "CSS", pct: 26, col: "var(--prussian)" }], notes: fr ? ["Couleurs d’alerte recalibrées AA 5.1:1", "Mode Charcoal aligné avec Vellum"] : ["Alert colors calibrated to AA 5.1:1", "Charcoal aligned with Vellum"] },
  ];
}
