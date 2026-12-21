/* Lightweight desktop listeners for creation reopen and toast notifications. */
import { useEffect, useRef } from "react";
import type { FormaToastData } from "@/components/studio/FormaToast";
import { CREATION_SAVED_EVENT, OPEN_CREATION_EVENT, type SavedCreation } from "@/storage/savedCreations";

export interface DesktopCreationsListenerOptions {
  readonly fr: boolean;
  readonly onOpenCreation: (creation: SavedCreation) => void;
  readonly onToast: (toast: FormaToastData | null) => void;
}

interface NotifyDetail {
  message?: string;
  undoable?: boolean;
  durationMs?: number;
  onUndo?: () => void;
  modelId?: string;
}

let toastSeq = 0;
const nextToastId = (): number => Date.now() * 100 + (++toastSeq % 100);

export function useDesktopCreationsListeners(opts: DesktopCreationsListenerOptions): void {
  const cbRef = useRef(opts);
  cbRef.current = opts;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOpen = (e: Event) => {
      const creation = (e as CustomEvent<{ creation?: SavedCreation }>).detail?.creation;
      if (!creation) return;
      e.preventDefault();
      cbRef.current.onOpenCreation(creation);
    };
    const onSaved = (e: Event) => {
      const detail = (e as CustomEvent<{ item?: SavedCreation; updated?: boolean }>).detail;
      if (!detail?.item) return;
      e.preventDefault();
      const fr = cbRef.current.fr;
      const updated = Boolean(detail.updated);
      cbRef.current.onToast({
        id: nextToastId(),
        message: fr ? (updated ? "Création mise à jour" : "Enregistré dans Créations") : (updated ? "Saved widget updated" : "Saved"),
        durationMs: 3600,
      });
    };
    const onNotify = (e: Event) => {
      const detail = (e as CustomEvent<NotifyDetail>).detail;
      if (!detail?.message) return;
      const toast: FormaToastData = { id: nextToastId(), message: detail.message };
      if (detail.undoable !== undefined) toast.undoable = detail.undoable;
      if (detail.durationMs !== undefined) toast.durationMs = detail.durationMs;
      if (detail.onUndo) {
        const undo = detail.onUndo;
        toast.onUndo = () => { cbRef.current.onToast(null); undo(); };
      }
      if (detail.modelId) toast.modelId = detail.modelId;
      cbRef.current.onToast(toast);
    };
    window.addEventListener(OPEN_CREATION_EVENT, onOpen);
    window.addEventListener(CREATION_SAVED_EVENT, onSaved);
    window.addEventListener("forma:notify", onNotify);
    return () => {
      window.removeEventListener(OPEN_CREATION_EVENT, onOpen);
      window.removeEventListener(CREATION_SAVED_EVENT, onSaved);
      window.removeEventListener("forma:notify", onNotify);
    };
  }, []);
}
