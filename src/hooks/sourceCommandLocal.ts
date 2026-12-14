import { assignmentRefine } from "@/composition/program";
import { createPastedTextSource } from "@/context/sources";
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { isPrivateWorkspace } from "@/engine/workspaceStore";
import type { StreamMode } from "@/engine/types";
import { refinePlaceBoard } from "@/geography/refinePlaces";
import { readPlanFromCode } from "@/plan/planCode";
import { classifyPlanCommand, planRefine } from "@/plan/planRefine";
import { foldKey } from "@/plan/planTokens";

/** The parts of a refine that can be answered without any model call. */
export interface LocalRefineContext {
  instruction: string;
  fr: boolean;
  workspaceId: string;
  code: string;
  state: Record<string, unknown>;
  workspace: { status?: string; localOnly?: boolean; code?: string } | undefined;
  hasPrivateSources: boolean;
  mode: StreamMode;
  /** A verified AI destination is configured, so an open-ended refine can be offered. */
  available: boolean;
  notify: (message: string) => void;
  refine: (instruction: string) => void;
  impact: (source: LocalSource, excerpts: SourceExcerpt[], planOnly: boolean) => boolean;
  commit: (stateChanges: Record<string, unknown>, label: string) => boolean;
  consent: (instruction: string) => void;
  /** Calm, actionable message shown only when a model is genuinely required. */
  keyNeeded: string;
}

/**
 * Local-first refine: the built-in editors answer first, and the cloud consent
 * prompt is offered only after every deterministic path has declined.
 */
export function runLocalRefine(ctx: LocalRefineContext): "stream" | "local" | "preserve" {
  const { code, fr, instruction: clean, state } = ctx;
  const privateWorkspace = isPrivateWorkspace(ctx.workspace ?? {});
  const keyBlocked = () => ctx.mode === "live" && !ctx.available && !privateWorkspace;
  if (ctx.workspace?.status === "locked") {
    ctx.notify(fr ? "Déverrouille cet espace pour le modifier." : "Unlock this space to edit.");
    return "preserve";
  }
  if (code.includes("AssignmentBoard(")) {
    if (!assignmentRefine(code, clean, state)) {
      ctx.notify(fr ? "Nomme le champ à ajouter, ou modifie les groupes dans l’espace." : "Name the field to add, or edit the groups on the board.");
      return "preserve";
    }
    ctx.refine(clean);
    return "stream";
  }
  if (/^[ \t]*[\w$]+[ \t]*=[ \t]*PlaceBoard\s*\(/mu.test(code)) {
    const change = refinePlaceBoard(code, state, clean);
    if (change?.kind === "apply") {
      if (ctx.commit(change.stateChanges, fr ? "Lieux mis à jour" : "Places updated")) return "local";
      ctx.notify(fr ? "Modification non enregistrée. Ta demande reste ici." : "Change not saved. Your request is still here.");
    } else ctx.notify(change?.message ?? (fr ? "Précise le lieu à modifier." : "Name the place to edit."));
    return "preserve";
  }
  if (code.includes("QuoteDecision(") || /(?:MonthlyLedger|DayPlanner|EvidenceGrid)\(/.test(code)) {
    const pasted = createPastedTextSource({ ownerWorkspaceId: ctx.workspaceId, rawText: clean });
    return ctx.impact(pasted.source, pasted.excerpts, false) ? "local" : "preserve";
  }
  if (!ctx.hasPrivateSources && !privateWorkspace) {
    if (keyBlocked()) { ctx.notify(ctx.keyNeeded); return "preserve"; }
    ctx.refine(clean);
    return "stream";
  }
  if (code.includes("ProjectPlan(")) {
    const command = classifyPlanCommand(clean);
    if (command.kind === "question") {
      const phrase = " " + foldKey(clean).replace(/[^a-z0-9]+/g, " ") + " ";
      const named = readPlanFromCode(code, state)?.tasks.filter(task =>
        phrase.includes(" " + foldKey(task.name).replace(/[^a-z0-9]+/g, " ").trim() + " "));
      const task = named?.length === 1 ? named[0] : undefined;
      ctx.notify(task ? task.name + " : " + task.days + (fr ? " jour" : " day") + (task.days > 1 ? "s" : "")
        : fr ? "Pour lire sa durée, nomme une seule tâche." : "Name one task to check its duration.");
      return "preserve";
    }
    const planEdit = planRefine(code, clean, state);
    if (command.kind !== "none" && (!planEdit || planEdit.kind === "error")) {
      ctx.notify(planEdit?.message ?? (fr ? "Précise la modification souhaitée." : "Specify the change to make."));
      return "preserve";
    }
    if (command.kind === "add-task" || command.kind === "duration" && command.op === "set"
      || !ctx.hasPrivateSources && !ctx.workspace?.localOnly && planEdit) {
      if (keyBlocked()) { ctx.notify(ctx.keyNeeded); return "preserve"; }
      ctx.refine(clean);
      return "stream";
    }
    const pasted = createPastedTextSource({ ownerWorkspaceId: ctx.workspaceId, rawText: clean });
    if (ctx.impact(pasted.source, pasted.excerpts, true)) return "local";
    if (planEdit) {
      if (keyBlocked()) { ctx.notify(ctx.keyNeeded); return "preserve"; }
      ctx.refine(clean);
      return "stream";
    }
  }
  if (ctx.mode === "live" && ctx.available) {
    ctx.consent(clean);
    return "preserve";
  }
  if (!ctx.hasPrivateSources && !code.includes("ProjectPlan(")) {
    ctx.refine(clean);
    return "stream";
  }
  ctx.notify(ctx.mode === "live" ? ctx.keyNeeded
    : fr ? "Précise l’élément à modifier, ou modifie-le dans l’espace." : "Name the item to change, or edit it in the tool.");
  return "preserve";
}
