import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  makeExtraMediaId, parseMediaBoardState, resolveMediaEntries,
  type DeclaredMediaItem, type MediaBoardState, type ResolvedMediaEntry,
} from "./mediaModel";
import { ingestLocalMedia, readMediaAsset, readMediaPoster, storeMediaAsset } from "./mediaVault";

export function useMediaPosterUrls(workspaceId: string, entries: readonly ResolvedMediaEntry[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const keyList = entries
    .map((e) => (e.ref?.posterId || e.ref?.assetId ? `${e.id}:${e.ref.posterId ?? e.ref.assetId}` : ""))
    .filter(Boolean)
    .join("|");

  useEffect(() => {
    if (!workspaceId || !keyList) {
      setUrls({});
      return;
    }
    let alive = true;
    const activeUrls: string[] = [];
    void Promise.all(
      entries.map(async (entry) => {
        const ref = entry.ref;
        if (!ref) return null;
        const blob = ref.posterId
          ? await readMediaPoster(workspaceId, ref.posterId).catch(() => undefined)
          : ref.kind === "image"
            ? await readMediaAsset(workspaceId, ref.assetId).catch(() => undefined)
            : undefined;
        if (!blob || !alive) return null;
        const url = URL.createObjectURL(blob);
        activeUrls.push(url);
        return [entry.id, url] as const;
      }),
    ).then((pairs) => {
      if (!alive) {
        for (const u of activeUrls) URL.revokeObjectURL(u);
        return;
      }
      const next: Record<string, string> = {};
      for (const pair of pairs) if (pair) next[pair[0]] = pair[1];
      setUrls(next);
    });
    return () => {
      alive = false;
      for (const u of activeUrls) URL.revokeObjectURL(u);
    };
  }, [workspaceId, keyList]);

  return urls;
}

export function useMediaAssetUrl(workspaceId: string, assetId: string | undefined, enabled: boolean) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!enabled || !workspaceId || !assetId) {
      setUrl("");
      return;
    }
    let alive = true;
    let created = "";
    void readMediaAsset(workspaceId, assetId)
      .then((blob) => {
        if (!alive || !blob) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [workspaceId, assetId, enabled]);
  return url;
}

export function useMediaIngest(params: {
  workspaceId: string;
  locked: boolean;
  fr: boolean;
  rawValue: string;
  declared: readonly DeclaredMediaItem[];
  onCommit: (next: MediaBoardState) => void;
}) {
  const [busyCount, setBusyCount] = useState(0);
  const [error, setError] = useState("");
  const opsRef = useRef<Set<AbortController>>(new Set());
  const rawRef = useRef(params.rawValue);
  rawRef.current = params.rawValue;

  useLayoutEffect(() => () => {
    for (const ctrl of opsRef.current) ctrl.abort();
    opsRef.current.clear();
  }, [params.workspaceId]);

  async function ingestFiles(files: FileList | File[], targetItemId?: string) {
    if (params.locked) return;
    const list = Array.from(files);
    if (!list.length) return;
    setError("");
    let working = parseMediaBoardState(rawRef.current);
    const ctrl = new AbortController();
    opsRef.current.add(ctrl);
    setBusyCount((c) => c + 1);
    try {
      for (const file of list.slice(0, 8)) {
        if (ctrl.signal.aborted) break;
        const asset = await ingestLocalMedia(file, ctrl.signal);
        await storeMediaAsset(params.workspaceId, asset, ctrl.signal, () => !ctrl.signal.aborted);
        const fallback = params.fr ? "Média" : "Media";
        const cleanName = file.name.replace(/\.[^.]+$/, "").trim().slice(0, 64) || fallback;
        const currentEntries = resolveMediaEntries(params.declared, working);
        const existingIds = new Set(currentEntries.map((e) => e.id));
        const id = targetItemId && !targetItemId.includes(" ") ? targetItemId : makeExtraMediaId(cleanName, existingIds);
        const isNewExtra = !targetItemId && !params.declared.some((d) => d.id === id) && !working.extras.some((e) => e.id === id);
        working = {
          ...working,
          extras: isNewExtra ? [...working.extras, { id, title: cleanName, kind: asset.kind }] : working.extras,
          refs: {
            ...working.refs,
            [id]: {
              assetId: asset.assetId, posterId: asset.posterId, kind: asset.kind, mime: asset.mime,
              width: asset.width, height: asset.height,
              ...(asset.durationSec !== undefined ? { durationSec: asset.durationSec } : {}),
            },
          },
        };
        if (targetItemId) break;
      }
      params.onCommit(working);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(params.fr
          ? "Fichier ignoré (PNG, JPEG, WebP, MP4, WebM ou MOV local uniquement)."
          : "Unsupported file (choose local PNG, JPEG, WebP, MP4, WebM or MOV).");
      }
    } finally {
      opsRef.current.delete(ctrl);
      setBusyCount((c) => Math.max(0, c - 1));
    }
  }

  return { busy: busyCount > 0, error, ingestFiles };
}
