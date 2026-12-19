import { useEffect, useRef, useState, type MouseEventHandler, type ReactNode, type RefObject } from "react";
import { cancelOutilDraw, enqueueOutilDraw, type DrawState } from "@/openui/components/outils/cadre/traitDrawEngine";
import { prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import { WidgetActionBar } from "@/openui/components/outils/cadre/WidgetActionBar";

export interface RichSurfaceFrameProps {
  readonly drawKey: string;
  readonly restored: boolean;
  readonly streaming: boolean;
  readonly className: string;
  readonly cardRef: RefObject<HTMLDivElement | null>;
  readonly onContextMenu?: MouseEventHandler<HTMLDivElement>;
  readonly onInspectCode?: () => void;
  readonly onSave?: () => void;
  readonly expanded?: boolean;
  readonly onToggleExpand?: () => void;
  readonly onClose: () => void;
  readonly closing?: boolean;
  readonly closeLabel: string;
  readonly lang?: "fr" | "en";
  readonly children: ReactNode;
}

export function RichSurfaceFrame({
  drawKey, restored, streaming, className, cardRef, onContextMenu,
  onInspectCode, onSave, expanded = false, onToggleExpand, onClose, closing = false, closeLabel, lang = "en", children,
}: RichSurfaceFrameProps) {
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

  const inspectCode = onInspectCode ?? (() => {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("forma:openui-code", { detail: { toggle: true } }));
  });

  return (
    <div ref={frameRef} className="rich-draw-frame pointer-events-none relative" data-draw-state={drawState} data-closing={closing ? "true" : undefined}>
      <div ref={stageRef} className="outil-stage">
        <div
          ref={cardRef}
          data-sk=""
          className={`rich-draw-card ${className}`}
          onContextMenu={onContextMenu}
        >
          <WidgetActionBar
            variant="inset"
            lang={lang}
            expanded={expanded}
            closeLabel={closeLabel}
            onInspectCode={inspectCode}
            onSave={onSave}
            onToggleExpand={onToggleExpand}
            onClose={onClose}
          />
          {children}
        </div>
      </div>
    </div>
  );
}
