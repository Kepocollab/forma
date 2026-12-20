import { useId, useRef, type JSX } from "react";

import "@/styles/savedCreations.css";
import { usePanelPresence } from "@/components/studio/Popup";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";
import { openCreationsFolder, useSavedCreations, type SavedCreation } from "@/storage/savedCreations";
import type { ToolInk } from "@/engine/toolCatalog";

const INK_MAP: Record<ToolInk, string> = {
  amber: "var(--ink-amber)",
  prussian: "var(--ink-steel)",
  terra: "var(--ink-iris)",
  forest: "var(--ink-teal)",
  verm: "var(--ink-coral)",
};

export function inkCssVar(ink: ToolInk): string {
  return INK_MAP[ink] ?? "var(--ink-iris)";
}

type Slot = 1 | 2 | 3;

function slotVariant(item: SavedCreation): "notebook" | "checklist" | "chart" {
  if (item.kind === "notebook") return "notebook";
  if (item.kind === "dev" || item.kind === "workspace") return "checklist";
  return "chart";
}

function visibleSlots(items: readonly SavedCreation[]): readonly { item: SavedCreation; slot: Slot }[] {
  const [a, b, c] = items;
  if (!a) return [];
  if (!b) return [{ item: a, slot: 2 }];
  if (!c) return [{ item: a, slot: 1 }, { item: b, slot: 2 }];
  return [
    { item: a, slot: 1 },
    { item: c, slot: 3 },
    { item: b, slot: 2 },
  ];
}

function renderMiniSheet(item: SavedCreation, slot: Slot, uid: string): JSX.Element {
  const ink = inkCssVar(item.ink);
  const variant = slotVariant(item);
  const filterAttr = slot === 1 ? `url(#${uid}-ms1)` : undefined;
  const x = slot === 1 ? 24 : slot === 3 ? 54 : 38;
  const y = slot === 2 ? 23 : 28;
  const w = slot === 2 ? 46 : slot === 3 ? 42 : 44;
  const h = slot === 2 ? 48 : 44;
  if (variant === "notebook") {
    return (
      <g key={item.id} className={`sf-sheet sf-s${slot}`}>
        <g filter={filterAttr}>
          <rect x={x} y={y} width={w} height={h} rx="3.2" fill="var(--sf-sheet-bg-alt)" stroke="var(--sf-sheet-edge)" strokeWidth="0.8" />
          <rect x={x} y={y} width={w} height="3.2" rx="1.6" fill={ink} />
          <line x1={x + 6} y1={y + 3.5} x2={x + 6} y2={y + 34} stroke="var(--ink-iris)" strokeOpacity="0.34" strokeWidth="0.65" />
          <path d={`M${x + 9} ${y + 9}h27M${x + 9} ${y + 14.5}h22M${x + 9} ${y + 20}h25M${x + 9} ${y + 25.5}h18`} stroke="var(--sf-sheet-rule)" strokeWidth="0.8" strokeLinecap="round" />
          <path d={`M${x + 9} ${y + 8}h17M${x + 9} ${y + 13.5}h21M${x + 9} ${y + 19}h12`} stroke="var(--sf-sheet-line)" strokeWidth="1.35" strokeLinecap="round" />
        </g>
      </g>
    );
  }
  if (variant === "checklist") {
    return (
      <g key={item.id} className={`sf-sheet sf-s${slot}`}>
        <g filter={filterAttr}>
          <rect x={x} y={y} width={w} height={h} rx="3.2" fill="var(--sf-sheet-bg-alt)" stroke="var(--sf-sheet-edge)" strokeWidth="0.8" />
          <rect x={x} y={y} width={w} height="3.2" rx="1.6" fill={ink} />
          <circle cx={x + 8} cy={y + 9.5} r="1.5" fill={ink} />
          <circle cx={x + 8} cy={y + 15.5} r="1.5" fill="none" stroke={ink} strokeWidth="0.9" />
          <circle cx={x + 8} cy={y + 21.5} r="1.5" fill="none" stroke={ink} strokeWidth="0.9" />
          <path d={`M${x + 12.5} ${y + 9.5}h19M${x + 12.5} ${y + 15.5}h22M${x + 12.5} ${y + 21.5}h15`} stroke="var(--sf-sheet-line)" strokeWidth="1.35" strokeLinecap="round" />
        </g>
      </g>
    );
  }
  return (
    <g key={item.id} className={`sf-sheet sf-s${slot}`}>
      <g filter={filterAttr}>
        <rect x={x} y={y} width={w} height={h} rx="3.4" fill="var(--sf-sheet-bg)" stroke="var(--sf-sheet-edge)" strokeWidth="0.85" />
        <rect x={x} y={y} width={w} height="3.4" rx="1.7" fill={ink} />
        <path d={`M${x + 6} ${y + 10}h18`} stroke="var(--sf-sheet-line)" strokeWidth="1.6" strokeLinecap="round" />
        <rect x={x + 6} y={y + 20} width="6" height="10" rx="1.3" fill={ink} fillOpacity="0.58" />
        <rect x={x + 14.5} y={y + 15} width="6" height="15" rx="1.3" fill={ink} fillOpacity="0.86" />
        <rect x={x + 23} y={y + 18} width="6" height="12" rx="1.3" fill={ink} fillOpacity="0.68" />
        <rect x={x + 31.5} y={y + 12.5} width="6" height="17.5" rx="1.3" fill={ink} />
      </g>
    </g>
  );
}

export function SavedFolderIcon({
  items,
  size = 62,
  compact = false,
  showBadge = true,
}: {
  items: readonly SavedCreation[];
  size?: number;
  compact?: boolean;
  showBadge?: boolean;
}): JSX.Element {
  const rawId = useId();
  const uid = `sf-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const hasItems = items.length > 0;
  const sheets = hasItems ? visibleSlots(items) : [];
  const badgeText = items.length > 99 ? "99+" : String(items.length);
  const lastSheetsRef = useRef<readonly { item: SavedCreation; slot: Slot }[]>(sheets);
  const lastBadgeRef = useRef<string>(badgeText);
  if (hasItems) {
    lastSheetsRef.current = sheets;
    lastBadgeRef.current = badgeText;
  }
  const sheetsPresent = usePanelPresence(hasItems, 200);
  const badgePresent = usePanelPresence(showBadge && hasItems, 200);
  const displaySheets = hasItems ? sheets : lastSheetsRef.current;
  const displayBadge = hasItems ? badgeText : lastBadgeRef.current;
  return (
    <span
      className={`sf-folder ${compact ? "is-compact" : ""}`}
      style={{ width: size, height: Math.round(size * 0.8) }}
      aria-hidden="true"
    >
      <span className="sf-shadow-cast" />
      <span className="sf-layer sf-folder-back">
        <svg viewBox="0 0 120 96">
          <defs>
            <linearGradient id={`${uid}-gbk`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--sf-back-top)" />
              <stop offset="100%" stopColor="var(--sf-back-bot)" />
            </linearGradient>
          </defs>
          <path
            d="M13 24C13 19.6 16.6 16 21 16H42C44.7 16 47.2 17.3 48.7 19.5L51.8 24.1C53.2 26.2 55.6 27.5 58.1 27.5H99C103.4 27.5 107 31.1 107 35.5V75C107 79.4 103.4 83 99 83H21C16.6 83 13 79.4 13 75Z"
            fill={`url(#${uid}-gbk)`}
            stroke="var(--sf-back-edge)"
            strokeWidth="0.85"
          />
          <path
            d="M21 16.9H41.6C44.1 16.9 46.3 18.1 47.8 20.1L50.8 24.6C52.4 26.9 55 28.3 57.9 28.3H98.6"
            fill="none"
            stroke="var(--sf-back-rim)"
            strokeWidth="0.85"
            strokeLinecap="round"
          />
          <path d="M19 22h5M21.5 19.5v5" stroke="var(--sf-tick)" strokeWidth="0.7" strokeLinecap="round" />
          <circle cx="99.5" cy="34.5" r="1.2" fill="var(--sf-dot)" />
        </svg>
      </span>

      {sheetsPresent && displaySheets.length > 0 ? (
        <span className="sf-layer sf-sheets" data-closing={!hasItems ? "true" : undefined}>
          <svg viewBox="0 0 120 96">
            <defs>
              <filter id={`${uid}-ms1`} x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="1.4" stdDeviation="1.4" floodColor="var(--sf-sheet-shadow)" />
              </filter>
            </defs>
            {displaySheets.map(({ item, slot }) => renderMiniSheet(item, slot, uid))}
          </svg>
        </span>
      ) : null}

      <span className="sf-glass-pane">
        <span className="sf-glass-sheen" />
        <span className="sf-glass-lip" />
      </span>

      {badgePresent && displayBadge ? (
        <span className="sf-badge" data-testid="saved-folder-count" data-closing={!(showBadge && hasItems) ? "true" : undefined}>
          <LiquidTime text={displayBadge} running={false} done={false} />
        </span>
      ) : null}
    </span>
  );
}

export function SavedFolderButton({
  lang,
  hidden = false,
}: {
  lang: "fr" | "en";
  hidden?: boolean;
}): JSX.Element {
  const items = useSavedCreations();
  return (
    <button
      type="button"
      className="sf-home-btn"
      data-testid="home-saved-folder"
      data-creations-target={hidden ? "hidden" : "active"}
      data-hidden={hidden ? "true" : undefined}
      inert={hidden ? true : undefined}
      aria-label={
        lang === "fr"
          ? `Ouvrir mes créations enregistrées (${items.length})`
          : `Open saved micro-apps (${items.length})`
      }
      onClick={(e) => openCreationsFolder(e.currentTarget.getBoundingClientRect())}
    >
      <SavedFolderIcon items={items} size={62} />
      <span className="sf-home-label" data-testid="home-saved-folder-label">
        {lang === "fr" ? "Créations" : "Saved"}
      </span>
    </button>
  );
}

export function DesktopCreationsIcon(): JSX.Element {
  const items = useSavedCreations();
  return (
    <span className="sf-desk-wrap" data-creations-target="active">
      <SavedFolderIcon items={items} size={48} compact />
    </span>
  );
}
