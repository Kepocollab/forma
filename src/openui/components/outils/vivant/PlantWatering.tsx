/* 19 · Arrosage des plantes — étagère de pots botaniques SVG, goutte (<g clipPath> fixe), arrosoir animé et redressement. */
import { useCallback, useEffect, useRef, useState, useId, type MouseEvent as ReactMouseEvent } from "react";
import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-vivant.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { EASE, anim, clamp, prefersReduced } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { formatPlantSelection, parsePlantPaste } from "./vivantClipboard";
import { hydratePlantState, readToolFallback, writeToolSnapshot } from "./vivantHydrate";
import { isPlantWateredToday, plantDue, plantDueLabel, plantWateredLabel, type PlantItem, type PlantState } from "./vivantLogic";
import { useRollReveal } from "./vivantMotion";
import { DROP_PATH, PLANT_GEOMETRY, POT_BODY_PATH, POT_RIM_PATH } from "./vivantSvg";

const schema = z.object({
  plants: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

const FICUS_RE = /ficus|caoutchouc|rubber|fig/i;
const FICUS_GEO = {
  stems: ["M40 71C40 58 39.6 46 40.2 34C40.4 29 40.2 25 40 22"],
  leaves: [
    "M39 61C31 64 20 60 14 51C22 46 33 49 39 61Z",
    "M41 56C49 59 60 55 66 46C58 41 47 44 41 56Z",
    "M39 46C30 47 21 43 17 34C26 30 35 34 39 46Z",
    "M41 41C50 42 59 38 63 29C54 25 45 29 41 41Z",
    "M39 31C32 30 26 24 25 16C33 15 39 21 39 31Z",
    "M41 27C48 25 53 18 51 8C44 10 39 17 41 27Z",
  ],
  veins: [
    "M38 60C30 58 22 55 16 52",
    "M42 55C50 53 58 50 64 47",
    "M38 45C31 42 24 39 19 35",
    "M42 40C49 37 56 34 61 30",
    "M38 30C34 26 30 22 26 18",
    "M41.5 25.5C44.5 20 47.5 15 50 10",
  ],
} as const;
const POTHOS_GEO = {
  stems: ["M38 71C29 57 16 59 11 69C8 75 9 81 12 85M44 71C50 58 63 58 67 68"],
  leaves: ([[18, 61], [11, 71], [12, 82], [56, 59], [67, 68], [40, 57]] as const).map(
    ([x, y]) => `M${x} ${y + 5}C${x - 6} ${y} ${x - 5} ${y - 6} ${x} ${y - 4}C${x + 5} ${y - 6} ${x + 6} ${y} ${x} ${y + 5}Z`,
  ),
} as const;

function chunkPlants(items: readonly PlantItem[], size = 4): readonly (readonly PlantItem[])[] {
  const rows: PlantItem[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

export const PlantWatering = defineComponent({
  name: "PlantWatering",
  description:
    "Interactive shelf of potted plants showing hydration gauges, drooping overdue leaves, and animated watering can. Pass plants (\"Monstera:7:5:monstera\"), reactive $state, and lang.",
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "fr";
    const fr = lang === "fr";
    const uid = useId().replace(/:/g, "");
    const rawPlants = Array.isArray(props.plants) ? props.plants.filter((p): p is string => typeof p === "string") : [];
    const propsSig = JSON.stringify(rawPlants);

    const [fallback, setFallback] = useState<PlantState | null>(() => {
      const raw = typeof field.value === "string" ? field.value.trim() : "";
      return raw.startsWith("{") ? null : readToolFallback<PlantState>("arrosage", propsSig);
    });

    const plantState = hydratePlantState(field.value, rawPlants, fallback, lang);
    const selection = useOutilSelection(plantState.plants.map((p) => p.id));
    const plantRoving = useRovingHighlight(".pt-plant:not(:disabled)");
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const el = e.target instanceof Element ? e.target : null;
        if (!el?.closest(".pt-plant, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const rootRef = useRef<HTMLDivElement | null>(null);
    const canRef = useRef<SVGSVGElement | null>(null);
    const dropsRef = useRef<HTMLSpanElement | null>(null);
    const todoRef = useRef<HTMLSpanElement | null>(null);
    const busyRef = useRef(false);
    const timerRef = useRef<number | null>(null);
    const plantStateRef = useRef(plantState);
    plantStateRef.current = plantState;

    const todoNames = plantState.plants.filter((p) => plantDue(p.every, p.ago) <= 0).map((p) => p.name);
    const todoText = todoNames.length > 0 ? todoNames.join(", ") : fr ? "rien aujourd’hui" : "nothing today";

    useRollReveal(todoRef, todoText);

    useEffect(() => {
      return () => {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      };
    }, []);

    const commit = useCallback(
      (next: PlantState) => {
        if (readOnly || streaming) return;
        setFallback(null);
        field.setValue(JSON.stringify(next));
        writeToolSnapshot("arrosage", propsSig, next);
      },
      [field, propsSig, readOnly, streaming],
    );

    const waterPlant = (e: ReactMouseEvent<HTMLButtonElement>, plant: PlantItem) => {
      if (readOnly || streaming) return;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        selection.toggleSelect(plant.id, { shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey });
        return;
      }
      if (isPlantWateredToday(plant.ago)) {
        selection.toggleSelect(plant.id);
        return;
      }
      if (busyRef.current) return;
      selection.toggleSelect(plant.id);
      const finish = () => {
        busyRef.current = false;
        const latest = plantStateRef.current;
        commit({ plants: latest.plants.map((item) => (item.id === plant.id ? { ...item, ago: 0 } : item)) });
      };
      const rootEl = rootRef.current, canEl = canRef.current, dropsEl = dropsRef.current;
      if (prefersReduced() || !rootEl || !canEl || !dropsEl || typeof canEl.animate !== "function") {
        finish();
        return;
      }
      busyRef.current = true;
      const rRect = rootEl.getBoundingClientRect();
      const bRect = e.currentTarget.getBoundingClientRect();
      const cx = bRect.left - rRect.left + bRect.width / 2;
      const cy = Math.max(12, bRect.top - rRect.top - 16);
      canEl.style.left = `${(cx - 6).toFixed(0)}px`;
      canEl.style.top = `${cy.toFixed(0)}px`;
      dropsEl.style.left = `${(cx - 10).toFixed(0)}px`;
      dropsEl.style.top = `${(cy + 40).toFixed(0)}px`;
      canEl.animate(
        [
          { transform: "translate(34px,-18px) rotate(0)", opacity: 0 },
          { transform: "translate(0,0) rotate(0)", opacity: 1, offset: 0.25 },
          { transform: "translate(0,0) rotate(-28deg)", opacity: 1, offset: 0.45 },
          { transform: "translate(0,0) rotate(-28deg)", opacity: 1, offset: 0.78 },
          { transform: "translate(20px,-10px) rotate(0)", opacity: 0 },
        ],
        { duration: 780, easing: EASE.settle },
      );
      dropsEl.querySelectorAll<HTMLElement>("i").forEach((drop, k) => {
        drop.animate(
          [{ transform: "translateY(0)", opacity: 0 }, { transform: "translateY(4px)", opacity: 1, offset: 0.2 }, { transform: "translateY(34px)", opacity: 0 }],
          { duration: 300, delay: 330 + k * 80, easing: EASE.fall },
        );
      });
      timerRef.current = window.setTimeout(() => { timerRef.current = null; finish(); }, 560);
    };

    const onSignature = useCallback(() => {
      if (prefersReduced() || !rootRef.current) return;
      rootRef.current.querySelectorAll<HTMLElement>(".pt-plant").forEach((plantEl, k) => {
        plantEl.querySelectorAll<SVGElement>(".pt-stem").forEach((stem) => {
          anim(stem, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 600, delay: k * 110, easing: EASE.settle, fill: "backwards" });
        });
        plantEl.querySelectorAll<SVGElement>(".pt-leaf").forEach((leaf, j) => {
          anim(leaf, [{ transform: "scale(0)" }, { transform: "scale(1)" }], { duration: 420, delay: k * 110 + 220 + j * 30, easing: EASE.spring, fill: "backwards" });
        });
      });
    }, []);

    const shelfRows = chunkPlants(plantState.plants, 4);

    return (
      <OutilFrame
        toolId="arrosage"
        title={fr ? "Arrosage des plantes" : "Plant watering"}
        ink="forest"
        collapsedLabel={todoNames.length > 0 ? `${todoNames.length} ${fr ? "à arroser" : "to water"}` : "OK"}
        selectedText={formatPlantSelection(selection.selectedIds, plantState.plants, lang)}
        canPaste={(txt) => !readOnly && parsePlantPaste(txt).length > 0}
        onPasteText={(txt) => {
          const parsed = parsePlantPaste(txt);
          if (parsed.length === 0) return;
          const base = plantState.plants.length;
          const added: PlantItem[] = parsed.map((item, i) => ({ id: `p-${Date.now().toString(36)}-${base + i}`, ...item }));
          commit({ plants: [...plantState.plants, ...added].slice(0, 8) });
        }}
        onSignature={onSignature}
      >
        <div
          ref={(el) => { rootRef.current = el; plantRoving.containerRef.current = el; }}
          {...(bindSource ? bindSource() : {})} className="obj paper pt forma-roving-host" data-testid="outil-arrosage"
          onPointerMove={plantRoving.onPointerMove} onPointerLeave={plantRoving.onPointerLeave}
          onFocusCapture={plantRoving.onFocusCapture} onBlurCapture={plantRoving.onBlurCapture}
        >
          <RovingPill style={plantRoving.pillStyle} />
          <div className="pt-head">
            <span className="sec">{fr ? "À arroser" : "To water"}</span>
            <span ref={todoRef} className="pt-todo" data-ink="">{todoText}</span>
          </div>

          {shelfRows.map((row, rIdx) => (
            <div key={rIdx} className="pt-shelf-row">
              <div className="pt-shelf">
                {row.map((p) => {
                  const d = plantDue(p.every, p.ago);
                  const watered = isPlantWateredToday(p.ago);
                  const label = watered ? plantWateredLabel(lang) : plantDueLabel(d, lang);
                  const isFicus = FICUS_RE.test(p.name);
                  const geo = isFicus ? FICUS_GEO : p.kind === "pothos" ? POTHOS_GEO : PLANT_GEOMETRY[p.kind];
                  const veins: readonly string[] = isFicus ? FICUS_GEO.veins : [];
                  const dropId = `pt-d-${uid}-${p.id}`;
                  const fillY = (clamp(p.ago / p.every, 0, 1) * 16).toFixed(1);
                  const cls = ["pt-plant", isFicus ? "is-ficus" : "", d < 0 ? "is-late" : "", d === 0 ? "is-today" : "", watered ? "is-watered" : ""].filter(Boolean).join(" ");
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={cls}
                      data-plant-id={p.id}
                      data-watered={watered ? "true" : undefined}
                      data-selected={selection.isSelected(p.id) ? "true" : undefined}
                      disabled={readOnly}
                      aria-label={watered
                        ? (fr ? `${p.name}, arrosée aujourd’hui. Cliquer pour sélectionner.` : `${p.name}, watered today. Click to select.`)
                        : (fr ? `${p.name}, arrosage ${label}. Toucher pour arroser.` : `${p.name}, water ${label}. Click to water.`)}
                      onClick={(e) => waterPlant(e, p)}
                      onContextMenu={() => { if (!selection.isSelected(p.id)) selection.toggleSelect(p.id); }}
                    >
                      <svg className="pt-svg" viewBox="0 0 80 108" aria-hidden="true">
                        <g className="pt-leaves">
                          {geo.stems.map((dPath, sIdx) => <path key={sIdx} className="pt-stem" pathLength={1} d={dPath} />)}
                          {geo.leaves.map((lPath, lIdx) => <path key={lIdx} className="pt-leaf" d={lPath} />)}
                          {veins.map((vPath, vIdx) => <path key={vIdx} className="pt-vein" pathLength={1} d={vPath} />)}
                        </g>
                        <path className="pt-pot" d={POT_BODY_PATH} data-sk="" />
                        <path className="pt-rim" d={POT_RIM_PATH} />
                      </svg>
                      <span className="pt-name">{p.name}</span>
                      <span className="pt-st">
                        <svg className="pt-drop" viewBox="0 0 12 16" aria-hidden="true">
                          <defs><clipPath id={dropId}><path d={DROP_PATH} /></clipPath></defs>
                          <path className="pt-drop-o" d={DROP_PATH} />
                          <g className="pt-drop-g" clipPath={`url(#${dropId})`}>
                            <rect className="pt-drop-f" x="0" y="0" width="12" height="16" style={{ transform: `translateY(${fillY}px)` }} />
                          </g>
                        </svg>
                        <span className="pt-due">{label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <span className="pt-line" data-sk="" aria-hidden="true" />
            </div>
          ))}

          <svg ref={canRef} className="pt-can" viewBox="0 0 64 44" aria-hidden="true">
            <path d="M14 14H40V38Q40 41 37 41H17Q14 41 14 38Z" />
            <path d="M40 20L58 8L60 11L42 27" />
            <path d="M14 18Q4 18 6 28Q8 34 14 33" fill="none" />
          </svg>
          <span ref={dropsRef} className="pt-drops" aria-hidden="true"><i /><i /><i /></span>
        </div>
      </OutilFrame>
    );
  },
});
