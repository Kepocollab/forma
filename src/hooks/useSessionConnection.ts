import { useRef, useState } from "react";
import { DEFAULT_LIVE_STATUS, clearLiveKey, configureLiveKey, type LiveKeyConfig } from "@/engine/liveClient";
import { GATEWAY_DEFAULT_MODEL, withSelectedLiveModel } from "@/engine/liveShared";
import type { LiveStatus } from "@/engine/types";
import { readSavedLiveModel, saveLiveModelChoice } from "./sessionHelpers";
import { formatModelName } from "@/components/studio/FormaModelPicker";

type Notice = (message: string) => void;

/** A verification in one workspace must not replace a more recent account choice. */
export function useSessionConnection(notify: Notice, connected: () => void, resetError: () => void) {
  const [liveStatus, setLiveStatus] = useState<LiveStatus>(DEFAULT_LIVE_STATUS);
  const liveStatusRef = useRef<LiveStatus>(liveStatus);
  liveStatusRef.current = liveStatus;
  const savedModelRef = useRef<string | null>(readSavedLiveModel());

  function resolveStatus(next: LiveStatus, explicit: boolean): LiveStatus {
    if (explicit && next.model) {
      savedModelRef.current = next.model;
      saveLiveModelChoice(next.model);
      return next;
    }
    const saved = savedModelRef.current;
    if (saved && next.available && (next.models.includes(saved) || next.source === "browser")) {
      return withSelectedLiveModel(next, saved);
    }
    if (saved && next.available && next.model && !next.models.includes(saved) && next.source !== "browser") {
      savedModelRef.current = next.model;
      saveLiveModelChoice(next.model);
      return next;
    }
    if (!saved && next.available && next.provider === "openui-gateway" && next.models.includes(GATEWAY_DEFAULT_MODEL)) {
      return withSelectedLiveModel(next, GATEWAY_DEFAULT_MODEL);
    }
    return next;
  }

  function applyLiveStatus(next: LiveStatus): void {
    setLiveStatus(resolveStatus(next, false));
  }

  function selectLiveModel(nextModel: string): void {
    const clean = nextModel.trim();
    if (!clean) return;
    savedModelRef.current = clean;
    saveLiveModelChoice(clean);
    setLiveStatus((prev) => withSelectedLiveModel(prev, clean));
    const label = formatModelName(clean);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("forma:notify", { detail: { message: label, modelId: clean } }));
    } else {
      notify(label);
    }
  }

  async function connectLiveKey(config: LiveKeyConfig, lang = "en"): Promise<void> {
    const status = await configureLiveKey(config);
    setLiveStatus(resolveStatus(status, Boolean(config.model?.trim())));
    resetError();
    connected();
    notify(lang === "fr" ? "Clé prête pour cette session" : "Key ready for this session");
  }

  async function disconnectLiveKey(lang = "en"): Promise<void> {
    const status = await clearLiveKey();
    setLiveStatus(resolveStatus(status, false));
    resetError();
    notify(lang === "fr" ? "Clé retirée" : "Personal key removed");
  }

  function onVerified(status: LiveStatus) {
    setLiveStatus((current) => (current === liveStatus ? resolveStatus(status, false) : current));
  }

  return {
    liveStatus,
    liveStatusRef,
    applyLiveStatus,
    selectLiveModel,
    connection: { connectLiveKey, disconnectLiveKey, onVerified },
  };
}
