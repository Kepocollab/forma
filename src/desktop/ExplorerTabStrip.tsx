import { useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import { Folder, Plus, X } from "lucide-react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { getNodeById } from "./explorerFs";
import type { ExplorerController } from "./useExplorerController";

const TAB_EXIT_MS = 170;

function isReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Explorer titlebar tab strip with roving hover pill, GPU FLIP reorder, and soft exit. */
export function ExplorerTabStrip({ controller, lang }: { controller: ExplorerController; lang: "fr" | "en" }): JSX.Element {
  const fr = lang === "fr";
  const roving = useRovingHighlight(".wd-ex-tab:not([data-closing='true'])");
  const { containerRef: stripRef, clear: clearRoving } = roving;
  const [closingIds, setClosingIds] = useState<readonly string[]>([]);
  const timersRef = useRef(new Map<string, number>());
  const closeTabRef = useRef(controller.closeTab);
  closeTabRef.current = controller.closeTab;
  const prevLeftsRef = useRef(new Map<string, number>());
  const prevKeysRef = useRef<string | null>(null);
  const flipAnimsRef = useRef<Animation[]>([]);
  const tabKeys = controller.tabs.map((tab) => tab.id).join("|");

  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest", inline: "end" });
  }, [controller.activeTabId, stripRef]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
      for (const anim of flipAnimsRef.current) anim.cancel();
      flipAnimsRef.current = [];
    };
  }, []);

  useLayoutEffect(() => {
    const host = stripRef.current;
    if (!host) return;
    for (const anim of flipAnimsRef.current) anim.cancel();
    flipAnimsRef.current = [];
    const changed = prevKeysRef.current !== null && prevKeysRef.current !== tabKeys;
    const reduced = isReducedMotion();
    const nextLefts = new Map<string, number>();
    for (const el of host.querySelectorAll<HTMLElement>("[data-ex-flip]")) {
      const key = el.dataset.exFlip;
      if (!key) continue;
      const left = el.getBoundingClientRect().left;
      nextLefts.set(key, left);
      const oldLeft = prevLeftsRef.current.get(key);
      if (changed && !reduced && oldLeft !== undefined && typeof el.animate === "function") {
        const dx = Math.round(oldLeft - left);
        if (Math.abs(dx) >= 1) {
          flipAnimsRef.current.push(el.animate(
            [{ transform: `translate3d(${dx}px, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }],
            { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          ));
        }
      }
    }
    prevLeftsRef.current = nextLefts;
    prevKeysRef.current = tabKeys;
    if (changed) clearRoving();
  }, [tabKeys, stripRef, clearRoving]);

  const handleCloseTab = (tabId: string) => {
    if (closingIds.includes(tabId)) return;
    const remaining = controller.tabs.filter((tab) => !closingIds.includes(tab.id));
    if (remaining.length <= 1 || isReducedMotion()) {
      const pending = [...closingIds];
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current.clear();
      if (pending.length > 0) setClosingIds([]);
      for (const id of pending) closeTabRef.current(id);
      closeTabRef.current(tabId);
      return;
    }
    setClosingIds((prev) => [...prev, tabId]);
    const timer = window.setTimeout(() => {
      timersRef.current.delete(tabId);
      setClosingIds((prev) => prev.filter((id) => id !== tabId));
      closeTabRef.current(tabId);
    }, TAB_EXIT_MS);
    timersRef.current.set(tabId, timer);
  };

  return (
    <div
      className="wd-ex-tabs forma-roving-host"
      ref={roving.containerRef}
      role="tablist"
      aria-label={fr ? "Onglets de l'Explorateur" : "Explorer tabs"}
      onPointerMove={roving.onPointerMove}
      onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture}
      onBlurCapture={roving.onBlurCapture}
    >
      <RovingPill style={roving.pillStyle} className="wd-ex-tab-pill" />
      {controller.tabs.map((tab) => {
        const name = getNodeById(controller.nodes, tab.folderId)?.name ?? (fr ? "Accueil" : "Home");
        const active = tab.id === controller.activeTabId;
        const closing = closingIds.includes(tab.id);
        return (
          <div
            className="wd-ex-tab"
            key={tab.id}
            data-ex-flip={tab.id}
            data-active={active}
            data-closing={closing ? "true" : "false"}
            aria-hidden={closing || undefined}
            inert={closing || undefined}
          >
            <button
              type="button"
              className="wd-ex-tab-main"
              role="tab"
              aria-selected={active}
              title={name}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => controller.selectTab(tab.id)}
            >
              <Folder size={13} className="wd-ex-tab-ico" aria-hidden="true" />
              <span className="wd-ex-tab-label">{name}</span>
            </button>
            <button
              type="button"
              className="wd-ex-tab-close"
              aria-label={fr ? "Fermer l'onglet" : "Close tab"}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => handleCloseTab(tab.id)}
            >
              <X size={11} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="wd-ex-tab-new"
        data-ex-flip="newtab"
        aria-label={fr ? "Nouvel onglet" : "New tab"}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={controller.newTab}
      >
        <Plus size={14} aria-hidden="true" />
      </button>
      <span className="wd-ex-tab-gap" />
    </div>
  );
}
