import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { ContextLang, LocalSource, SourceAnchor, SourceExcerpt } from "../types";
import { computeFingerprint, utf8ByteLength } from "./limits";
import { listWorkspaceFacts, reviewEditedCells, type WorkspaceFact } from "./visibleFacts";

export type Workspace = SavedWorkspace & { contextRevision?: number };
export type ContextSource = { source: LocalSource; excerpts: SourceExcerpt[] };
type Input = { source: LocalSource; excerpts: readonly SourceExcerpt[] };
export type FactReview = {
  id: string;
  label: string;
  before: string;
  after?: string;
  state: "same" | "changed" | "unavailable";
};

type Anchor = Extract<SourceAnchor, { kind: "workspace" }>;
type Captured = { excerpt: SourceExcerpt; anchor: Anchor; before: string };
const approval = Symbol("local draft fact review");
type Reviewed = FactReview & { [approval]?: string };
const factKey = /^[a-f0-9]{16}$/u;
const validRev = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const language = (value: unknown): value is ContextLang => value === "fr" || value === "en";
const checksum = (id: string, revision: number, text: string) => computeFingerprint(id + "@r" + revision + ":" + text);

function capture({ source, excerpts }: Input): Captured[] {
  const origin = source.referencedWorkspaceId, revision = source.referencedRevision;
  if (source.kind !== "workspace" || source.ownerWorkspaceId !== "draft" ||
      source.availability !== "ready" || !source.id || !origin || origin === "draft" ||
      !validRev(revision) || !validRev(source.version) || source.version < 1 ||
      !excerpts.length || excerpts.length > 48 || excerpts.some(excerpt => !excerpt || typeof excerpt.text !== "string")) return [];
  const text = excerpts.map(excerpt => excerpt.text).join("\n");
  if (source.rawText !== text || source.sizeBytes !== utf8ByteLength(text) ||
      source.fingerprint !== checksum(origin, revision, text)) return [];
  const ids = new Set<string>(), keys = new Set<string>(), result: Captured[] = [];
  for (const excerpt of excerpts) {
    const anchor = excerpt.anchor;
    if (excerpt.sourceId !== source.id || !excerpt.id || ids.has(excerpt.id) || !validRev(excerpt.version) ||
        excerpt.version < 1 || excerpt.version > source.version || anchor?.kind !== "workspace" ||
        anchor.workspaceId !== origin || !validRev(anchor.revision) || typeof anchor.field !== "string" || !anchor.field.trim() ||
        excerpt.label !== anchor.field) return [];
    if (anchor.factKey) {
      if (keys.has(anchor.factKey)) return [];
      keys.add(anchor.factKey);
    }
    const prefix = anchor.field + ": ";
    if (!excerpt.text.startsWith(prefix)) return [];
    const before = excerpt.text.slice(prefix.length);
    if (!before.trim()) return [];
    ids.add(excerpt.id);
    result.push({ excerpt, anchor, before });
  }
  return Math.min(...result.map(({ anchor }) => anchor.revision)) === revision ? result : [];
}

function indexFacts(current: Workspace, lang: ContextLang, chosen:readonly Captured[]) {
  const candidates = listWorkspaceFacts(current, lang);
  const requests=new Set<string>();
  const available=new Set(candidates.map(item=>item.reviewKey??item.key));
  for (const {anchor} of chosen) {
    if (anchor.lang===lang && anchor.factKey && !available.has(anchor.factKey)) requests.add(anchor.factKey);
  }
  candidates.push(...reviewEditedCells(current,requests));
  const byKey = new Map(candidates.map(item => [item.reviewKey??item.key, item]));
  return byKey.size === candidates.length ? byKey : new Map<string, WorkspaceFact>();
}

function receipt(source: LocalSource, { excerpt, anchor }: Captured, view: FactReview) {
  // The selected field, not the whole source version: approving one excerpt
  // must not invalidate another independently reviewed excerpt.
  return JSON.stringify([source.id, source.ownerWorkspaceId, source.referencedWorkspaceId, excerpt.id,
    excerpt.version, anchor.revision, anchor.factKey, anchor.lang, view.label, view.before, view.after]);
}

/** Compare only a readable local draft with the original workspace and the selected field. */
export function reviewFacts(input: Input, current: Workspace | undefined): FactReview[] {
  const indexes = new Map<ContextLang, Map<string, WorkspaceFact>>();
  const origin = current && current.id === input.source.referencedWorkspaceId && typeof current.code === "string" && current.code.trim() && !current.run ? current : undefined;
  const chosen=capture(input);
  return chosen.map<FactReview>(item => {
    const { excerpt, anchor, before } = item;
    const base = { id: excerpt.id, label: anchor.field, before };
    if (!origin || !anchor.factKey || !factKey.test(anchor.factKey) || !language(anchor.lang)) {
      return { ...base, state: "unavailable" };
    }
    let index = indexes.get(anchor.lang);
    if (!index) { index = indexFacts(origin, anchor.lang, chosen); indexes.set(anchor.lang, index); }
    const next = index.get(anchor.factKey);
    if (!next || next.label !== anchor.field) return { ...base, state: "unavailable" };
    const view: FactReview = { ...base, after: next.value, state: next.value === before ? "same" : "changed" };
    if (view.state === "changed") Object.defineProperty(view, approval, { value: receipt(input.source, item, view) });
    return view;
  });
}

// Tied to the open reader and exact result only; not a history saved with the source.
const replacements = new WeakMap<FactReview,{before:SourceExcerpt;written:SourceExcerpt}>();

export function undoFact(input:Input,decision:FactReview) {
  const record=replacements.get(decision);
  const version=input.source.version+1;
  if (!record || !validRev(version) || !input.excerpts.includes(record.written) || !capture(input).length) return;
  const excerpts=input.excerpts.map(item=>item===record.written ? {...record.before,version} : item);
  return withExcerpts(input.source,excerpts,version);
}

/** Apply exactly the reviewed change. No rebind, merge into another source, or outbound linkage. */
export function refreshFact(input: Input, current: Workspace | undefined, decision: FactReview): ContextSource | undefined {
  const witness = (decision as Reviewed)[approval];
  if (!current || !witness || decision.state !== "changed" || typeof decision.after !== "string") return;
  const live: Reviewed | undefined = reviewFacts(input, current).find(item => item.id === decision.id);
  if (!live || live.state !== "changed" || live[approval] !== witness ||
      live.label !== decision.label || live.before !== decision.before || live.after !== decision.after) return;
  const { source } = input;
  const version = source.version + 1;
  const currentRev = current.contextRevision ?? current.patchCount;
  if (!validRev(version) || !validRev(currentRev)) return;
  const excerpts = input.excerpts.map(excerpt => {
    if (excerpt.id !== decision.id || excerpt.anchor.kind !== "workspace") return excerpt;
    const revision = Math.max(excerpt.anchor.revision, currentRev);
    return { ...excerpt, version, text: live.label + ": " + live.after, anchor: { ...excerpt.anchor, revision } };
  });
  const index=input.excerpts.findIndex(item=>item.id===decision.id);
  if (index<0) return;
  replacements.set(decision,{before:input.excerpts[index]!,written:excerpts[index]!});
  return withExcerpts(source,excerpts,version);
}

function withExcerpts(source:LocalSource,excerpts:SourceExcerpt[],version:number):ContextSource {
  const rawText = excerpts.map(excerpt => excerpt.text).join("\n");
  // With mixed-age selections, the source label must not claim its older neighbors were refreshed.
  const referencedRevision = Math.min(...excerpts.map(excerpt => excerpt.anchor.kind === "workspace" ? excerpt.anchor.revision : 0));
  const fingerprint = checksum(source.referencedWorkspaceId!, referencedRevision, rawText);
  return { source: { ...source, version, referencedRevision, rawText, sizeBytes: utf8ByteLength(rawText), fingerprint }, excerpts };
}
