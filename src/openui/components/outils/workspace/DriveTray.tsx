/* 02 · DriveTray — bac à 4 feuilles miniatures persistantes, vrai FLIP pur GPU 120 Hz. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import "@/styles/outils-workspace.css";
import { GoogleDriveIcon } from "@/components/studio/GoogleBrandIcons";
import { usePanelPresence } from "@/components/studio/Popup";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { openExternalUrl } from "@/engine/externalUrl";
import { fetchGoogleDrive, subscribeGoogleScope } from "@/engine/googleBridgeClient";
import { OutilFrame } from "../cadre/OutilFrame";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { EASE, emitOutilToast, prefersReduced } from "../cadre/outilKit";
import { DriveCopyGlyph, DriveSkeleton, SheetArt, useDriveCopyId } from "./workspaceDriveArt";
import {
  buildDriveDocs, formatDriveCopy, mapLiveDriveFiles, parseWorkspaceJson,
  type DriveDocItem, type DrivePersistedState, type WorkspaceLang,
} from "./workspaceLogic";

const schema = z.object({
  query: z.string().default(""),
  focusFirst: z.boolean().default(false),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const DriveTray = defineComponent({
  name: "DriveTray",
  description:
    'Interactive Google Drive desk tray with 4 fanned document miniature previews and smooth GPU FLIP focus. Pass query, focusFirst (boolean), $state bound to "", and lang ("fr" | "en").',
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state), host = useFormaHost();
    const lang: WorkspaceLang = props.lang ?? host?.lang ?? "en", fr = lang === "fr";
    const query = props.query ?? "";
    const [liveOn, setLiveOn] = useState(false);
    const [liveDocs, setLiveDocs] = useState<readonly DriveDocItem[] | null>(null);
    const [liveTick, setLiveTick] = useState(0);
    const { copiedId, markCopied } = useDriveCopyId(1200);

    useEffect(() => subscribeGoogleScope("drive", (on) => { setLiveOn(on); setLiveTick((n) => n + 1); }), []);
    useEffect(() => {
      if (!liveOn) { setLiveDocs(null); return; }
      setLiveDocs(null);
      let alive = true; const ac = new AbortController();
      void fetchGoogleDrive(query, ac.signal)
        .then((res) => { if (alive && !ac.signal.aborted) setLiveDocs(res ? mapLiveDriveFiles(res.files, lang) : []); })
        .catch(() => { if (alive && !ac.signal.aborted) setLiveDocs([]); });
      return () => { alive = false; ac.abort(); };
    }, [liveOn, query, lang, liveTick]);

    const demoDocs = useMemo(() => buildDriveDocs(query, lang), [query, lang]);
    const isLoading = liveOn && liveDocs === null;
    const docs = liveOn ? (liveDocs ?? []) : demoDocs;
    const isEmpty = !isLoading && docs.length === 0;
    const loadingPresent = usePanelPresence(isLoading, 180);
    const emptyPresent = usePanelPresence(isEmpty, 180);
    const seedKey = `${query}::${props.focusFirst ? "1" : "0"}`;
    const [focusId, setFocusId] = useState<string | null>(() => {
      if (props.focusFirst && docs[0]) return docs[0].id;
      if (query.trim()) return null;
      const fromField = parseWorkspaceJson<DrivePersistedState>(typeof field.value === "string" ? field.value : undefined);
      const fromDisk = loadLastToolState<DrivePersistedState>("drive");
      const saved = fromField?.focusId ?? fromDisk?.focusId ?? null;
      return saved && docs.some((d) => d.id === saved) ? saved : null;
    });
    const focusRef = useRef(focusId); focusRef.current = focusId;
    const lastSeedRef = useRef(seedKey);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const sheetRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const flipRef = useRef<{ id: string; rect: DOMRect } | null>(null);

    const commitFocus = useCallback((nextId: string | null) => {
      const targetId = nextId ?? focusRef.current;
      const node = targetId ? sheetRefs.current[targetId] : null;
      if (node && !prefersReduced()) {
        node.getAnimations?.().forEach((a) => a.cancel());
        flipRef.current = { id: targetId!, rect: node.getBoundingClientRect() };
      } else {
        flipRef.current = null;
      }
      focusRef.current = nextId;
      setFocusId(nextId);
      const payload: DrivePersistedState = { focusId: nextId };
      field.setValue(JSON.stringify(payload));
      saveLastToolState("drive", payload);
    }, [field]);

    useEffect(() => {
      if (seedKey === lastSeedRef.current) return;
      lastSeedRef.current = seedKey;
      commitFocus(props.focusFirst && docs[0] ? docs[0].id : null);
    }, [seedKey, props.focusFirst, docs, commitFocus]);

    useLayoutEffect(() => {
      const pending = flipRef.current;
      flipRef.current = null;
      if (!pending || prefersReduced()) return;
      const el = sheetRefs.current[pending.id];
      if (!el || typeof el.animate !== "function") return;
      el.style.transition = "none";
      const after = el.getBoundingClientRect();
      const computedTf = getComputedStyle(el).transform;
      const targetTf = computedTf === "none" ? "" : computedTf;
      const dx = pending.rect.left + pending.rect.width / 2 - (after.left + after.width / 2);
      const dy = pending.rect.top + pending.rect.height / 2 - (after.top + after.height / 2);
      const sx = pending.rect.width / Math.max(1, after.width);
      const sy = pending.rect.height / Math.max(1, after.height);
      const animObj = el.animate(
        [
          { transform: `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0) scale(${sx.toFixed(3)},${sy.toFixed(3)}) ${targetTf}` },
          { transform: targetTf || "none" },
        ],
        { duration: 360, easing: EASE.settle },
      );
      const restore = () => { if (el.isConnected) el.style.transition = ""; };
      animObj.onfinish = restore;
      animObj.oncancel = restore;
    }, [focusId]);

    useEffect(() => {
      if (!focusId || typeof window === "undefined") return;
      const onDown = (e: PointerEvent) => {
        if (!stageRef.current?.contains(e.target as Node | null)) commitFocus(null);
      };
      const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") commitFocus(null); };
      window.addEventListener("pointerdown", onDown, true);
      window.addEventListener("keydown", onKey, true);
      return () => {
        window.removeEventListener("pointerdown", onDown, true);
        window.removeEventListener("keydown", onKey, true);
      };
    }, [focusId, commitFocus]);

    const focusedDoc = docs.find((d) => d.id === focusId);
    const countCopy = isLoading || focusedDoc
      ? ""
      : query.trim()
        ? `“${query.trim()}”`
        : (fr ? `${docs.length} récents` : `${docs.length} recent`);
    const lastCountRef = useRef(countCopy);
    if (countCopy) lastCountRef.current = countCopy;
    const countPresent = usePanelPresence(Boolean(countCopy), 170);
    const collapsed = isLoading
      ? (fr ? "Chargement…" : "Loading…")
      : (focusedDoc?.shortTitle ?? (fr ? `${docs.length} fichiers` : `${docs.length} files`));

    return (
      <OutilFrame toolId="drive" title="Google Drive" ink="prussian" selectedText={formatDriveCopy(focusedDoc ?? docs[0])} collapsedLabel={collapsed}>
        <div ref={stageRef} {...(bindSource ? bindSource() : {})} className="obj ws-drv-stage" data-testid="outil-drive-tray" data-sk-nocontour="true">
          <div className="ws-drv-viewport">
            <div className="ws-drv-sheets" data-focus={focusId ? "true" : "false"} data-loading={isLoading ? "true" : "false"}>
              {docs.map((doc, idx) => {
                const active = doc.id === focusId;
                const copied = copiedId === doc.id;
                return (
                  <div
                    key={doc.id}
                    ref={(el) => { sheetRefs.current[doc.id] = el; }}
                    role="button"
                    tabIndex={0}
                    className="ws-drv-sheet"
                    data-idx={String(idx)}
                    data-id={doc.id}
                    data-active={active ? "true" : "false"}
                    aria-hidden={focusId && !active ? true : undefined}
                    inert={Boolean(focusId && !active)}
                    data-no-drag="true"
                    data-sk="struct"
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("button")) return;
                      e.stopPropagation();
                      commitFocus(active ? null : doc.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); commitFocus(active ? null : doc.id); }
                    }}
                  >
                    <div className="ws-pg-bar" style={{ background: doc.accent }} />
                    <div className="ws-pg-kicker" style={{ color: doc.accent }}>{doc.kicker}</div>
                    <div className="ws-pg-h1">{doc.shortTitle}</div>
                    <div className="ws-pg-desc-wrap">
                      <div className="ws-pg-desc-clip">
                        <div className="ws-pg-desc">{doc.text}</div>
                      </div>
                    </div>
                    <SheetArt doc={doc} fr={fr} />
                    <div className="ws-pg-acts">
                      <button
                        type="button"
                        className="ws-mini-pill done"
                        tabIndex={focusId && !active ? -1 : 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (doc.url) void openExternalUrl(doc.url);
                          emitOutilToast(fr ? `Ouverture · ${doc.shortTitle}` : `Opening · ${doc.shortTitle}`);
                        }}
                      >
                        {fr ? "Ouvrir ↗" : "Open ↗"}
                      </button>
                      <button
                        type="button"
                        className="ws-mini-pill ws-drv-link-btn"
                        data-copied={copied ? "true" : undefined}
                        aria-label={copied ? (fr ? "Lien copié" : "Link copied") : (fr ? "Copier le lien" : "Copy link")}
                        tabIndex={focusId && !active ? -1 : 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (doc.url) void navigator.clipboard?.writeText(doc.url).catch(() => {});
                          markCopied(doc.id);
                          emitOutilToast(fr ? `Lien copié · ${doc.shortTitle}` : `Link copied · ${doc.shortTitle}`);
                        }}
                      >
                        <DriveCopyGlyph />
                        <span>{fr ? "Lien" : "Link"}</span>
                      </button>
                    </div>
                    <div className="ws-pg-foot"><span>{doc.sub}</span></div>
                  </div>
                );
              })}
            </div>
            {loadingPresent ? <DriveSkeleton closing={!isLoading} label={fr ? "Chargement…" : "Loading…"} /> : null}
            {emptyPresent ? (
              <div className="ws-drv-empty ws-presence-pop" data-closing={!isEmpty ? "true" : undefined} role="status">
                <GoogleDriveIcon size={26} />
                <strong>{fr ? "Aucun fichier" : "No files"}</strong>
              </div>
            ) : null}
          </div>
          <div className="ws-drv-tray" data-sk="contour">
            <div className="ws-drv-brand">
              <GoogleDriveIcon size={20} />
              <span className="ws-drv-label">{focusedDoc ? focusedDoc.shortTitle : "Google Drive"}</span>
            </div>
            {countPresent ? (
              <span className="ws-drv-count num ws-presence-pop" data-closing={!countCopy ? "true" : undefined}>
                <LiquidValue text={countCopy || lastCountRef.current} />
              </span>
            ) : null}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
