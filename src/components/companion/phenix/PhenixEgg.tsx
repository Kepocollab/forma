import { useEffect, useId, useRef, useState, type JSX, type RefObject } from "react";
import { createPortal } from "react-dom";
import "@/styles/phenix.css";
import { PhenixAbort } from "./phenixClock";
import { PhenixLayer, type PhenixBox } from "./PhenixLayer";
import { readTraitColors, type TraitColors } from "./phenixRaster";
import { runPhenix } from "./phenixScript";
import { PhenixStage } from "./phenixStage";
import { onPhenix } from "./phenixTrigger";
import { readZoom } from "../trait/avatarZoom";
import { traitActorOf } from "../trait/traitSendActor";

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
    const sr = slot.getBoundingClientRect(), gr = ground.getBoundingClientRect();
    if (gr.width < 8 || sr.width < 8) return false;
    const size = gr.width * readZoom(), cx = sr.left + sr.width / 2, cy = sr.top + sr.height / 2;
    running.current = true;
    host.dataset.phenix = "";
    traitActorOf(slot)?.snapTo(cx, cy);
    setRun({ box: { left: cx - size / 2, top: cy - size / 2, size }, colors: readTraitColors(slot) });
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
