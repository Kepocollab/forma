import { describe, expect, it } from "vitest";
import { tableFieldScrollDelta } from "./tableEditScroll";

describe("keeping the inline row editor in its actual scrolling viewport", () => {
  const normal = { top: 68, bottom: 750 };
  it("reveals a complete form below the last line, including its actions", () => {
    expect(tableFieldScrollDelta(normal, { top: 715, bottom: 987 }, { top: 790, bottom: 838 })).toBe(237);
  });
  it("does not scroll past a usable first field when a mobile keyboard leaves too little room for the whole form", () => {
    const keyboard = { top: 80, bottom: 330 };
    const large = { top: 125, bottom: 480 };
    expect(tableFieldScrollDelta(keyboard, large, { top: 165, bottom: 213 })).toBe(0);
    expect(tableFieldScrollDelta(keyboard, large, { top: 405, bottom: 453 })).toBe(123);
  });
  it("places a newly opened clipped action above the visible top edge without overriding normal scroll", () => {
    expect(tableFieldScrollDelta(normal, { top: -219, bottom: 53 }, { top: -145, bottom: -97 })).toBe(-287);
    expect(tableFieldScrollDelta(normal, { top: 120, bottom: 410 }, { top: 140, bottom: 188 })).toBe(0);
  });
});
