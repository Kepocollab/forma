/* Resolves clicked OutilClarify choices to a catalog tool while preserving the user's original prompt data. */
import { routeGitOutilPrompt } from "@/engine/gitOutilsIntent";
import { routeOutilPrompt } from "@/engine/outilsIntent";
import { routeSystemPrompt } from "@/engine/systemOutilsIntent";
import { isDrawableToolId, TOOL_CATALOG, type DrawableToolId } from "@/engine/toolCatalog";
import { routeWorkspacePrompt } from "@/engine/workspaceIntent";

const ALL_CONNECTORS = ["gmail", "drive", "calendar", "git", "github", "monid"] as const;
const CALENDAR_EXACT = new Set(["agenda", "calendrier", "calendar", "mon agenda", "my calendar"]);

const normLabel = (raw: string): string =>
  raw.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Maps a clicked OutilClarify label (or explicit toolId) to a single catalog tool, or undefined when broad/multi-tool. */
export function resolveClarifyTargetTool(
  choice: string,
  lang: "fr" | "en",
  explicitToolId?: string,
): DrawableToolId | undefined {
  if (explicitToolId && isDrawableToolId(explicitToolId)) return explicitToolId;
  const clean = normLabel(choice);
  if (!clean) return undefined;
  const exact = TOOL_CATALOG.find(
    (e) => normLabel(e.id) === clean || normLabel(e.titleFr) === clean || normLabel(e.titleEn) === clean,
  );
  if (exact) return exact.id;
  const ws = routeWorkspacePrompt(choice, { lang, connectedPlugins: ALL_CONNECTORS });
  const wsId = ws.kind === "workspace" && ws.toolIds.length === 1 ? ws.toolIds[0] : undefined;
  const git = routeGitOutilPrompt(choice, lang);
  const gitId = git && git.toolIds.length === 1 ? git.toolIds[0] : undefined;
  const sys = routeSystemPrompt(choice, lang);
  const sysId = sys && sys.toolIds.length === 1 ? sys.toolIds[0] : undefined;
  const outil = routeOutilPrompt(choice, { lang, mode: "offline", connectedPlugins: ALL_CONNECTORS });
  const outilId = outil.kind === "tool" && outil.toolIds.length === 1 ? outil.toolIds[0] : undefined;
  const hits = [outilId, wsId, gitId, sysId].filter((id): id is NonNullable<typeof id> => Boolean(id));
  if (hits.length === 1) {
    if (hits[0] !== "calendar" && /\b(?:agenda|calendar)\b/.test(clean)) return undefined;
    return hits[0];
  }
  if (hits.length === 0 && CALENDAR_EXACT.has(clean)) return "calendar";
  return undefined;
}

export interface ClarifyPickReplay {
  readonly prompt: string;
  readonly targetToolId?: DrawableToolId;
  readonly baseCode?: string;
  readonly fromClarify: boolean;
}

/** Combines a clicked OutilClarify choice with the user's original prompt and resolves its catalog targetToolId. */
export function buildClarifyPickReplay(opts: {
  readonly choice: string;
  readonly originalPrompt: string;
  readonly fromClarify: boolean;
  readonly lang: "fr" | "en";
  readonly explicitToolId?: string;
}): ClarifyPickReplay {
  const p = opts.choice.trim();
  const orig = opts.originalPrompt.trim();
  const prompt = opts.fromClarify && orig && !p.toLowerCase().includes(orig.toLowerCase()) ? `${p} (${orig})` : p;
  const targetToolId = opts.explicitToolId && isDrawableToolId(opts.explicitToolId)
    ? opts.explicitToolId
    : opts.fromClarify
      ? resolveClarifyTargetTool(p, opts.lang)
      : undefined;
  return { prompt, targetToolId, baseCode: opts.fromClarify ? "" : undefined, fromClarify: opts.fromClarify };
}
