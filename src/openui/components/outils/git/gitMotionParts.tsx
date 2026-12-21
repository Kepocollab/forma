/* Shared GPU presence, roving-host, and real-error helpers for Git & GitHub tools. */
import { useState, type JSX, type ReactNode } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import type { RovingHighlight } from "@/hooks/useRovingHighlight";

export function rovingHostProps(r: RovingHighlight) {
  return {
    ref: r.containerRef,
    onPointerMove: r.onPointerMove,
    onPointerLeave: r.onPointerLeave,
    onFocusCapture: r.onFocusCapture,
    onBlurCapture: r.onBlurCapture,
  };
}

/** Smooth horizontal pure-GPU reveal/exit slot using usePanelPresence (zero grid-template-columns reflow). */
export function PresenceSlotX({
  open,
  className = "",
  delay = 220,
  children,
}: {
  readonly open: boolean;
  readonly className?: string;
  readonly delay?: number;
  readonly children: ReactNode;
}): JSX.Element | null {
  const present = usePanelPresence(open, delay);
  if (!present) return null;
  return (
    <span
      className={`gt-slot-x${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}
      data-closing={!open ? "true" : undefined}
      aria-hidden={!open || undefined}
      inert={!open || undefined}
    >
      <span>{children}</span>
    </span>
  );
}

/** Smooth vertical CSS Grid 0fr <-> 1fr reveal/exit block using usePanelPresence (zero hard unmount). */
export function PresenceBlock({
  open,
  className = "",
  innerClassName = "",
  delay = 220,
  children,
}: {
  readonly open: boolean;
  readonly className?: string;
  readonly innerClassName?: string;
  readonly delay?: number;
  readonly children: ReactNode;
}): JSX.Element {
  const present = usePanelPresence(open, delay);
  return (
    <div
      className={`forma-liquid-expand${className ? ` ${className}` : ""}`}
      data-open={open ? "true" : "false"}
      data-closing={!open && present ? "true" : undefined}
      aria-hidden={!open || undefined}
      inert={!open || undefined}
    >
      <div className={`forma-liquid-inner${innerClassName ? ` ${innerClassName}` : ""}`}>
        {present ? children : null}
      </div>
    </div>
  );
}

/** Shows a calm inline error notice ONLY when a real network/bridge error occurred (Veto #10). */
export function GitErrorNotice({ error }: { readonly error: string | null }): JSX.Element {
  const [shown, setShown] = useState(error ?? "");
  if (error && error !== shown) setShown(error);
  return (
    <PresenceBlock open={Boolean(error)} innerClassName="gt-err-pad">
      <div className="gt-err-note" role="alert">{error ?? shown}</div>
    </PresenceBlock>
  );
}
