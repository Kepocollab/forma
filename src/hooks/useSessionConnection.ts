import { useState } from "react";
import { DEFAULT_LIVE_STATUS, clearLiveKey, configureLiveKey, type LiveKeyConfig } from "@/engine/liveClient";
import type { LiveStatus } from "@/engine/types";

type Notice = (message: string) => void;

/** A verification in one workspace must not replace a more recent account choice. */
export function useSessionConnection(notify: Notice, connected: () => void, resetError: () => void) {
  const [liveStatus, setLiveStatus] = useState<LiveStatus>(DEFAULT_LIVE_STATUS);
  async function connectLiveKey(config: LiveKeyConfig, lang = "en"): Promise<void> {
    const status = await configureLiveKey(config);
    setLiveStatus(status);
    resetError();
    connected();
    notify(lang === "fr" ? "Clé prête pour cette session" : "Key ready for this session");
  }
  async function disconnectLiveKey(lang = "en"): Promise<void> {
    const status = await clearLiveKey();
    setLiveStatus(status);
    resetError();
    notify(lang === "fr" ? "Clé retirée" : "Personal key removed");
  }
  function onVerified(status: LiveStatus) {
    setLiveStatus(current => current === liveStatus ? status : current);
  }
  return { liveStatus, setLiveStatus, connection: {connectLiveKey, disconnectLiveKey, onVerified} };
}
