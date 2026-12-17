import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AtelierOptionRow, AtelierSelect, atelierKey, commitOption, edgeIndex, selectedIndex, stepIndex, type AtelierOption,
} from "./AtelierSelect";

const OPTIONS: AtelierOption[] = [
  { value: "eur", label: "Euro" },
  { value: "usd", label: "Dollar" },
  { value: "gbp", label: "Pound", disabled: true },
  { value: "chf", label: "Franc" },
];

const ALL_DISABLED: AtelierOption[] = OPTIONS.map((option) => ({ ...option, disabled: true }));

function render(extra: Partial<Parameters<typeof AtelierSelect>[0]> = {}): string {
  return renderToStaticMarkup(
    <AtelierSelect value="eur" options={OPTIONS} ariaLabel="Currency" onChange={() => {}} {...extra} />,
  );
}

describe("AtelierSelect trigger", () => {
  it("renders one accessible combobox and zero native selects", () => {
    const html = render({ id: "atelier-currency", testId: "atelier-currency" });
    expect(html).toContain('role="combobox"');
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls=');
    expect(html).toContain('id="atelier-currency"');
    expect(html).toContain('data-testid="atelier-currency"');
    expect(html).toContain("min-h-11");
    expect(html).toContain("Euro");
    expect(html).not.toMatch(/<select[\s>]/);
  });

  it("keeps the disabled contract and the placeholder for unmatched values", () => {
    expect(render({ disabled: true })).toContain('disabled=""');
    const empty = render({ value: "", placeholder: "Choisir" });
    expect(empty).toContain("Choisir");
    expect(empty).toContain("text-[var(--fg-muted)]");
    expect(empty).not.toContain('disabled=""');
  });
});

describe("AtelierOptionRow", () => {
  const row = (option: AtelierOption, selected: boolean) => renderToStaticMarkup(
    <AtelierOptionRow option={option} selected={selected} active={false} id="row"
      rowRef={() => {}} onHover={() => {}} onSelect={() => {}} />,
  );

  it("marks the selected row with a check and 44px height", () => {
    const html = row(OPTIONS[0]!, true);
    expect(html).toContain('role="option"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("min-h-11");
    expect(html).toContain("lucide-check");
    const plain = row(OPTIONS[1]!, false);
    expect(plain).toContain('aria-selected="false"');
    expect(plain).not.toContain("lucide-check");
  });

  it("announces disabled options to assistive tech", () => {
    expect(row(OPTIONS[2]!, false)).toContain('aria-disabled="true"');
  });
});

describe("atelierKey keyboard model", () => {
  it("opens on the current value, then skips disabled rows and wraps", () => {
    expect(atelierKey("ArrowDown", false, 0, OPTIONS, "usd")).toEqual({ open: true, highlighted: 1 });
    expect(atelierKey("ArrowDown", false, 0, OPTIONS, "missing")).toEqual({ open: true, highlighted: 0 });
    expect(atelierKey("ArrowDown", false, 0, OPTIONS, "gbp")).toEqual({ open: true, highlighted: 0 });
    expect(atelierKey("ArrowDown", true, 1, OPTIONS, "eur")).toEqual({ open: true, highlighted: 3 });
    expect(atelierKey("ArrowDown", true, 3, OPTIONS, "eur")).toEqual({ open: true, highlighted: 0 });
    expect(atelierKey("ArrowUp", true, 0, OPTIONS, "eur")).toEqual({ open: true, highlighted: 3 });
  });

  it("honours Home, End, Enter, Space and Escape", () => {
    expect(atelierKey("Home", true, 3, OPTIONS, "chf")).toEqual({ open: true, highlighted: 0 });
    expect(atelierKey("End", true, 0, OPTIONS, "eur")).toEqual({ open: true, highlighted: 3 });
    expect(atelierKey("Enter", true, 3, OPTIONS, "eur")).toEqual({ open: false, highlighted: 3, commit: "chf" });
    expect(atelierKey(" ", false, 0, OPTIONS, "eur")).toEqual({ open: true, highlighted: 0 });
    expect(atelierKey(" ", true, 0, OPTIONS, "eur")?.commit).toBe("eur");
    expect(atelierKey("Escape", true, 2, OPTIONS, "eur")).toEqual({ open: false, highlighted: 2 });
    expect(atelierKey("Escape", false, 2, OPTIONS, "eur")).toBeNull();
    expect(atelierKey("Tab", true, 2, OPTIONS, "eur")).toBeNull();
  });

  it("resolves an onChange value only for enabled options", () => {
    expect(atelierKey("Enter", true, 3, OPTIONS, "eur")?.commit).toBe("chf");
    expect(atelierKey("Enter", true, 2, OPTIONS, "eur")?.commit).toBeUndefined();
    expect(atelierKey("Enter", true, 2, ALL_DISABLED, "")?.commit).toBeUndefined();
  });
});

describe("AtelierSelect selection callback", () => {
  it("calls onChange only for a different enabled option", () => {
    const onChange = vi.fn();
    expect(commitOption(OPTIONS[0], "", onChange)).toBe(true);
    expect(onChange).toHaveBeenCalledWith("eur");
    onChange.mockClear();
    expect(commitOption(OPTIONS[0], "eur", onChange)).toBe(true);
    expect(commitOption(OPTIONS[2], "", onChange)).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("AtelierSelect navigation helpers", () => {
  it("finds the selected index and clamps to enabled edges", () => {
    expect(selectedIndex(OPTIONS, "gbp")).toBe(2);
    expect(selectedIndex(OPTIONS, "missing")).toBe(-1);
    expect(edgeIndex(OPTIONS, "first")).toBe(0);
    expect(edgeIndex(OPTIONS, "last")).toBe(3);
    expect(edgeIndex(ALL_DISABLED, "first")).toBe(-1);
    expect(edgeIndex(ALL_DISABLED, "last")).toBe(-1);
  });

  it("never lands on a disabled row", () => {
    expect(stepIndex(OPTIONS, 1, 1)).toBe(3);
    expect(stepIndex(OPTIONS, 3, 1)).toBe(0);
    expect(stepIndex(OPTIONS, 0, -1)).toBe(3);
    expect(stepIndex(ALL_DISABLED, 0, 1)).toBe(-1);
  });
});
