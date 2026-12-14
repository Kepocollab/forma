import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ROVING_GLIDE, ROVING_REST, RovingPill, armRoving, nextRoving, rovingRect, rovingStyle,
} from "./useRovingHighlight";

const HOST = { left: 100, top: 50, clientLeft: 1, clientTop: 1, scrollLeft: 0, scrollTop: 0 };
const FIRST = { left: 110, top: 70, width: 200, height: 44 };
const SECOND = { left: 110, top: 118, width: 200, height: 44 };
const SNAP = "none";

const rectOf = (item: typeof FIRST) => rovingRect(HOST, item);
const enter = (rect: ReturnType<typeof rectOf>, armed: boolean, reduced = false) => nextRoving(ROVING_REST, rect, armed, reduced);

describe("useRovingHighlight geometry", () => {
  it("places the pill inside the host without ever starting at (0,0)", () => {
    const rect = rectOf(FIRST);
    expect(rect).toEqual({ x: 9, y: 19, w: 200, h: 44 });
    const style = rovingStyle({ ...rect!, visible: true, glide: true });
    expect(style.transform).toBe("translate3d(9px, 19px, 0)");
    expect(style.opacity).toBe(1);
  });

  it("keeps items pixel-locked while the host scrolls", () => {
    const before = rectOf(SECOND);
    const scrolled = rovingRect({ ...HOST, scrollTop: 26 }, { ...SECOND, top: SECOND.top - 26 });
    expect(scrolled).toEqual(before);
    expect(scrolled?.y).toBe(67);
  });

  it("ignores items with no box (hidden or unmounted)", () => {
    expect(rovingRect(HOST, { ...FIRST, width: 0 })).toBeNull();
  });

  it("compensates a popup entrance scale so local pixels stay exact", () => {
    const scaled = rovingRect({ ...HOST, scale: 0.5 }, { ...FIRST, left: 105, top: 60, width: 100, height: 22 });
    expect(scaled).toEqual({ x: 9, y: 19, w: 200, h: 44 });
  });
});

describe("useRovingHighlight first-entry snap", () => {
  it("snaps hidden at the target box and arms the next frame", () => {
    const step = enter(rectOf(FIRST), false);
    expect(step.arm).toBe(true);
    expect(step.state).toMatchObject({ x: 9, y: 19, w: 200, h: 44, visible: false, glide: false });
    const style = rovingStyle(step.state);
    expect(style.opacity).toBe(0);
    expect(style.transition).toBe(SNAP);
    expect(style.transform).toBe("translate3d(9px, 19px, 0)");
  });

  it("fades in on the arming frame with the silky glide transition", () => {
    const armed = armRoving(enter(rectOf(FIRST), false).state);
    expect(armed.visible).toBe(true);
    expect(rovingStyle(armed).transition).toBe(ROVING_GLIDE);
    expect(ROVING_GLIDE).toContain("opacity 160ms var(--ease-hover)");
    expect(ROVING_GLIDE).toContain("var(--ease-glide)");
  });

  it("glides smoothly to the second option once armed", () => {
    const glide = enter(rectOf(SECOND), true);
    expect(glide.arm).toBe(false);
    expect(glide.state.glide).toBe(true);
    expect(rovingStyle(glide.state).transform).toBe("translate3d(9px, 67px, 0)");
  });

  it("tracks keyboard focus through the same glide path", () => {
    const focus = enter(rectOf(SECOND), true);
    expect(focus.state.visible).toBe(true);
    expect(rovingStyle(focus.state).transition).toBe(ROVING_GLIDE);
  });
});

describe("useRovingHighlight exit and reduced motion", () => {
  it("fades out on leave while keeping the last box", () => {
    const shown = enter(rectOf(SECOND), true).state;
    const left = nextRoving(shown, null, true, false);
    expect(left.state.visible).toBe(false);
    expect(rovingStyle(left.state).transition).toBe(ROVING_GLIDE);
    expect(rovingStyle(left.state).opacity).toBe(0);
    expect(rovingStyle(left.state).transform).toBe("translate3d(9px, 67px, 0)");
  });

  it("bypasses motion under prefers-reduced-motion: reduce", () => {
    const reduced = enter(rectOf(FIRST), false, true);
    expect(reduced.arm).toBe(false);
    expect(reduced.state).toMatchObject({ visible: true, glide: false });
    expect(rovingStyle(reduced.state).transition).toBe(SNAP);
    expect(nextRoving(reduced.state, null, true, true).state.glide).toBe(false);
  });
});

describe("RovingPill markup", () => {
  it("renders one aria-hidden composited layer with no layout impact", () => {
    const html = renderToStaticMarkup(<RovingPill style={rovingStyle({ ...ROVING_REST, w: 12 })} />);
    expect(html).toContain('class="forma-roving-pill"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("translate3d(0px, 0px, 0)");
  });
});
