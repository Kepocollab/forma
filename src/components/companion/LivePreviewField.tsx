import "@/styles/livePreviewField.css";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type JSX } from "react";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import {
  buildGalleryColumns,
  getGallerySessionSeed,
  type HomeGalleryCard,
} from "./homeGalleryData";
import { HomeOutilThumb } from "./HomeOutilThumb";

export interface LivePreviewFieldProps {
  workspaces: readonly SavedWorkspace[];
  lang: "fr" | "en";
  dimmed?: boolean;
  hidden?: boolean;
}

const COLUMN_TRACKS = [
  { dir: "up", duration: "38s", delay: "-6s" },
  { dir: "down", duration: "44s", delay: "-18s" },
  { dir: "up", duration: "40s", delay: "-11s" },
  { dir: "down", duration: "46s", delay: "-24s" },
  { dir: "up", duration: "42s", delay: "-15s" },
  { dir: "down", duration: "48s", delay: "-29s" },
] as const;

const TWO_COPIES = [0, 1] as const;
const THREE_COPIES = [0, 1, 2] as const;
const VIRTUAL_STAGE_WIDTH = 880;

function readVisibleColumns(): number {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return 6;
  if (window.matchMedia("(min-width: 1024px)").matches) return 6;
  if (window.matchMedia("(min-width: 640px)").matches) return 4;
  return 3;
}

function useResponsiveColumns(): number {
  const [cols, setCols] = useState(readVisibleColumns);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const tablet = window.matchMedia("(min-width: 640px)");
    const sync = () => setCols(readVisibleColumns());
    sync();
    desktop.addEventListener("change", sync);
    tablet.addEventListener("change", sync);
    return () => {
      desktop.removeEventListener("change", sync);
      tablet.removeEventListener("change", sync);
    };
  }, []);
  return cols;
}

interface GalleryTileProps {
  card: HomeGalleryCard;
  copyIndex: number;
  delayMs: number;
  lang: "fr" | "en";
}

const LINED_BG = "repeating-linear-gradient(180deg, transparent 0 15px, rgba(24,22,19,0.085) 15px 16px)";
const GRID_BG = "linear-gradient(90deg, rgba(24,22,19,0.065) 1px, transparent 1px), linear-gradient(180deg, rgba(24,22,19,0.065) 1px, transparent 1px)";
const WIRE_LOOPS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

/** Ultra-lightweight pure-CSS miniature: faithful spiral Notebook on curated slots, calm empty slot elsewhere. */
const GalleryTile = memo(function GalleryTile({ card, copyIndex, delayMs, lang }: GalleryTileProps) {
  const isDuplicate = copyIndex > 0;
  const style = { "--tile-delay": `${delayMs}ms` } as CSSProperties;
  if (card.empty) {
    return (
      <div className="fm-bg-tile fs-work-item-mini" style={style} data-empty="true" aria-hidden="true">
        <div className="fm-bg-page" inert style={{ background: "rgba(255,253,249,0.62)" }} />
      </div>
    );
  }
  if (card.toolId) {
    return (
      <div className="fm-bg-tile fs-work-item-mini" style={style} data-opens={card.workspaceId ?? card.key} aria-hidden={isDuplicate ? "true" : undefined}>
        <HomeOutilThumb toolId={card.toolId} title={card.title} lang={lang} />
        {!isDuplicate && <span className="fm-bg-title">{card.title}</span>}
      </div>
    );
  }
  const isGrid = card.paper === "grid" || card.code.includes('"grid"');
  const paperStyle: CSSProperties = isGrid
    ? { backgroundImage: GRID_BG, backgroundSize: "13px 13px" }
    : { backgroundImage: LINED_BG, backgroundPosition: "0 24px" };
  const rows = card.rows ?? [];
  return (
    <div className="fm-bg-tile fs-work-item-mini" style={style} data-opens={card.workspaceId ?? card.key} aria-hidden={isDuplicate ? "true" : undefined}>
      <div className="fm-bg-page" inert style={{ padding: "5px 6px 6px 0", background: "#231C17", borderRadius: 12, display: "flex", position: "relative" }}>
        <div aria-hidden="true" style={{ width: 11, flex: "none", display: "flex", flexDirection: "column", justifyContent: "space-evenly", alignItems: "center", paddingBlock: 10, zIndex: 2 }}>
          {WIRE_LOOPS.map((i) => (
            <span key={i} style={{ width: 13, height: 4, marginLeft: 3, borderRadius: 99, background: "linear-gradient(180deg,#DDD7CE,#8D8579,#564F46)", boxShadow: "0 1px 1px rgba(0,0,0,0.35)" }} />
          ))}
        </div>
        <div style={{ flex: 1, minWidth: 0, background: "#FAF7F2", borderRadius: "3px 8px 8px 3px", padding: "9px 10px 10px 15px", position: "relative", overflow: "hidden", ...paperStyle }}>
          {!isGrid && <span aria-hidden="true" style={{ position: "absolute", left: 10, top: 0, bottom: 0, width: 1, background: "rgba(180,83,9,0.22)" }} />}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 7 }}>
            <span style={{ fontSize: 10.5, fontWeight: 650, color: "#181613", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{card.title}</span>
            <span style={{ fontSize: 7.5, fontWeight: 600, color: "#6B655D", background: "rgba(24,22,19,0.06)", borderRadius: 99, padding: "1.5px 5px", flex: "none" }}>{isGrid ? "Grille" : "Ligné"}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {rows.map((raw, idx) => {
              const isTask = /^\[(x| )\]\s*/i.test(raw);
              const done = /^\[x\]/i.test(raw);
              const isBullet = raw.startsWith("•");
              const isSection = !isTask && !isBullet && raw === raw.toUpperCase();
              const label = raw.replace(/^\[(x| )\]\s*|^•\s*/i, "");
              if (isSection) {
                return <div key={idx} style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: "0.08em", color: "#B45309", marginTop: idx ? 3 : 0 }}>{label}</div>;
              }
              return (
                <div key={idx} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 9, lineHeight: 1.25, color: done ? "#8A8277" : "#2D2926", textDecoration: done ? "line-through" : "none" }}>
                  {isTask
                    ? <span style={{ width: 8, height: 8, borderRadius: 2.5, flex: "none", border: done ? "1px solid #181613" : "1px solid rgba(24,22,19,0.34)", background: done ? "#181613" : "transparent", color: "#FAF7F2", fontSize: 6, display: "grid", placeItems: "center", lineHeight: 1 }}>{done ? "✓" : ""}</span>
                    : <span style={{ width: 3.5, height: 3.5, borderRadius: 99, flex: "none", background: "#181613", opacity: 0.55, marginLeft: 2 }} />}
                  <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {!isDuplicate && <span className="fm-bg-title">{card.title}</span>}
    </div>
  );
});

/**
 * Light-mode 6-column alternating vertical marquee of frozen OpenUI miniature pages
 * (2x seamless tracks on desktop/tablet, <= 36 tiles total, 1 shared ResizeObserver).
 */
export const LivePreviewField = memo(function LivePreviewField({
  workspaces,
  lang,
  dimmed,
  hidden = false,
}: LivePreviewFieldProps): JSX.Element {
  const [seed] = useState(getGallerySessionSeed);
  const ready = true;
  const [revealPhase, setRevealPhase] = useState<"a" | "b">("a");
  const prevHiddenRef = useRef(hidden);
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (prevHiddenRef.current && !hidden) {
      setRevealPhase((prev) => (prev === "a" ? "b" : "a"));
    }
    prevHiddenRef.current = hidden;
  }, [hidden]);

  useEffect(() => {
    const replay = () => { if (!prevHiddenRef.current) setRevealPhase((prev) => (prev === "a" ? "b" : "a")); };
    const onVisible = () => { if (document.visibilityState === "visible") replay(); };
    window.addEventListener("forma:home-reveal", replay);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("forma:home-reveal", replay);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const visibleCols = useResponsiveColumns();
  const copies = visibleCols === 3 ? THREE_COPIES : TWO_COPIES;

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const syncScale = () => {
      const col = grid.querySelector<HTMLElement>(".fm-bg-col");
      const w = col?.clientWidth ?? 0;
      if (w > 0) {
        const scale = Math.max(0.14, Math.min(0.75, w / VIRTUAL_STAGE_WIDTH));
        grid.style.setProperty("--thumb-scale", scale.toFixed(4));
      }
    };
    syncScale();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncScale);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [visibleCols]);

  const columns = useMemo(
    () => buildGalleryColumns(lang, workspaces, seed),
    [lang, workspaces, seed],
  );
  const activeColumns = columns.slice(0, visibleCols);

  return (
    <div
      className="fm-bg-field"
      data-dimmed={dimmed ? "true" : "false"}
      data-ready={ready ? "true" : "false"}
      data-hidden={hidden ? "true" : "false"}
      data-reveal={revealPhase}
      data-copies={copies.length}
      aria-hidden="true"
    >
      <div ref={gridRef} className="fm-bg-grid" role="list">
        {activeColumns.map((cards, colIndex) => {
          const track = COLUMN_TRACKS[colIndex] ?? COLUMN_TRACKS[0];
          const style = {
            "--col-dur": track.duration,
            "--col-delay": track.delay,
          } as CSSProperties;
          const colStyle = { "--col-reveal-delay": `${colIndex * 48}ms` } as CSSProperties;
          return (
            <div key={colIndex} className="fm-bg-col" data-dir={track.dir} style={colStyle}>
              <div className="fm-bg-track" style={style}>
                {copies.map((copyIndex) =>
                  cards.map((card, rowIndex) => (
                    <GalleryTile
                      key={`${colIndex}-${copyIndex}-${rowIndex}-${card.key}`}
                      card={card}
                      copyIndex={copyIndex}
                      delayMs={Math.round(((colIndex * 1.15 + ((rowIndex + copyIndex * cards.length) % 4) * 1.35) % 8) * 34)}
                      lang={lang}
                    />
                  )),
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="fm-bg-halo" aria-hidden="true" />
      <div className="fm-bg-veil" aria-hidden="true" />
    </div>
  );
});
