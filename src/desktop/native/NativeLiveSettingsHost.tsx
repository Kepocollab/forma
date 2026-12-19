/** Native overlay host for AI provider & model settings (lazy-loaded LiveConnectModal). */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type JSX } from "react";
import type { LiveConnectRequest } from "@/components/LiveConnectModal";
import { formatModelName } from "@/components/studio/FormaModelPicker";
import type { FormaToastData } from "@/components/studio/FormaToast";
import { usePanelPresence } from "@/components/studio/Popup";
import {
  clearLiveKey, configureLiveKey, DEFAULT_LIVE_STATUS, fetchLiveStatus, type LiveStatusInfo,
} from "@/engine/liveClient";
import { GATEWAY_DEFAULT_MODEL, withSelectedLiveModel } from "@/engine/liveShared";
import { DEFAULT_GATEWAY_MODELS } from "@/engine/providerCatalog";
import { readSavedLiveModel, saveLiveModelChoice } from "@/hooks/sessionHelpers";
import { OPEN_LIVE_SETTINGS_EVENT } from "../liveErrorNotice";
import { HIT_REGIONS_DIRTY_EVENT } from "./useNativeHitRegions";

const LazyLiveConnectModal = lazy(() => import("@/components/LiveConnectModal").then((m) => ({ default: m.LiveConnectModal })));

export interface NativeLiveSettingsHostProps {
  open: boolean;
  lang: "fr" | "en";
  onOpen: () => void;
  onClose: () => void;
  onToast?: (toast: FormaToastData) => void;
}

function resolveNativeStatus(next: LiveStatusInfo, explicit: boolean, savedModelRef: { current: string | null }): LiveStatusInfo {
  if (explicit && next.model) {
    savedModelRef.current = next.model;
    saveLiveModelChoice(next.model);
    return next;
  }
  const saved = readSavedLiveModel() ?? savedModelRef.current;
  if (saved && next.available && (next.models.includes(saved) || next.source === "browser")) {
    savedModelRef.current = saved;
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

export function NativeLiveSettingsHost({ open, lang, onOpen, onClose, onToast }: NativeLiveSettingsHostProps): JSX.Element | null {
  const [status, setStatus] = useState<LiveStatusInfo>(DEFAULT_LIVE_STATUS);
  const savedModelRef = useRef<string | null>(readSavedLiveModel());
  const present = usePanelPresence(open, 220);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const handleEvent = () => onOpen();
    window.addEventListener(OPEN_LIVE_SETTINGS_EVENT, handleEvent);
    return () => window.removeEventListener(OPEN_LIVE_SETTINGS_EVENT, handleEvent);
  }, [onOpen]);

  useEffect(() => {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(HIT_REGIONS_DIRTY_EVENT));
  }, [open, present]);

  useEffect(() => {
    if (!open) return undefined;
    const ac = new AbortController();
    void fetchLiveStatus(ac.signal).catch(() => DEFAULT_LIVE_STATUS).then((next) => {
      if (!ac.signal.aborted) setStatus(resolveNativeStatus(next, false, savedModelRef));
    });
    return () => ac.abort();
  }, [open]);

  const handleSelectModel = useCallback((nextModel: string) => {
    const clean = nextModel.trim();
    if (!clean) return;
    savedModelRef.current = clean;
    saveLiveModelChoice(clean);
    setStatus((prev) => withSelectedLiveModel(prev, clean));
    onToast?.({ id: Date.now(), message: formatModelName(clean), modelId: clean, durationMs: 2400 });
  }, [onToast]);

  const handleConnect = useCallback(async (request: LiveConnectRequest) => {
    const next = await configureLiveKey(request);
    setStatus(resolveNativeStatus(next, Boolean(request.model.trim()), savedModelRef));
    onToast?.({ id: Date.now(), message: lang === "fr" ? "Clé prête pour cette session" : "Key ready for this session", durationMs: 2800 });
  }, [lang, onToast]);

  const handleDisconnect = useCallback(() => {
    void clearLiveKey().then((next) => {
      setStatus(resolveNativeStatus(next, false, savedModelRef));
      onToast?.({ id: Date.now(), message: lang === "fr" ? "Clé retirée" : "Personal key removed", durationMs: 2800 });
    }).catch(() => undefined);
  }, [lang, onToast]);

  if (!present) return null;

  return (
    <div
      data-native-hit={open ? "" : undefined}
      data-testid="native-live-settings-host"
      data-closing={!open ? "true" : undefined}
      style={{ position: "fixed", inset: 0, zIndex: 260, pointerEvents: open ? "auto" : "none" }}
    >
      <Suspense fallback={null}>
        <LazyLiveConnectModal
          open={open} lang={lang} isLiveMode liveAvailable={status.available}
          connected={status.source === "browser" || status.source === "session"}
          onClose={onClose} onConnect={handleConnect} onDisconnect={handleDisconnect}
          defaultProvider={status.provider === "openai-compatible" ? "openai-compatible" : "openui-gateway"}
          defaultModel={status.available ? status.model : undefined}
          models={status.models.length > 0 ? status.models : DEFAULT_GATEWAY_MODELS}
          onSelectModel={handleSelectModel}
        />
      </Suspense>
    </div>
  );
}
