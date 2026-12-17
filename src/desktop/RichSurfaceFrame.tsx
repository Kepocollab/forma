import { useEffect, useRef, useState, type MouseEventHandler, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { cancelOutilDraw, enqueueOutilDraw, type DrawState } from "@/openui/components/outils/cadre/traitDrawEngine";
import { prefersReduced } from "@/openui/components/outils/cadre/outilKit";

export interface RichSurfaceFrameProps {
  readonly drawKey: string;
  readonly restored: boolean;
  readonly streaming: boolean;
  readonly className: string;
  readonly cardRef: RefObject<HTMLDivElement | null>;
  readonly onContextMenu?: MouseEventHandler<HTMLDivElement>;
  readonly onClose: () => void;
  readonly closing?: boolean;
  readonly closeLabel: string;
  readonly children: ReactNode;
}

export function RichSurfaceFrame({ drawKey, restored, streaming, className, cardRef, onContextMenu, onClose, closing = false, closeLabel, children }: RichSurfaceFrameProps) {
  const [drawState, setDrawState] = useState<DrawState>(() => (restored || prefersReduced() ? "drawn" : "pending"));
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drawnKeyRef = useRef<string>(restored || prefersReduced() ? drawKey : "");

  useEffect(() => {
    if (restored || prefersReduced()) { setDrawState("drawn"); drawnKeyRef.current = drawKey; return; }
    setDrawState("pending"); drawnKeyRef.current = "";
  }, [drawKey, restored]);

  useEffect(() => {
    if (restored || prefersReduced()) { setDrawState("drawn"); return; }
    if (streaming) return;
    if (drawnKeyRef.current === drawKey) return;
    const frameEl = frameRef.current, stageEl = stageRef.current, objEl = cardRef.current;
    if (!frameEl || !stageEl || !objEl) { setDrawState("drawn"); return; }
    drawnKeyRef.current = drawKey;
    enqueueOutilDraw({
      toolId: "rich-surface",
      frameEl,
      stageEl,
      objEl,
      perchEl: frameEl,
      force: true,
      onStateChange: (s) => setDrawState(s),
    });
    return () => cancelOutilDraw("rich-surface");
  }, [drawKey, restored, streaming]);

  return (
    <div ref={frameRef} className="rich-draw-frame pointer-events-none relative" data-draw-state={drawState} data-closing={closing ? "true" : undefined}>
      <div ref={stageRef} className="outil-stage">
        <div
          ref={cardRef}
          data-sk=""
          className={`rich-draw-card ${className}`}
          onContextMenu={onContextMenu}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="forma-press forma-focus-glow absolute right-3.5 top-3.5 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </button>
          {children}
        </div>
      </div>
    </div>
  );
}
