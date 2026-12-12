import { expect, it } from "vitest";
import { buildBriefPlanSurface, buildPlanImpactProposal } from "@/context/impact/planImpact";
import { createPastedTextSource, SAMPLE_LAUNCH_BRIEF, SAMPLE_LAUNCH_MESSAGE } from "@/context/sources";
import { editExcerptTextInList, emptyContextRecord, isProposalStale, mergeSourcesIntoRecord, toggleExcerptInList } from "./contextWorkspaceHelpers";

it.each(["corrected", "deselected", "removed"])("invalidates a plan preview when the source passage is %s", (change) => {
  const update = createPastedTextSource({ ownerWorkspaceId: "ws-test", rawText: SAMPLE_LAUNCH_MESSAGE });
  const excerpt = update.excerpts[0];
  if (!excerpt) throw new Error("Missing QA passage");
  const surface = buildBriefPlanSurface({
    briefText: SAMPLE_LAUNCH_BRIEF, sourceId: "brief", sourceTitle: "Brief", sourceVersion: 1, excerptId: "brief-text",
  });
  const record = mergeSourcesIntoRecord(emptyContextRecord("ws-test"), [update.source], update.excerpts);
  const proposal = buildPlanImpactProposal({
    workspaceId: record.workspaceId, requestId: "test", baseRevision: record.revision, currentCode: surface.code,
    currentState: surface.initialState, source: update.source, excerpt, appliedFingerprints: [],
  });
  if (!proposal || proposal.kind !== "plan" || proposal.status !== "preview") throw new Error("Missing plan preview");
  expect(isProposalStale(proposal, record)).toBe(false);
  const excerpts = change === "corrected"
    ? editExcerptTextInList(record.excerpts, excerpt.id, "Il nous faut un jour de tests en plus.")
    : change === "deselected" ? toggleExcerptInList(record.excerpts, excerpt.id, false) : [];
  expect(isProposalStale(proposal, { ...record, excerpts })).toBe(true);
});
