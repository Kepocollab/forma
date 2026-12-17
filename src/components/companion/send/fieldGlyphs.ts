/** Where each visible character of an input or textarea sits on screen, measured with a hidden mirror. */

export interface Glyph { ch: string; x: number; y: number; w: number; h: number }
export type TextField = HTMLInputElement | HTMLTextAreaElement;

const COPIED = [
  "font-family", "font-size", "font-weight", "font-style", "font-variant", "font-stretch", "letter-spacing", "word-spacing",
  "text-transform", "text-indent", "text-align", "direction", "tab-size", "box-sizing",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
] as const;

const px = (value: string): number => Number.parseFloat(value) || 0;

export function fieldGlyphs(field: TextField, max = 240): Glyph[] {
  const value = field.value;
  if (!value.trim()) return [];
  const cs = getComputedStyle(field);
  const box = field.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return [];
  const area = field instanceof HTMLTextAreaElement;
  const contentHeight = box.height - px(cs.paddingTop) - px(cs.paddingBottom) - px(cs.borderTopWidth) - px(cs.borderBottomWidth);

  const mirror = document.createElement("div");
  for (const name of COPIED) mirror.style.setProperty(name, cs.getPropertyValue(name));
  const set: Record<string, string> = {
    position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
    margin: "0", visibility: "hidden", overflow: "hidden", "pointer-events": "none", "border-style": "solid", "border-color": "transparent",
    "white-space": area ? "pre-wrap" : "pre", "overflow-wrap": area ? "break-word" : "normal",
    "line-height": area ? cs.lineHeight : `${Math.max(1, contentHeight)}px`,
  };
  for (const [name, v] of Object.entries(set)) mirror.style.setProperty(name, v);

  const inner = document.createElement("div");
  inner.style.transform = `translate(${-field.scrollLeft}px, ${-field.scrollTop}px)`;
  const spans: { ch: string; el: HTMLSpanElement }[] = [];
  for (const ch of value) {
    if (/\s/.test(ch)) { inner.append(document.createTextNode(ch)); continue; }
    const el = document.createElement("span");
    el.textContent = ch;
    inner.append(el);
    spans.push({ ch, el });
  }
  mirror.append(inner);
  document.body.append(mirror);

  const out: Glyph[] = [];
  try {
    for (const { ch, el } of spans) {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (r.width <= 0 || x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
      out.push({ ch, x, y, w: r.width, h: r.height });
      if (out.length >= max) break;
    }
  } finally {
    mirror.remove();
  }
  return out;
}
