import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { useFormaHost } from "@/openui/hostContext";
import type { FieldAnchor, FieldDesk, FieldOwner, FieldView } from "./fieldDesk";

export const FieldContext = createContext<FieldDesk | null>(null);
export const FieldOwnerContext = createContext<FieldOwner | null>(null);

/** Read a pending edit only when mounting the exact editor. No per-keystroke subscription. */
export function useReturningField() {
  const desk = useContext(FieldContext);
  const owner = useContext(FieldOwnerContext);
  const host = useFormaHost();
  const id = host && !host.readOnly ? host.workspaceId : undefined;
  return {
    peerChanged: owner?.id===id && !!owner?.peerChanged,
    read: (anchor: FieldAnchor) => owner && owner.id === id ? desk?.resume(owner, anchor) : undefined,
    discard: (anchor: FieldAnchor) => { if (id) desk?.discard(id, anchor); },
  };
}

export function peerWarning(fr:boolean) {
  return fr ? "Espace modifié dans un autre onglet. Copie ta saisie, puis annule pour voir sa version."
    : "Changed in another tab. Copy your draft, then cancel to see that version.";
}

type FieldNode = HTMLInputElement | HTMLTextAreaElement;
type Claim = Pick<FieldView, "address" | "place" | "name" | "put" | "accept" | "draft" | "baseline" | "measurement">;

/** Bind the focused input, not its containing row or the text on a card's other side. */
export function useWritingField(editable: boolean) {
  const desk = useContext(FieldContext);
  const host = useFormaHost();
  const owner = useContext(FieldOwnerContext);
  const id = editable && !host?.readOnly ? host?.workspaceId : undefined;
  const last = useRef<FieldView | null>(null);

  useLayoutEffect(() => () => {
    if (last.current) desk?.release(last.current);
    last.current = null;
  }, [desk, id]);

  return (node: FieldNode, entry: Claim) => {
    if (!desk || !id) return;
    const value = node.value;
    const field = {
      seat:node.closest("[data-pickup-row]")?.querySelector<HTMLElement>("[data-pickup-seat]"),
      ...entry, id, value, rail:node.form?.querySelector<HTMLElement>("[data-field-rail]"),
      // A controlled field's onChange runs one render before its draft catches up.
      draft: entry.draft && { ...entry.draft, values: entry.draft.values.map((v,i) => i===entry.draft!.index ? value : v) },
      current: () => node.isConnected && !node.closest("[inert],[hidden],[aria-hidden=true],.hidden") &&
        !node.matches(":disabled") && node.value === value && (!node.checkVisibility || node.checkVisibility({ visibilityProperty:true })),
      // Explicit insertion: finish updating this controlled field before onFocus
      // reads its value for the next edit. Never flush while typing/streaming.
      put:(next:string) => flushSync(() => entry.put(next)),
      focus: () => {
        node.focus({ preventScroll: true });
        node.scrollIntoView({ block: "nearest", inline: "nearest" });
      },
    };
    last.current = field;
    desk.claim(field,owner ?? undefined);
  };
}
