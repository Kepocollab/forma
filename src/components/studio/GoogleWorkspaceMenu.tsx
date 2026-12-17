import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ContextLang } from "@/context/types";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/googleMenu.css";
import { GmailIcon, GoogleCalendarIcon, GoogleDriveIcon } from "./GoogleBrandIcons";
import { Popup } from "./Popup";
import { ConnectCard } from "./ConnectCard";
import { useLinks } from "@/connectors/demo/links";

export interface GoogleWorkspaceMenuProps {
  lang?: ContextLang;
  onAddFiles?: (files: FileList) => void;
  onPasteTextAsSource?: (text: string, meta?: { title?: string; author?: string }) => void | boolean;
  onOpenPasteModal?: () => void;
  onOpenCalendar?: () => void;
  onBeforeOpen?: () => void;
}

const GOOGLE_TOOLS = [
  { id: "gmail", label: "Gmail", Icon: GmailIcon },
  { id: "drive", label: "Google Drive", Icon: GoogleDriveIcon },
  { id: "calendar", label: "Google Calendar", Icon: GoogleCalendarIcon },
] as const;

export function GoogleWorkspaceMenu({ onBeforeOpen, lang = "fr" }: GoogleWorkspaceMenuProps) {
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState<(typeof GOOGLE_TOOLS)[number] | null>(null);
  const links = useLinks();
  const fr = lang !== "en";
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const roving = useRovingHighlight(".fs-item");
  const { clear: clearRoving } = roving;

  useLayoutEffect(() => {
    if (!open) clearRoving();
  }, [open, clearRoving]);

  const toggle = () => {
    if (!open) onBeforeOpen?.();
    setOpen((prev) => !prev);
  };

  return (
    <div className="gw-menu-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="gw-trigger forma-press forma-focus-glow"
        data-testid="google-workspace-trigger"
        aria-label="Google Workspace"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggle}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            onBeforeOpen?.();
            setOpen(true);
          }
        }}
      >
        <span className="gw-cluster" aria-hidden="true">
          <GoogleDriveIcon size={17} className="gw-icon-drive" />
          <GmailIcon size={20} className="gw-icon-gmail" />
          <GoogleCalendarIcon size={17} className="gw-icon-calendar" />
        </span>
      </button>

      <Popup
        open={open}
        anchor={triggerRef}
        close={() => setOpen(false)}
        align="end"
        kind="menu"
        label="Google Workspace"
        id={menuId}
        testId="google-workspace-popover"
      >
        <div
          className="fs-menu forma-roving-host gw-menu-list"
          role="menu"
          aria-label="Google Workspace"
          ref={roving.containerRef}
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
        >
          <RovingPill style={roving.pillStyle} />
          <div className="fs-menu-page">
            {GOOGLE_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                role="menuitem"
                className="fs-item gw-item forma-press text-[14px]"
                data-testid={`google-workspace-${tool.id}`}
                onClick={() => { setOpen(false); setCard(tool); }}
              >
                <span className="gw-item-icon"><tool.Icon size={20} /></span>
                <span>{tool.label}</span>
                <span className="cc-item-sub" data-on={links.has(tool.id) ? "" : undefined}>
                  {links.has(tool.id) ? (fr ? "Connecté" : "Connected") : (fr ? "Connecter" : "Connect")}
                </span>
              </button>
            ))}
          </div>
        </div>
      </Popup>
      {card && <ConnectCard key={card.id} id={card.id} Icon={card.Icon} lang={fr ? "fr" : "en"} anchor={triggerRef} onClose={() => setCard(null)} />}
    </div>
  );
}
