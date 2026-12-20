import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEventHandler, type ReactNode, type RefObject } from "react";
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
  readonly codeOpen?: boolean;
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
  onInspectCode, codeOpen: codeOpenProp, onSave, expanded = false, onToggleExpand, onClose, closing = false, closeLabel, lang = "en", children,
}: RichSurfaceFrameProps) {
  const reactId = useId();
  const toolId = `rich-surface-${reactId}`;
  const [drawState, setDrawState] = useState<DrawState>(() => (restored || prefersReduced() ? "drawn" : "pending"));
  const [observedCodeOpen, setObservedCodeOpen] = useState<boolean>(
    () => typeof document !== "undefined" && document.documentElement.dataset.openuiCode === "true",
  );
  const codeOpen = codeOpenProp ?? observedCodeOpen;
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drawnKeyRef = useRef<string>(restored || prefersReduced() ? drawKey : "");

  useEffect(() => {
    if (typeof document === "undefined" || codeOpenProp !== undefined) return;
    const read = () => document.documentElement.dataset.openuiCode === "true";
    const sync = () => setObservedCodeOpen(read());
    sync();
    const mo = typeof MutationObserver === "function" ? new MutationObserver(sync) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-openui-code"] });
    const onCodeEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ open?: boolean; toggle?: boolean } | undefined>).detail;
      if (typeof detail?.open === "boolean") setObservedCodeOpen(detail.open);
      else if (detail?.toggle) setObservedCodeOpen((v) => !v);
      else sync();
    };
    window.addEventListener("forma:openui-code", onCodeEvent);
    return () => {
      mo?.disconnect();
      window.removeEventListener("forma:openui-code", onCodeEvent);
    };
  }, [codeOpenProp]);

  useLayoutEffect(() => {
    const btn = cardRef.current?.querySelector<HTMLButtonElement>('[data-testid="widget-action-code"]');
    if (!btn) return;
    btn.setAttribute("aria-pressed", codeOpen ? "true" : "false");
    if (codeOpen) btn.setAttribute("data-active", "true");
    else btn.removeAttribute("data-active");
  }, [cardRef, codeOpen, drawKey, onInspectCode]);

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
      toolId,
      frameEl,
      stageEl,
      objEl,
      perchEl: frameEl,
      force: true,
      onStateChange: (s) => setDrawState(s),
    });
    return () => cancelOutilDraw(toolId);
  }, [drawKey, restored, streaming, toolId]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!onContextMenu) return;
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      e.stopPropagation();
      const r = cardRef.current?.getBoundingClientRect();
      const clientX = r ? Math.round(r.left + Math.min(r.width / 2, 160)) : 120;
      const clientY = r ? Math.round(r.top + 36) : 120;
      cardRef.current?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY }));
    }
  };

  const inspectCode = onInspectCode ?? (() => {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("forma:openui-code", { detail: { toggle: true } }));
  });

  return (
    <div ref={frameRef} className="rich-draw-frame pointer-events-none relative" data-draw-state={drawState} data-closing={closing ? "true" : undefined}>
      <div ref={stageRef} className="outil-stage">
        <div
          ref={cardRef}
          tabIndex={-1}
          data-sk=""
          className={`rich-draw-card ${className}`}
          onContextMenu={onContextMenu}
          onKeyDown={onKeyDown}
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
