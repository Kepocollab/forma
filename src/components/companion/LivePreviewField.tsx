import "@/styles/livePreviewField.css";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type JSX } from "react";
import { GalleryThumb } from "./GalleryThumb";
import { galleryReady } from "./galleryMount";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import {
  buildGalleryColumns,
  getGallerySessionSeed,
  type HomeGalleryCard,
} from "./homeGalleryData";

export interface LivePreviewFieldProps {
  workspaces: readonly SavedWorkspace[];
  lang: "fr" | "en";
  dimmed?: boolean;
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
}

/** Decorative miniature: it never opens or removes anything, so a stray click does nothing. */
const GalleryTile = memo(function GalleryTile({ card, copyIndex }: GalleryTileProps) {
  const isDuplicate = copyIndex > 0;
  const code = card.code.trim();
  return (
    <div className="fm-bg-tile fs-work-item-mini" data-opens={card.workspaceId ?? card.key} aria-hidden={isDuplicate ? "true" : undefined}>
      <div className="fm-bg-page" inert>
        {code ? (
          <GalleryThumb cardKey={card.key} copyIndex={copyIndex} code={card.code} state={card.state} />
        ) : (
          <span className="fm-bg-sheet" aria-hidden="true" />
        )}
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
}: LivePreviewFieldProps): JSX.Element {
  const [seed] = useState(getGallerySessionSeed);
  const [ready, setReady] = useState(false);
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true;
    void galleryReady().then(() => { if (live) setReady(true); });
    return () => { live = false; };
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
          return (
            <div key={colIndex} className="fm-bg-col" data-dir={track.dir}>
              <div className="fm-bg-track" style={style}>
                {copies.map((copyIndex) =>
                  cards.map((card, rowIndex) => (
                    <GalleryTile
                      key={`${colIndex}-${copyIndex}-${rowIndex}-${card.key}`}
                      card={card}
                      copyIndex={copyIndex}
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
