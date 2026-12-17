import { useEffect, useId, useRef, useState, type JSX, type RefObject } from "react";
import { createPortal } from "react-dom";
import "@/styles/phenix.css";
import { PhenixAbort } from "./phenixClock";
import { PhenixLayer, type PhenixBox } from "./PhenixLayer";
import { readTraitColors, type TraitColors } from "./phenixRaster";
import { runPhenix } from "./phenixScript";
import { PhenixStage } from "./phenixStage";
import { onPhenix } from "./phenixTrigger";

interface Run { box: PhenixBox; colors: TraitColors; }

const prefersReduced = (): boolean => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Secret « Phénix »: clicking the Forma logo while already home sets the Trait on fire.
 * Its little hand climbs out of the ashes, redraws it, then sketches Shiro, OpenUI's dog.
 * Everything lives in a portal over the real Trait, which is hidden until the copy matches it again.
 */
export function PhenixEgg({ anchor, lang }: { anchor: RefObject<HTMLElement | null>; lang: "fr" | "en" }): JSX.Element | null {
  const [run, setRun] = useState<Run | null>(null);
  const running = useRef(false);
  const layer = useRef<HTMLDivElement | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  useEffect(() => onPhenix(() => {
    if (running.current) return true;
    const host = anchor.current, ground = host?.querySelector(".trait-ground-svg"), slot = host?.querySelector(".trait-slot");
    if (!host || !ground || !slot) return false;
    const r = ground.getBoundingClientRect();
    if (r.width < 8) return false;
    running.current = true;
    host.dataset.phenix = "";
    setRun({ box: { left: r.left, top: r.top, size: r.width }, colors: readTraitColors(slot) });
    return true;
  }), [anchor]);

  useEffect(() => {
    const root = layer.current, host = anchor.current;
    if (!run || !root) return;
    const stage = new PhenixStage(root, run.colors, run.box.size);
    const reduced = prefersReduced();
    const reveal = (): void => { if (host) delete host.dataset.phenix; };
    let live = true;
    const stop = (): void => { if (!live) return; live = false; stage.destroy(); reveal(); running.current = false; setRun(null); };
    window.addEventListener("resize", stop);
    void (async () => {
      try {
        await stage.prepare(reduced);
        if (!live) return;
        stage.start();
        await runPhenix(stage, reduced, reveal);
      } catch (error) {
        if (!(error instanceof PhenixAbort) && import.meta.env.DEV) console.warn("Phenix stopped", error);
      } finally {
        stop();
      }
    })();
    return () => { window.removeEventListener("resize", stop); stop(); };
  }, [run, anchor]);

  if (!run) return null;
  return createPortal(<PhenixLayer ref={layer} box={run.box} colors={run.colors} uid={uid} lang={lang} />, document.body);
}
