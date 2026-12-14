import { useEffect, type RefObject } from "react";
import { DEFAULT_LIVE_STATUS, fetchLiveStatus } from "@/engine/liveClient";
import { clearShareHashFromUrl, decodeShareHash } from "@/engine/shareLink";
import { migrateLegacyRentWorkspace } from "@/engine/rentHorizonMigration";
import { createCustomWorkspaceId, readLocalWorkspaceMirror, type SavedWorkspace } from "@/engine/workspaceStore";
import type { EngineSource, LiveStatus, StreamMode } from "@/engine/types";
import { resolveBootMode, reloadingWorkspace } from "./autoLive";
import { isFrenchLanguageSelected } from "./sessionHelpers";
import type { RunRegistry } from "./runRegistry";
import type { useWorkspacePersistence } from "./useWorkspacePersistence";

interface BootOptions {
  registry: RunRegistry;
  userActedRef: RefObject<boolean>;
  selectedMode: RefObject<StreamMode | null>;
  toastTimerRef: RefObject<number | null>;
  restoreWorkspace: (workspace: SavedWorkspace, engine?: EngineSource) => void;
  persistNow: (workspace: SavedWorkspace) => void;
  loadInto: ReturnType<typeof useWorkspacePersistence>["loadInto"];
  notify: (message: string) => void;
  setShowHome: (show: boolean) => void;
  setLiveStatus: (status: LiveStatus) => void;
  setModeState: (mode: StreamMode) => void;
}

export function useSessionBoot({
  registry, userActedRef, selectedMode, toastTimerRef, restoreWorkspace, persistNow,
  loadInto, notify, setShowHome, setLiveStatus, setModeState,
}: BootOptions) {
  useEffect(() => {
    const controller = new AbortController(); const shareHash = typeof window !== "undefined" ? window.location.hash : ""; const hasShare = shareHash.includes("forma=");
    const statusPromise = fetchLiveStatus(controller.signal).catch(() => DEFAULT_LIVE_STATUS); // probe FIRST: /api/workspaces must never fire before statelessProxy is known
    const localFirst = reloadingWorkspace(readLocalWorkspaceMirror()); const restoredLocal = !hasShare && localFirst !== undefined && Boolean(localFirst.code || localFirst.run);
    if (restoredLocal) restoreWorkspace(localFirst, "local-fallback"); else if (!hasShare) setShowHome(true);
    if (hasShare) {
      userActedRef.current = true;
      const fr = isFrenchLanguageSelected();
      void statusPromise.then(() => (controller.signal.aborted ? null : decodeShareHash(shareHash))).then((res) => {
        if (!res || controller.signal.aborted) return;
        clearShareHashFromUrl(); if (!res.ok) { notify(fr ? "Ce lien de partage n’a pas pu s’ouvrir." : "This share link could not be opened."); setShowHome(true); return; }
        const shared: SavedWorkspace = migrateLegacyRentWorkspace({ id: createCustomWorkspaceId(), scenarioId: res.scenarioId, title: res.title, code: res.code, state: res.state ?? {}, status: "exploring", patchCount: 0, updatedAt: Date.now(), ...(res.note ? { note: res.note } : {}) });
        restoreWorkspace(shared, "local-fallback"); persistNow(shared); notify(fr ? `Espace partagé ouvert · ${res.title}` : `Opened shared workspace · ${res.title}`);
      });
    }
    void (async () => {
      const status = await statusPromise; if (controller.signal.aborted) return;
      setLiveStatus(status); if (resolveBootMode(status.available, selectedMode.current) === "live") setModeState("live");
      const loaded = await loadInto(controller.signal, { merge: true }); if (controller.signal.aborted) return;
      if (!userActedRef.current && restoredLocal && localFirst && loaded.source === "rust-sse") {
        const updated = loaded.workspaces.find(w => w.id === localFirst.id && w.updatedAt > localFirst.updatedAt);
        if (updated?.code) restoreWorkspace(updated, "rust-sse");
      }
    })();
    return () => { controller.abort(); registry.abortAll(); if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
