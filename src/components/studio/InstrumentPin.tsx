import { Pin } from "lucide-react";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFormaHost } from "@/openui/hostContext";
import type { ContextLang } from "@/context/types";
import { observePins, pinnedInstrument, takePinFocus, togglePinnedInstrument } from "./pinnedInstrument";

export function InstrumentPin(props: { id: string; label?: string; lang?: ContextLang; workspaceId?: string }) {
  const host = useFormaHost();
  const workspaceId = props.workspaceId ?? host?.workspaceId ?? "";
  const { id, label } = props;
  const button = useRef<HTMLButtonElement>(null);
  const [failed, setFailed] = useState(false);
  const pinned = useSyncExternalStore(observePins, () => pinnedInstrument(workspaceId) === id, () => false);
  const available = !!workspaceId && !!id && !host?.readOnly && host?.run?.status !== "running";
  const fr = props.lang ? props.lang === "fr" : typeof document !== "undefined" && document.documentElement.lang === "fr";

  useLayoutEffect(() => {
    if (!available || !workspaceId) return;
    const frame = requestAnimationFrame(() => {
      const current = button.current;
      if (!current) return;
      const intent=takePinFocus(workspaceId,id);
      if (!intent || !pinned && intent!=="next") return;
      const section = current.closest<HTMLElement>(".forma-tool-block");
      if (!section) return;
      if (intent==="next") {
        const next=section.querySelector<HTMLElement>('[data-board-list] [role="checkbox"][aria-checked="false"]:enabled')
          ?? section.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]:enabled') ?? current;
        next.focus({preventScroll:true});
        const box=next.getBoundingClientRect();
        if (box.bottom>window.innerHeight-98 || box.top<76) next.scrollIntoView({behavior:"instant",block:"center",inline:"nearest"});
        return;
      }
      const field = section.querySelector<HTMLElement>(
        "input[type=range]:enabled, [role=slider][tabindex='0'], .fm-object[aria-pressed=true]:enabled"
      );
      (field ?? current).focus({ preventScroll: true });
      section.scrollIntoView({ behavior: "instant", block: "start", inline: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [workspaceId, id, pinned, available]);

  // Reserve precisely the pin's future footprint. Letting it appear above
  // an active handle on the last chunk would move the work under the hand.
  if (!available) return workspaceId && id && !host?.readOnly && host?.run?.status === "running"
    ? <div className="fs-instrument-pin" aria-hidden="true"/> : null;
  const title = pinned
    ? fr ? "Détacher de l’accueil" : "Unpin from home"
    : fr ? "Épingler sur l’accueil" : "Pin to home";
  return <div className="fs-instrument-pin">
    {failed && <span role="alert">{fr ? "Épingle non enregistrée" : "Pin not saved"}</span>}
    <button ref={button} type="button" className="forma-press" data-testid="instrument-pin" data-pin-id={id}
      aria-label={label ? title + " : " + label : title} title={title} aria-pressed={pinned}
      onClick={event => {
        event.stopPropagation();
        setFailed(!togglePinnedInstrument(workspaceId, id));
      }}>
      <Pin size={15} strokeWidth={1.85} fill={pinned ? "currentColor" : "none"}/>
      <span>{pinned ? fr ? "Épinglé" : "Pinned" : fr ? "Épingler" : "Pin"}</span>
    </button>
  </div>;
}
