import { cityToConfirm, takeCityChoice } from "@/components/studio/cityChoice";
import type { Atlas } from "@/geography/cityAtlas";
import type { PlaceState } from "@/geography/places";

export function formatFlightEstimate(totalRouteKm: number, fr: boolean): string {
  const totalMin = Math.round((totalRouteKm / 820 + 0.5) * 60);
  const hrs = Math.floor(totalMin / 60), mins = totalMin % 60;
  const time = `${hrs}h${mins ? String(mins).padStart(2, "0") : ""}`;
  return fr ? ` (~${time} en vol)` : ` (~${time} flight est.)`;
}

/** Two-pass WAAPI FLIP for place row reordering, retargeting interrupted moves smoothly. */
export function animatePlaceReorder(listEl: HTMLElement | null, former: Map<string, number>): Map<string, number> {
  const nodes = Array.from(listEl?.querySelectorAll<HTMLElement>("[data-place-id]") ?? []);
  const now = new Map(nodes.map((node) => [node.dataset.placeId!, node.offsetTop]));
  if (now.size === former.size && nodes.every((n) => former.has(n.dataset.placeId!))) {
    const shifts = nodes.map((node) => former.get(node.dataset.placeId!)! - node.offsetTop);
    const offsets = nodes.map((node) => {
      const tr = getComputedStyle(node).transform;
      return new DOMMatrixReadOnly(tr === "none" ? undefined : tr).m42;
    });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    nodes.forEach((node, i) => {
      node.getAnimations().filter((anim) => anim.id === "place-order").forEach((anim) => anim.cancel());
      const distance = shifts[i]! + offsets[i]!;
      if (distance && !reduced) {
        node.animate([{ transform: `translateY(${distance}px)` }, { transform: "none" }],
          { duration: 280, easing: "cubic-bezier(.45,0,.15,1)", id: "place-order" });
      }
    });
  }
  return now;
}

export function focusPendingCityChoice(
  space: string, symbol: string, atlas: Atlas, state: PlaceState,
  active: string, hasActivePanel: boolean, activePanelEl: HTMLElement | null, listEl: HTMLElement | null,
): void {
  const next = cityToConfirm(state, atlas);
  if (!takeCityChoice(space, symbol, next) || !next) return;
  const host = next.id === active && hasActivePanel ? activePanelEl
    : Array.from(listEl?.querySelectorAll<HTMLElement>("[data-place-id]") ?? []).find((row) => row.dataset.placeId === next.id);
  const group = host?.querySelector<HTMLElement>(".geo-homonyms");
  if (!group) return;
  group.focus({ preventScroll: true });
  const box = group.getBoundingClientRect();
  if (box.bottom > window.innerHeight - 104 || box.top < 108) {
    group.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
  }
}
