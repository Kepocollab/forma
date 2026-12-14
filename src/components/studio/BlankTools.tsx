import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { usePanelPresence } from "./Popup";
import { ToolMark } from "./ToolMark";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import type { EverydayTool } from "@/engine/homePreview";
import type { StarterToolId } from "@/engine/starterTools";
import { tabDrafts } from "@/engine/tabDraft";

const EVERYDAY: readonly EverydayTool[] = ["day", "ledger", "project", "quotes"];
const STARTERS: readonly (EverydayTool | StarterToolId)[] = ["map", "room", "media", "budget", "matrix", "projection", "review"];
const EDGE = 10;
const GAP = 6;
const MIN_BELOW = 180;

type Side = "below" | "above";

/** Below the trigger by default; only flips when the space left below is unusable. */
function place(trigger: HTMLElement, panel: HTMLElement): Side {
  const bounds = trigger.getBoundingClientRect();
  const width = Math.min(320, window.innerWidth - EDGE * 2);
  const below = window.innerHeight - bounds.bottom - GAP - EDGE;
  const above = bounds.top - GAP - EDGE;
  const side: Side = below < MIN_BELOW && above > below ? "above" : "below";
  panel.style.width = `${width}px`;
  panel.style.left = `${Math.max(EDGE, Math.min(bounds.left, window.innerWidth - width - EDGE))}px`;
  if (side === "above") {
    panel.style.top = "auto";
    panel.style.bottom = `${window.innerHeight - bounds.top + GAP}px`;
  } else {
    panel.style.bottom = "auto";
    panel.style.top = `${bounds.bottom + GAP}px`;
  }
  const room = Math.min(window.innerHeight - EDGE * 2, Math.max(80, side === "above" ? above : below));
  panel.style.maxHeight = `${room}px`;
  return side;
}

export function BlankTools({fr,onCreate}:{fr:boolean;onCreate:(id:EverydayTool)=>void}) {
  const [open,setOpen]=useState(false);
  const [side,setSide]=useState<Side>("below");
  const anchor=useRef<HTMLButtonElement>(null);
  const menu=useRef<HTMLDivElement>(null);
  const menuId=useId();
  const present=usePanelPresence(open,200);
  const roving = useRovingHighlight(".fs-item");
  const { clear } = roving;
  // The portal unmounts between opens: never re-mount a stale pill.
  useLayoutEffect(() => { if (!present) clear(); }, [present, clear]);
  const heading = fr ? "Outils prêts" : "Starter tools";
  const draft = !!tabDrafts("home").quotes;
  const labels: Record<EverydayTool | StarterToolId, string> = {
    day: fr ? "Ma journée" : "My day",
    ledger: fr ? "Mes dépenses" : "My spending",
    project: fr ? "Mon projet" : "My project",
    quotes: fr ? (draft ? "Reprendre les devis" : "Mes devis") : (draft ? "Resume quotes" : "My quotes"),
    map: fr ? "Carte du monde" : "World map",
    room: fr ? "Plan d’espace" : "Room layout",
    review: fr ? "Cartes mémo" : "Flashcards",
    budget: fr ? "Budget mensuel" : "Budget split",
    matrix: fr ? "Matrice de choix" : "Decision matrix",
    projection: fr ? "Simulateur" : "Projection simulator",
    media: fr ? "Galerie média" : "Media board",
  };

  const close = useCallback((focusTrigger: boolean) => {
    setOpen(false);
    if (focusTrigger) window.requestAnimationFrame(() => anchor.current?.focus({ preventScroll: true }));
  }, []);

  useLayoutEffect(() => {
    const trigger = anchor.current;
    const panel = menu.current;
    if (!open || !present || !trigger || !panel) return;
    let frame = 0;
    const position = () => {
      frame = 0;
      const bounds = trigger.getBoundingClientRect();
      if (bounds.bottom < 0 || bounds.top > window.innerHeight) { close(false); return; }
      setSide(place(trigger, panel));
    };
    position();
    const request = (event?: Event) => {
      const target = event?.target;
      if (frame || (target instanceof Node && panel.contains(target))) return;
      frame = window.requestAnimationFrame(position);
    };
    window.addEventListener("resize", request);
    window.addEventListener("scroll", request, true);
    window.visualViewport?.addEventListener("resize", request);
    window.visualViewport?.addEventListener("scroll", request);
    return () => {
      window.removeEventListener("resize", request);
      window.removeEventListener("scroll", request, true);
      window.visualViewport?.removeEventListener("resize", request);
      window.visualViewport?.removeEventListener("scroll", request);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [open, present, close]);

  useLayoutEffect(() => {
    if (!open || !present) return;
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
  }, [open, present]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menu.current?.contains(target) || anchor.current?.contains(target)) return;
      close(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, close]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    if (!items.length) return;
    if (event.key === "Tab") { close(true); return; }
    const at = items.findIndex((item) => item === document.activeElement);
    const next = event.key === "ArrowDown" ? at + 1
      : event.key === "ArrowUp" ? at - 1
        : event.key === "Home" ? 0
          : event.key === "End" ? items.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  }

  const item = (id: EverydayTool | StarterToolId) => (
    <button type="button" key={id} role="menuitem" tabIndex={-1} className="fs-item forma-press" data-testid={"start-"+id}
      onClick={()=>{close(true);onCreate(id as EverydayTool);}}><ToolMark kind={id}/><span>{labels[id]}</span></button>
  );

  return <>
    <button className="fs-blank-link forma-press" data-testid="open-blank-tools" type="button" ref={anchor}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      onClick={()=>setOpen(!open)}
      onKeyDown={(event)=>{
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        if (open) menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
        else setOpen(true);
      }}>
      <span>{heading}</span><ChevronDown size={14} aria-hidden="true"/>
    </button>
    {present && typeof document !== "undefined" && createPortal(
      <div id={menuId} ref={(el) => { menu.current = el; roving.containerRef.current = el; }} role="menu" aria-label={heading} data-testid="blank-tools" data-open={open} data-side={side}
        tabIndex={-1} inert={!open} className="fs-popup fs-blank-menu forma-roving-host" onKeyDown={move}
        onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
        onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
        <RovingPill style={roving.pillStyle} />
        {EVERYDAY.map(item)}
        <hr className="fs-blank-divider" aria-hidden="true"/>
        {STARTERS.map(item)}
      </div>, document.body)}
  </>;
}
