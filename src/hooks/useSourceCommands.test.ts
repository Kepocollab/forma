import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { PROVIDER_PRESETS } from "@/engine/providerCatalog";
import { browserRoute, toLiveStatus } from "@/engine/liveShared";
import type { LiveStatus, StreamMode } from "@/engine/types";
import { describeReviewedRoute } from "../../server/reviewedLive";
import { localAnswerAllowed, resolveBootMode } from "./autoLive";
import { useSourceCommands } from "./useSourceCommands";

const { slots } = vi.hoisted(() => ({ slots: [] as Array<{ value: unknown }> }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useLayoutEffect: (() => undefined) as typeof actual.useLayoutEffect,
    useState: (<T,>(initial: T | (() => T)) => {
      const slot = { value: typeof initial === "function" ? (initial as () => T)() : initial };
      slots.push(slot);
      return [slot.value, (next: T | ((prev: T) => T)) => {
        slot.value = typeof next === "function" ? (next as (prev: T) => T)(slot.value) : next;
      }] as const;
    }) as unknown as typeof actual.useState,
  };
});

type Session = Parameters<typeof useSourceCommands>[0]["session"];
type Impact = Parameters<typeof useSourceCommands>[0]["impact"];
type Opened = { scenarioId: string; title: string; code: string; state?: Record<string, unknown>; localOnly?: boolean };

const BRIEF = [
  "Lancement produit v2",
  "Tests du 15 au 22 mai 2027 inclus.",
  "Deux jours pour préparer le lancement après les tests.",
  "La publication a lieu le lendemain de la fin de la préparation.",
  "La publication doit attendre la fin des tests et de la préparation.",
  "Objectif de sortie le 25 mai 2027.",
].join("\n");
const unavailable: LiveStatus = { available: false, provider: "none", model: "", models: [], source: "none" };
const route = { origin: "https://api.openai.com", provider: "openai-compatible" as const, model: "gpt-4.1-mini", source: "env" as const, revision: "abcdefgh1234567890ijkl" };
const ready: LiveStatus = { ...route, available: true, models: [route.model], reviewedRoute: route, supportsApprovedVariant: true };

function source(id: string, text: string): LocalSource {
  return { id, ownerWorkspaceId: "draft", version: 1, kind: "text", title: id, availability: "ready", retention: "memory",
    fingerprint: `fp-${id}`, sizeBytes: text.length, addedAt: 1, rawText: text };
}
function excerpt(id: string, sourceId: string, text: string): SourceExcerpt {
  return { id, sourceId, version: 1, label: id, anchor: { kind: "text", start: 0, end: text.length, quote: text }, text, selected: true };
}
function setup(mode: StreamMode, status: LiveStatus, sources: LocalSource[] = [], excerpts: SourceExcerpt[] = []) {
  const opened: Opened[] = [];
  const session = {
    mode, liveStatus: status, showHome: true, workspaces: [], code: "", liveState: {},
    registry: { get: () => undefined },
    openLocalSurface: (input: Opened) => { opened.push(input); return `ws-local-${opened.length}`; },
    currentWorkspace: (id: string) => ({ id, localOnly: true, code: "root = Surface([])", state: {}, status: "exploring" }),
    notify: vi.fn(), runSurface: vi.fn(() => Promise.resolve()),
    refineSurface: vi.fn(() => Promise.resolve()), commitLocalPatch: vi.fn(() => true),
  };
  const saveRecord = vi.fn();
  const commands = useSourceCommands({
    session: session as unknown as Session,
    impact: { evaluateIncomingForActive: vi.fn(() => false) } as unknown as Impact,
    activeWsId: "", draftSources: sources, draftExcerpts: excerpts, saveRecord, clearDraft: vi.fn(),
  });
  return { commands, opened, session, saveRecord };
}

beforeEach(() => { slots.length = 0; vi.stubGlobal("document", { documentElement: { lang: "en" } }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("zero-wall local-first composer", () => {
  it("never flips the session offline when the probe reports no key", () => {
    expect(resolveBootMode(false, null)).toBe("live");
    expect(localAnswerAllowed(false, true)).toBe(true);
    expect(localAnswerAllowed(false, false)).toBe(false);
    expect(localAnswerAllowed(true, true)).toBe(false);
  });

  it("builds a recognised brief locally even with no AI key connected", () => {
    const brief = source("brief", BRIEF);
    const h = setup("live", unavailable, [brief], [excerpt("e-brief", brief.id, BRIEF)]);
    expect(h.commands.submitPromptWithSources("Prepare the launch plan", false)).toBe("local");
    expect(h.opened[0]?.scenarioId).toBe("project-plan");
    expect(h.session.runSurface).not.toHaveBeenCalled();
    expect(slots[0]?.value).toBeNull();
    expect(slots[1]?.value).toBe("");
  });

  it("still builds the local brief first while AI is available, before any consent", () => {
    const brief = source("brief", BRIEF);
    const h = setup("live", ready, [brief], [excerpt("e-brief", brief.id, BRIEF)]);
    expect(h.commands.submitPromptWithSources("Prepare the launch plan", false)).toBe("local");
    expect(h.opened[0]?.scenarioId).toBe("project-plan");
    expect(slots[0]?.value).toBeNull();
  });

  it("offers consent only for a source no built-in tool can read", () => {
    const note = source("note", "The cat sleeps on the sofa.");
    const h = setup("live", ready, [note], [excerpt("e-note", note.id, note.rawText ?? "")]);
    expect(h.commands.submitPromptWithSources("Summarize this note", false)).toBe("preserve");
    expect(h.opened).toHaveLength(0);
    expect(slots[0]?.value).not.toBeNull();
  });

  it("runs a supported local prompt instantly when no AI key is connected", () => {
    const h = setup("live", unavailable);
    expect(h.commands.submitPromptWithSources("Plan a half marathon", false)).toBe("stream");
    expect(h.session.runSurface).toHaveBeenCalledWith({ prompt: "Plan a half marathon", pushHistory: false, localOnly: true, instantStarter: true });
    expect(slots[1]?.value).toBe("");
  });

  it("asks calmly for a key only when the request genuinely needs a model", () => {
    const h = setup("live", unavailable);
    expect(h.commands.submitPromptWithSources("Compose a poem about the sea", false)).toBe("preserve");
    expect(String(slots[1]?.value)).toContain("key");
    expect(String(slots[1]?.value)).not.toContain("AI is unavailable");
  });
});

describe("nine-provider reviewed routes", () => {
  const KEY = "demo-provider-fixture-abcdefghijklmnopqrstuv0123456789";
  it("signs and accepts every curated provider endpoint", () => {
    for (const preset of PROVIDER_PRESETS) {
      if (!preset.baseUrl) continue;
      const signed = describeReviewedRoute({ provider: preset.wireProvider, baseUrl: preset.baseUrl, defaultModel: preset.defaultModel, apiKey: KEY });
      expect(signed?.origin, preset.id).toBe(new URL(preset.baseUrl).origin);
      const status = toLiveStatus({ available: true, provider: preset.wireProvider, model: preset.defaultModel, models: [preset.defaultModel], source: "env", reviewedRoute: signed });
      expect(status?.reviewedRoute?.origin, preset.id).toBe(signed?.origin);
    }
  });

  it("accepts an explicit public HTTPS BYOK endpoint", () => {
    const config = { apiKey: "demo-browser-key", provider: "openai-compatible" as const, baseUrl: "https://llm.company.com/v1", model: "my-model" };
    expect(browserRoute(config)?.origin).toBe("https://llm.company.com");
    const signed = describeReviewedRoute({ provider: "openai-compatible", baseUrl: config.baseUrl, defaultModel: config.model, apiKey: KEY });
    expect(signed?.origin).toBe("https://llm.company.com");
  });
});
