import { useLayoutEffect, type RefObject } from "react";
import type { WorkspaceFact } from "@/context/sources/visibleFacts";

export const MENTION_WORDS = {
  fr: {
    back: "Retour aux espaces",
    close: "Fermer",
    available: "Valeurs à joindre",
    empty: "Aucune valeur visible à joindre.",
    changed: "Des valeurs ont changé. Relis-les avant de les joindre.",
    refresh: "Actualiser les valeurs",
    join: "Joindre les valeurs",
    one: "Joindre 1 valeur",
    many: (n: number) => "Joindre " + n + " valeurs",
    failure: "Impossible de joindre ces valeurs. Réessaie.",
    insert: "Insérer",
    insertInto: "Insérer dans ",
    choose: "Choisir une valeur",
    retry: "Impossible d’insérer cette valeur. Réessaie.",
    pickupChanged: "La valeur ou le champ a changé. Vérifie avant d’insérer.",
  },
  en: {
    back: "Back to spaces",
    close: "Close",
    available: "Values to attach",
    empty: "No visible values to attach.",
    changed: "Some values changed. Review them before attaching.",
    refresh: "Refresh values",
    join: "Attach values",
    one: "Attach 1 value",
    many: (n: number) => "Attach " + n + " values",
    failure: "Could not attach these values. Try again.",
    insert: "Insert",
    insertInto: "Insert into ",
    choose: "Choose one value",
    retry: "Could not insert this value. Try again.",
    pickupChanged: "The value or field changed. Check before inserting.",
  },
} as const;

export function knownFacts(facts: readonly WorkspaceFact[] | undefined): WorkspaceFact[] {
  const entries = facts ?? [];
  const count = new Map<string, number>();
  for (const { key } of entries) count.set(key, (count.get(key) ?? 0) + 1);
  return entries.filter((fact) => fact.key && fact.label.trim() && fact.value.trim() && count.get(fact.key) === 1);
}

export const sameFact = (a: WorkspaceFact, b?: WorkspaceFact): boolean =>
  b !== undefined && a.label === b.label && a.value === b.value && a.hint === b.hint && a.reviewKey === b.reviewKey;

export function useMentionPosition(
  panel: RefObject<HTMLDivElement | null>,
  marker: RefObject<HTMLSpanElement | null>,
  returnTo: RefObject<HTMLElement | null>,
  pickupAnchor: HTMLElement | undefined,
  onOutside: () => void,
): void {
  useLayoutEffect(() => {
    const root = panel.current;
    const host = marker.current?.closest(".fs-compose, .forma-dock-shell") ?? marker.current?.parentElement;
    if (!root) return;
    const field = host?.querySelector<HTMLElement>('[data-testid="forma-home-input"], [data-testid="space-update"]');
    const add = host?.querySelector<HTMLElement>('[data-testid="source-attach-btn"]');
    const focus = document.activeElement;
    returnTo.current = pickupAnchor ?? (focus === field ? field ?? null : add ?? field ?? null);
    const anchor = pickupAnchor ?? field?.closest(".forma-home-prompt-wrap, .forma-dock") ?? field ?? add;
    const minimum = pickupAnchor ? 212 : 164;
    const viewport = window.visualViewport;
    let frame = 0;
    let side: "above" | "below" | undefined;
    function place() {
      frame = 0;
      if (!root) return;
      const top = viewport?.offsetTop ?? 0;
      const left = viewport?.offsetLeft ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      const width = viewport?.width ?? window.innerWidth;
      const rect = anchor?.getBoundingClientRect();
      const before = rect ? Math.max(0, rect.top - top - 16) : 0;
      const after = rect ? Math.max(0, top + height - rect.bottom - 16) : 0;
      const wide = Math.max(1, Math.min(360, width - 20, Math.max(312, rect?.width ?? 0)));
      const x = Math.max(left + 10, Math.min(rect?.left ?? left + 10, left + width - wide - 10));
      root.style.width = wide + "px";
      root.style.left = x + "px";
      if (rect && Math.max(before, after) >= minimum) {
        if (!side || (side === "above" ? before : after) < minimum) {
          side = before > after ? "above" : "below";
        }
        root.style.top = side === "above" ? "auto" : rect.bottom + 6 + "px";
        root.style.bottom = side === "above" ? window.innerHeight - rect.top + 6 + "px" : "auto";
        root.style.maxHeight = Math.min(428, side === "above" ? before : after) + "px";
      } else {
        root.style.top = top + 10 + "px";
        root.style.bottom = "auto";
        root.style.maxHeight = Math.max(1, Math.min(428, height - 20)) + "px";
      }
      root.style.transformOrigin = side === "above" ? "bottom center" : "top center";
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.contains(event.target)) onOutside();
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    if (anchor) observer?.observe(anchor);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      document.removeEventListener("pointerdown", outside, true);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [panel, marker, returnTo, pickupAnchor, onOutside]);
}
