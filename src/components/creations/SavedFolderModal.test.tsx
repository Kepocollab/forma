import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesktopIcons, resolveDesktopIconClick, type IconClickState } from "@/desktop/DesktopIcons";
import { mergeDesktopOutilPrograms, prepareRestoredCreation } from "@/desktop/creationsBridge";
import { buildDesktopIcons } from "@/desktop/desktopStageIcons";
import { buildCreationPreview } from "@/storage/creationPreview";
import { dispatchOpenCreation, OPEN_CREATION_EVENT, type SavedCreation } from "@/storage/savedCreations";
import { SavedFolderDrawerView } from "./SavedFolderModal";

const BILL_CODE = [
  '$stBill = ""',
  'bill = BillSplit("Chez Paulette", ["Toi", "Léa", "Sam"], [], 0, $stBill, "fr")',
  "root = Surface([bill])",
].join("\n");

function makeBillCreation(overrides: Partial<SavedCreation> = {}): SavedCreation {
  const billState = {
    place: "Bistro Noir",
    people: ["You", "Maya", "Sam", "Leo"],
    items: [
      { id: "item-0", name: "Margherita", price: 14, who: [true, true, false, false] },
      { id: "item-1", name: "Burrata", price: 12, who: [false, true, true, true] },
      { id: "item-2", name: "Crème brûlée", price: 9, who: [true, false, false, true] },
    ],
    tip: 10,
    payer: 1,
  };
  const preview = buildCreationPreview({
    kind: "outil",
    toolId: "addition",
    title: "Bistro Noir",
    state: { $stBill: JSON.stringify(billState) },
  });
  return {
    v: 1,
    id: "cr-bill-1",
    kind: "outil",
    toolId: "addition",
    title: "Bistro Noir",
    ink: "prussian",
    code: BILL_CODE,
    state: { $stBill: JSON.stringify(billState) },
    preview,
    createdAt: Date.now() - 120_000,
    updatedAt: Date.now() - 60_000,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SavedFolderDrawerView", () => {
  it("renders a left slide-over drawer with EN Saved and FR Créations copy", () => {
    const emptyEn = renderToStaticMarkup(
      <SavedFolderDrawerView
        open
        lang="en"
        items={[]}
        onClose={() => undefined}
        onOpen={() => undefined}
        onRename={() => undefined}
        onDelete={() => undefined}
      />,
    );
    expect(emptyEn).toContain('data-testid="saved-folder-modal"');
    expect(emptyEn).toContain('data-testid="saved-folder-drawer"');
    expect(emptyEn).toContain('data-layout="drawer"');
    expect(emptyEn).toContain(">Saved<");
    expect(emptyEn).toContain("No saved micro-apps yet");
    expect(emptyEn).not.toContain("sf-empty-hint");
    expect(emptyEn).not.toContain("Click Save in a widget’s top bar to reopen it here anytime.");

    const emptyFr = renderToStaticMarkup(
      <SavedFolderDrawerView
        open={false}
        lang="fr"
        items={[]}
        onClose={() => undefined}
        onOpen={() => undefined}
        onRename={() => undefined}
        onDelete={() => undefined}
      />,
    );
    expect(emptyFr).toContain(">Créations<");
    expect(emptyFr).toContain("Aucune création enregistrée");
    expect(emptyFr).not.toContain("sf-empty-hint");
    expect(emptyFr).not.toContain("Clique sur Sauvegarder en haut d’un widget pour le retrouver ici.");
    expect(emptyFr).toContain("data-closing");
  });

  it("renders drawer row card with BillSplit headline, dish preview, and summary", () => {
    const item = makeBillCreation();
    expect(item.preview.headline).toBe("38,5 €");
    expect(item.preview.lines).toEqual([
      "• Margherita · 14 €",
      "• Burrata · 12 €",
      "• Crème brûlée · 9 €",
    ]);

    const html = renderToStaticMarkup(
      <SavedFolderDrawerView
        open
        lang="en"
        items={[item]}
        onClose={() => undefined}
        onOpen={() => undefined}
        onRename={() => undefined}
        onDelete={() => undefined}
      />,
    );
    expect(html).toContain('data-layout="row"');
    expect(html).toContain('data-testid="creation-card-open-cr-bill-1"');
    expect(html).toContain("38,5 € · Margherita · 14 €");
    expect(html).toContain('data-testid="saved-folder-drawer"');
  });

  it("formats EN/USD BillSplit previews with dot decimals and excludes raw colon prop strings", () => {
    const enCode = 'bill = BillSplit("Dinner", ["You", "Maya", "Sam", "Leo"], ["Salad:14:1,1,0,0"], 10, $stBill, "en")';
    const preview = buildCreationPreview({
      kind: "outil",
      toolId: "addition",
      title: "Dinner",
      code: enCode,
      state: { $stBill: JSON.stringify({ items: [{ id: "i0", name: "Salad", price: 14, who: [true, true, false, false] }, { id: "i1", name: "Pasta", price: 60, who: [true, true, true, true] }], tip: 10 }) },
      toolStateSnapshot: { sig: JSON.stringify({ items: ["Salad:14:1,1,0,0"], lang: "en" }), data: { items: [{ id: "i0", name: "Salad", price: 14, who: [true, true, false, false] }, { id: "i1", name: "Pasta", price: 60, who: [true, true, true, true] }], tip: 10 } },
    });
    expect(preview.headline).toBe("$81.40");
    expect(preview.lines).toEqual(["• Salad · $14", "• Pasta · $60"]);
    expect(preview.lines.join(" ")).not.toContain("Salad:14:1,1,0,0");
  });
});

describe("saved creation reopen & merge round-trip", () => {
  it("dispatches OPEN_CREATION_EVENT with preserved state on 1-click reopen", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const saved = makeBillCreation();
    const holder: { detail: { creation: SavedCreation; anchorRect: DOMRect | null } | null } = { detail: null };
    target.addEventListener(OPEN_CREATION_EVENT, (ev) => {
      holder.detail = (ev as CustomEvent<{ creation: SavedCreation; anchorRect: DOMRect | null }>).detail;
    });
    const rect = { left: 14, top: 80, width: 380, height: 96, right: 394, bottom: 176, x: 14, y: 80, toJSON: () => ({}) } as DOMRect;
    dispatchOpenCreation(saved, rect);
    expect(holder.detail).not.toBeNull();
    expect(holder.detail?.creation.id).toBe(saved.id);
    expect(holder.detail?.creation.state.$stBill).toBe(saved.state.$stBill);
    expect(holder.detail?.anchorRect?.width).toBe(380);
  });

  it("preserves edited people, place, and added items when merging alongside an open widget", () => {
    const existingState = JSON.stringify({
      place: "Chez Paulette",
      people: ["Toi", "Léa", "Sam"],
      items: [{ id: "item-0", name: "Pizza", price: 13, who: [true, false, false] }],
      tip: 0,
      payer: 0,
    });
    const existingCode = [
      "root = Surface([bill])",
      `$stBill = ${JSON.stringify(existingState)}`,
      'bill = BillSplit("Chez Paulette", ["Toi", "Léa", "Sam"], [], 0, $stBill, "fr")',
    ].join("\n");

    const saved = makeBillCreation();
    const restored = prepareRestoredCreation(saved);
    const restoredMatch = /^\$stBill\s*=\s*(.+)$/m.exec(restored.code);
    expect(restoredMatch?.[1]).toBeTruthy();
    const parsedRestored = JSON.parse(JSON.parse(restoredMatch![1]!) as string) as {
      place: string; people: string[]; items: Array<{ name: string; price: number }>; tip: number; payer: number;
    };
    expect(parsedRestored.place).toBe("Bistro Noir");
    expect(parsedRestored.people).toEqual(["You", "Maya", "Sam", "Leo"]);
    expect(parsedRestored.items.map((it) => it.name)).toEqual(["Margherita", "Burrata", "Crème brûlée"]);

    const merged = mergeDesktopOutilPrograms(existingCode, restored.code);
    expect(merged).toContain("root = Surface([bill, bill2])");
    expect(merged).toContain("$stBill2 = ");
    const mergedSecondMatch = /^\$stBill2\s*=\s*(.+)$/m.exec(merged);
    expect(mergedSecondMatch?.[1]).toBeTruthy();
    const parsedMerged = JSON.parse(JSON.parse(mergedSecondMatch![1]!) as string) as {
      place: string; people: string[]; items: Array<{ name: string; price: number }>; tip: number; payer: number;
    };
    expect(parsedMerged.place).toBe("Bistro Noir");
    expect(parsedMerged.people).toEqual(["You", "Maya", "Sam", "Leo"]);
    expect(parsedMerged.items).toHaveLength(3);
    expect(parsedMerged.tip).toBe(10);
    expect(parsedMerged.payer).toBe(1);
    expect(merged).toContain("bill2 = BillSplit(");
    expect(merged).toContain("$stBill2");
  });

  it("backfills missing people/place/items from toolStateSnapshot without overriding live edits", () => {
    const savedPartial = makeBillCreation({
      state: { $stBill: JSON.stringify({ tip: 5, payer: 2 }) },
      toolStateSnapshot: {
        v: 1,
        data: {
          place: "Café Sol",
          people: ["Ana", "Tom", "Eli"],
          items: [{ id: "item-0", name: "Tapas", price: 18, who: [true, true, true] }],
          tip: 0,
        },
      },
    });
    const restored = prepareRestoredCreation(savedPartial);
    const parsed = JSON.parse(restored.state.$stBill as string) as {
      place: string; people: string[]; items: Array<{ name: string }>; tip: number; payer: number;
    };
    expect(parsed.place).toBe("Café Sol");
    expect(parsed.people).toEqual(["Ana", "Tom", "Eli"]);
    expect(parsed.items[0]?.name).toBe("Tapas");
    expect(parsed.tip).toBe(5);
    expect(parsed.payer).toBe(2);
  });
});

describe("DesktopIcons single-click Saved folder", () => {
  it("marks creations icon singleClick with EN Saved and FR Créations labels", () => {
    const noop = () => undefined;
    const enIcons = buildDesktopIcons([], false, noop, noop, noop, noop);
    const frIcons = buildDesktopIcons([], true, noop, noop, noop, noop);
    const enCreations = enIcons.find((i) => i.id === "creations");
    const frCreations = frIcons.find((i) => i.id === "creations");
    expect(enCreations?.label).toBe("Saved");
    expect(enCreations?.singleClick).toBe(true);
    expect(frCreations?.label).toBe("Créations");
    expect(frCreations?.singleClick).toBe(true);

    const html = renderToStaticMarkup(
      <DesktopIcons items={enIcons} selected={new Set()} label="Desktop" onSelect={noop} />,
    );
    expect(html).toContain('data-testid="desktop-icon-creations"');
    expect(html).toContain('data-single-click="true"');
    expect(html).toContain(">Saved<");
  });

  it("opens singleClick icons on first non-drag click and guards double-click duplicates", () => {
    const state: IconClickState = { lastTap: null, lastRunAt: 0 };
    const creations = { id: "creations", singleClick: true };
    expect(resolveDesktopIconClick(creations, true, 1000, state)).toEqual({ run: false, select: false });
    expect(resolveDesktopIconClick(creations, false, 1200, state)).toEqual({ run: true, select: true });
    expect(resolveDesktopIconClick(creations, false, 1340, state)).toEqual({ run: false, select: false });
    expect(resolveDesktopIconClick(creations, false, 1800, state)).toEqual({ run: true, select: true });

    const regularState: IconClickState = { lastTap: null, lastRunAt: 0 };
    const folder = { id: "documents" };
    expect(resolveDesktopIconClick(folder, false, 1000, regularState)).toEqual({ run: false, select: true });
    expect(resolveDesktopIconClick(folder, false, 1250, regularState)).toEqual({ run: true, select: false });
  });

  it("enforces >= 44px touch target on .sf-close-btn for coarse pointers in savedCreations.css", () => {
    const css = readFileSync(new URL("../../styles/savedCreations.css", import.meta.url), "utf8");
    expect(css).toMatch(/@media \(hover: none\), \(pointer: coarse\)[\s\S]*?\.sf-close-btn\s*\{\s*width:\s*44px;\s*height:\s*44px;\s*\}/);
  });
});
