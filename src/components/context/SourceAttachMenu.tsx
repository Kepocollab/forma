import { CalendarDays, FileText, FileUp, Plus } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { Popup } from "../studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import type { ContextLang } from "@/context/types";
import { getSourceCopy } from "./contextLabels";
import { PasteExcerptModal, type PasteExcerptModalProps } from "./PasteExcerptModal";

export { PasteExcerptModal };
export type { PasteExcerptModalProps };

export interface MentionWorkspaceItem {
  id: string;
  title: string;
  updatedAt?: number | string;
  revision?: number;
}

export interface SourceAttachButtonProps {
  lang: ContextLang;
  isHome?: boolean;
  disabled?: boolean;
  onAddFiles: (files: FileList) => void;
  onOpenPasteModal: () => void;
  onOpenWorkspaceMention: () => void;
  onTrySampleBrief?: () => void;
}

export function SourceAttachButton({
  lang,
  isHome = false,
  disabled = false,
  onAddFiles,
  onTrySampleBrief,
}: SourceAttachButtonProps) {
  const copy = getSourceCopy(lang);
  const fr = lang === "fr";
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const icsRef = useRef<HTMLInputElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const roving = useRovingHighlight(".fs-item");

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const files = event.target.files;
    if (files && files.length > 0) onAddFiles(files);
    event.target.value = "";
  }

  return (
    <div className="relative shrink-0">
      <input
        ref={fileRef}
        data-testid="source-file-input"
        type="file"
        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.pptx,.odt,.csv,.tsv,.txt,.md,.json,.yaml,.yml,.xml,.html,.htm,.eml,.ics,.ical,.vcs,.ts,.tsx,.js,.jsx,.mjs,.py,.rs,.go,.java,.c,.cpp,.h,.css,.scss,.sql,.sh,.toml,.ini,.env,.log"
        multiple
        onChange={handleFileChange}
        className="sr-only"
        tabIndex={-1}
      />
      <input
        ref={icsRef}
        data-testid="source-ics-input"
        type="file"
        accept=".ics,.ical,.vcs,.pdf,.doc,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,text/calendar"
        multiple
        onChange={handleFileChange}
        className="sr-only"
        tabIndex={-1}
      />
      <button
        ref={buttonRef}
        type="button"
        data-testid="source-attach-btn"
        aria-label={copy.attachAria}
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="fc-attach-btn forma-press"
      >
        <Plus size={16} strokeWidth={2} aria-hidden="true" />
      </button>

      <Popup anchor={buttonRef} close={() => setOpen(false)} label={copy.attachAria} align="start" open={open} kind="menu" testId="source-attach-menu">
        <div ref={roving.containerRef} className="fc-attach-menu-list relative forma-roving-host" data-native-hit onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
          <RovingPill style={roving.pillStyle} />
                <button
                  type="button"
                  role="menuitem"
                  data-testid="source-attach-file"
                  onClick={() => { setOpen(false); fileRef.current?.click(); }}
                  className="fs-item forma-press"
                >
                  <FileUp size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{copy.addFile}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="source-attach-ics"
                  onClick={() => { setOpen(false); icsRef.current?.click(); }}
                  className="fs-item forma-press"
                >
                  <CalendarDays size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{fr ? "Importer un calendrier" : "Import a calendar"}</span>
                </button>
                {isHome && onTrySampleBrief ? (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="source-attach-sample"
                    onClick={() => { setOpen(false); onTrySampleBrief(); }}
                    className="fs-item forma-press"
                  >
                    <FileText size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>{copy.trySampleBrief}</span>
                  </button>
                ) : null}
        </div>
      </Popup>
    </div>
  );
}

export { WorkspaceMentionMenu } from "./WorkspaceMentionChooser";
export type { WorkspaceMentionMenuProps } from "./WorkspaceMentionChooser";
