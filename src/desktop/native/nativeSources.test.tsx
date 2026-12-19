import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PasteExcerptModal } from "@/components/context";
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { buildAttachedSourceContext } from "../desktopTools";
import {
  NATIVE_SOURCE_OWNER, appendNativeSource, createNativePastedImage, createNativePastedText,
  createNativeSampleBrief, removeNativeSource, type NativeSourceCollections,
} from "./useNativeSources";

const noop = () => undefined;

function source(id: string): LocalSource {
  return {
    id, ownerWorkspaceId: NATIVE_SOURCE_OWNER, version: 1, kind: "text", title: `${id}.txt`,
    availability: "ready", retention: "memory", fingerprint: id, sizeBytes: 10, addedAt: 1,
    rawText: `raw ${id}`,
  };
}

function excerpt(id: string, sourceId: string): SourceExcerpt {
  return {
    id, sourceId, version: 1, label: `Label ${id}`, text: `Text ${id}`, selected: true,
    anchor: { kind: "text", start: 0, end: 4, quote: `Text ${id}` },
  };
}

function pngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

describe("native overlay source collections", () => {
  it("appends sources and their excerpts without mutating prior state", () => {
    const empty: NativeSourceCollections = { sources: [], excerpts: [] };
    const first = appendNativeSource(empty, { source: source("a"), excerpts: [excerpt("ea", "a")] });
    const second = appendNativeSource(first, { source: source("b"), excerpts: [excerpt("eb1", "b"), excerpt("eb2", "b")] });
    expect(empty).toEqual({ sources: [], excerpts: [] });
    expect(second.sources.map((item) => item.id)).toEqual(["a", "b"]);
    expect(second.excerpts.map((item) => item.id)).toEqual(["ea", "eb1", "eb2"]);
  });

  it("removes a source together with every excerpt it owns", () => {
    const state: NativeSourceCollections = {
      sources: [source("a"), source("b")],
      excerpts: [excerpt("ea", "a"), excerpt("eb1", "b"), excerpt("eb2", "b")],
    };
    const next = removeNativeSource(state, "b");
    expect(next.sources.map((item) => item.id)).toEqual(["a"]);
    expect(next.excerpts.map((item) => item.id)).toEqual(["ea"]);
    expect(removeNativeSource(next, "missing")).toBe(next);
  });
});

describe("native pasted sources", () => {
  it("creates a local pasted-text source with localized fallback titles and author context", async () => {
    const fr = await createNativePastedText("Bonjour l'équipe", undefined, "fr");
    expect(fr.source.ownerWorkspaceId).toBe(NATIVE_SOURCE_OWNER);
    expect(fr.source.title).toBe("Texte collé");
    expect(fr.source.retention).toBe("memory");
    expect(fr.source.availability).toBe("ready");
    expect(fr.excerpts[0]?.text).toContain("Bonjour l'équipe");

    const en = await createNativePastedText("Hello team", undefined, "en");
    expect(en.source.title).toBe("Pasted text");

    const titled = await createNativePastedText("Message", { title: "Camille · Slack", author: "Camille · Slack" }, "fr");
    expect(titled.source.title).toBe("Camille · Slack");
    expect(titled.excerpts[0]?.text).toContain("Camille · Slack");
    expect(titled.excerpts[0]?.text).toContain("Message");
  });

  it("builds the sample brief in the active language and turns it into prompt context", async () => {
    const fr = await createNativeSampleBrief("fr");
    expect(fr.source.title).toBe("Brief lancement (exemple)");
    expect(fr.excerpts[0]?.text).toContain("Lancement de la bêta");
    const en = await createNativeSampleBrief("en");
    expect(en.source.title).toBe("Launch brief (sample)");
    expect(en.excerpts[0]?.text).toContain("Beta launch");
    expect(en.excerpts[0]?.text).not.toContain("Lancement de la bêta");

    const collections = appendNativeSource({ sources: [], excerpts: [] }, fr);
    const context = buildAttachedSourceContext(collections.sources, collections.excerpts);
    expect(context).toContain("Brief lancement (exemple)");
    expect(context).toContain("Lancement de la bêta");
  });

  it("turns pasted image bytes into a ready local image source", async () => {
    const result = await createNativePastedImage(pngBytes(2, 3), "image/png", "Capture");
    expect(result.source.ownerWorkspaceId).toBe(NATIVE_SOURCE_OWNER);
    expect(result.source.kind).toBe("image");
    expect(result.source.availability).toBe("ready");
    expect(result.source.title).toBe("Capture");
    expect(result.source.width).toBe(2);
    expect(result.source.height).toBe(3);
    expect(result.excerpts[0]?.selected).toBe(true);
  });
});

describe("native paste modal and attach menu hit targets", () => {
  it("marks the pasted-excerpt modal as a native hit region", () => {
    const html = renderToStaticMarkup(
      <PasteExcerptModal open lang="fr" onClose={noop} onSubmit={noop} />,
    );
    expect(html).toContain('data-native-hit="true"');
    expect(html).toContain('data-testid="paste-excerpt-modal"');
  });

  it("marks the attach menu list as a native hit region", () => {
    const menu = readFileSync(new URL("../../components/context/SourceAttachMenu.tsx", import.meta.url), "utf8");
    expect(menu).toContain("fc-attach-menu-list");
    expect(menu).toContain("data-native-hit");
  });
});
