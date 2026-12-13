import { afterEach, describe, expect, it, vi } from "vitest";
import { createPastedTextSource, sanitizeRecordForStorage } from "@/context/sources";
import type { WorkspaceContextRecord } from "@/context/types";
import { buildQuotesSurface, parseQuotesTable } from "@/context/impact/quotesEngine";
import { quoteDraft, readDraft } from "@/context/impact/quoteReply";
import { readQuotes } from "@/context/impact/quoteModel";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { applyStateOverridesToCode } from "./sessionHelpers";
import { emptyContextRecord } from "./contextWorkspaceHelpers";
import { useContextImpact } from "./useContextImpact";
import { useContextWorkspace } from "./useContextWorkspace";
import type { useFormaSession } from "./useFormaSession";

const mock = vi.hoisted(() => ({
  at: 0,
  slots: [] as unknown[],
  effects: [] as Array<() => void>,
  load: vi.fn(),
  save: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useMemo: <T,>(fn: () => T) => fn(),
  useCallback: <T,>(fn: T) => fn,
  useEffect: (effect: () => void) => { mock.effects.push(effect); },
  useLayoutEffect: (effect: () => void) => { mock.effects.push(effect); },
  useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
  useRef: <T,>(current: T) => {
    const i = mock.at++;
    return mock.slots[i] ?? (mock.slots[i] = { current });
  },
  useState: <T,>(initial: T | (() => T)) => {
    const i = mock.at++;
    if (!(i in mock.slots)) mock.slots[i] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [mock.slots[i], (next: T | ((before: T) => T)) => {
      mock.slots[i] = typeof next === "function" ? (next as (before: T) => T)(mock.slots[i] as T) : next;
    }];
  },
}));
vi.mock("@/context/sources", async (original) => ({
  ...await original<typeof import("@/context/sources")>(),
  loadWorkspaceContext: mock.load,
  saveWorkspaceContext: mock.save,
}));

function render<T>(read: () => T) {
  mock.at = 0;
  mock.effects.length = 0;
  return read();
}

function reload() {
  mock.slots.length = 0;
  mock.effects.length = 0;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  mock.load.mockReset();
  mock.save.mockReset();
  reload();
});

function fixture(lang: "fr" | "en") {
  const id = "ws-quote-proof";
  const title = lang === "fr" ? "imprimeurs.csv" : "printers.csv";
  const csvId = "original";
  const table = parseQuotesTable(lang === "fr"
    ? ["Offre", "Impression EUR", "Livraison EUR", "Délai jours"]
    : ["Supplier", "Printing EUR", "Shipping EUR", "Arrival days"], [
    ["Orbe", "216", "15", "4"], ["Atlas", "245", "0", "3"],
  ], [0, 1, 2, 3], csvId, title, 1, lang);
  const target = table.offers[0]!;
  const { code, initialState, provenance } = buildQuotesSurface({ table, lang,
    prompt: lang === "fr" ? "300 affiches en 4 jours maximum" : "300 posters in 4 days maximum" });
  const draft = quoteDraft(readQuotes(code, initialState)!)!;
  const edited = JSON.stringify({ ...draft, text: draft.text + " Personal note.", edited: true });
  const original: SavedWorkspace = {
    id, title, scenarioId: "quotes", code, state: { ...initialState, $quoteReply: edited }, patchCount: 0, updatedAt: 1, localOnly: true,
  };
  const record: WorkspaceContextRecord = {
    ...emptyContextRecord(id),
    sources: [{ id: csvId, ownerWorkspaceId: id, version: 1, kind: "csv", title,
      availability: "ready", retention: "memory", fingerprint: "original-quote", sizeBytes: 45, addedAt: 1 }],
    provenance: Object.fromEntries(provenance.map(p => [p.refId, p])),
    hasPrivateSources: true,
  };
  const disk = sanitizeRecordForStorage(record);
  const latest = { item: original };
  const session = {
    activeWorkspaceId: id, showHome: false, mode: "instant", liveStatus: { available: false },
    registry: { get: () => undefined },
    get code() { return latest.item.code; },
    get liveState() { return latest.item.state; },
    get workspaces() { return [latest.item]; },
    currentWorkspace: (key: string) => key === id ? latest.item : undefined,
    notify: vi.fn(), registerContextHooks: vi.fn(),
    commitLocalPatch: vi.fn(({ code, stateChanges }: { code?: string; stateChanges: Record<string, unknown> }) => {
      const state = { ...latest.item.state, ...stateChanges };
      latest.item = { ...latest.item, code: applyStateOverridesToCode(code ?? latest.item.code, state), state,
        patchCount: latest.item.patchCount + 1, updatedAt: latest.item.updatedAt + 1 };
      return true;
    }),
  } as unknown as ReturnType<typeof useFormaSession>;
  return { id, record, disk, latest, original, edited, session,
    total: `quotes:row:${target.id}`, printing: `quotes:cell:${target.id}:${target.cells[0]!.col}`,
    shipping: `quotes:cell:${target.id}:${target.cells[1]!.col}` };
}

describe("returning to sourced quotes keeps the actual decision and the evidence separate", () => {
  it.each(["fr", "en"] as const)("recovers the full calculation after closing just after a local correction (%s)", async (lang) => {
    const f = fixture(lang);
    mock.load.mockResolvedValue(f.disk);
    // The checked workspace mirror commits synchronously; context IDB may be interrupted on close.
    mock.save.mockReturnValue(new Promise(() => undefined));
    const use = () => useContextWorkspace(f.session);
    render(use);
    for (const effect of mock.effects) effect();
    for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(render(use).hostContext.correctQuote?.({ $q0_0: 24000 })).toBe(true);
    expect(readQuotes(f.latest.item.code, f.latest.item.state)?.table.offers[0]?.totalCents).toBe(25500);
    expect(mock.save).toHaveBeenCalled();
    reload();
    render(use);
    for (const effect of mock.effects) effect();
    for (let i = 0; i < 8; i++) await Promise.resolve();
    const context = render(use);
    const total = context.getProvenance(f.total);
    expect(total?.valueDisplay).toMatch(/255/);
    expect(total?.inputs?.map(x => x.value)).toEqual([expect.stringMatching(/240/), expect.stringMatching(/15/)]);
    expect(total?.originalValue).toMatch(/231/);
    const changed = context.getProvenance(f.printing);
    expect(changed?.valueDisplay).toMatch(/240/);
    expect(changed?.originalValue).toMatch(/216/);
    expect(changed?.origin).not.toBe("observed");
    expect(context.getProvenance(f.shipping)?.origin).toBe("observed");
    expect(context.getProvenance(f.shipping)?.valueDisplay).toMatch(/15/);
  });

  it("can apply, undo and explicitly apply the same update immediately without a duplicate commit", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    const f = fixture("fr");
    const recordsRef = { current: { [f.id]: f.record } };
    const saveRecord = (record: WorkspaceContextRecord) => { recordsRef.current[f.id] = record; };
    const use = () => useContextImpact({ session: f.session, activeWsId: f.id,
      activeRecord: recordsRef.current[f.id], recordsRef, saveRecord });
    const { source, excerpts } = createPastedTextSource({
      ownerWorkspaceId: f.id, rawText: "Orbe vient de confirmer cinq jours de délai au lieu de quatre.",
    });
    expect(render(use).evaluateIncomingForActive(source, excerpts)).toBe(true);
    render(use).previewImpact();
    const before = f.latest.item;
    const preview = render(use);
    preview.applyImpact();
    preview.applyImpact();
    expect(f.session.commitLocalPatch).toHaveBeenCalledTimes(1);
    const applied = render(use);
    expect(readQuotes(f.latest.item.code, f.latest.item.state)?.table.offers[0]?.deliveryDays).toBe(5);
    // Undo restores both workspace and context synchronously before informing the proposal manager.
    f.latest.item = before;
    recordsRef.current[f.id] = f.record;
    applied.restoreOnUndo(f.id, f.record.revision);
    expect(render(use).activeProposal?.status).toBe("ready");
    render(use).previewImpact();
    render(use).applyImpact();
    expect(f.session.commitLocalPatch).toHaveBeenCalledTimes(2);
    const now = readQuotes(f.latest.item.code, f.latest.item.state)!;
    expect(now.table.offers[0]?.deliveryDays).toBe(5);
    expect(readDraft(now.reply, quoteDraft(now))).toMatchObject({ stale: true, vendor: "Orbe", edited: true });
    expect(now.reply).toBe(f.edited);
  });
});
