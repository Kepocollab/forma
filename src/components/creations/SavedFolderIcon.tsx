import { type CSSProperties, type JSX } from "react";

import "@/styles/savedCreations.css";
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

export function SavedFolderIcon({
  items,
  size = 56,
  compact = false,
  showBadge = true,
}: {
  items: readonly SavedCreation[];
  size?: number;
  compact?: boolean;
  showBadge?: boolean;
}): JSX.Element {
  const hasItems = items.length > 0;
  return (
    <span
      className={`sf-folder ${compact ? "is-compact" : ""}`}
      style={{ width: size, height: Math.round(size * 0.84) }}
      aria-hidden="true"
    >
      <svg className="sf-folder-back" viewBox="0 0 64 54" preserveAspectRatio="none">
        <path
          d="M4 12c0-3.3 2.7-6 6-6h14l4 5h26c3.3 0 6 2.7 6 6v31c0 3.3-2.7 6-6 6H10c-3.3 0-6-2.7-6-6V12Z"
          fill="var(--sf-back)"
          stroke="var(--sf-stroke)"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>

      {hasItems
        ? items.slice(0, 3).map((it, idx) => (
            <span
              key={it.id}
              className={`sf-sheet sf-sheet-${idx + 1}`}
              style={{ "--sf-ink": inkCssVar(it.ink) } as CSSProperties}
            >
              <i />
              <i />
              <i />
            </span>
          ))
        : null}

      <svg className="sf-folder-front" viewBox="0 0 64 54" preserveAspectRatio="none">
        <rect
          x="2"
          y="16"
          width="60"
          height="36"
          rx="7"
          fill="var(--sf-front)"
          stroke="var(--sf-stroke)"
          strokeWidth="1.4"
        />
        <path
          d="M9 21.5h46"
          fill="none"
          stroke="var(--sf-front-hi)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>

      {showBadge && hasItems ? (
        <span className="sf-badge" data-testid="saved-folder-count">
          {items.length > 99 ? "99+" : items.length}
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
          : `Open my saved creations (${items.length})`
      }
      onClick={(e) => openCreationsFolder(e.currentTarget.getBoundingClientRect())}
    >
      <SavedFolderIcon items={items} size={54} />
      <span className="sf-home-label">{lang === "fr" ? "Créations" : "Saved"}</span>
    </button>
  );
}

export function DesktopCreationsIcon(): JSX.Element {
  const items = useSavedCreations();
  return (
    <span className="sf-desk-wrap" data-creations-target="active">
      <SavedFolderIcon items={items} size={46} compact />
    </span>
  );
}
