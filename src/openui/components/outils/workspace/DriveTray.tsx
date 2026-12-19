/* 02 · DriveTray — bac à 4 feuilles miniatures persistantes, vrai FLIP pur GPU 120 Hz. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import "@/styles/outils-workspace.css";
import { GoogleDriveIcon } from "@/components/studio/GoogleBrandIcons";
import { useFormaHost } from "@/openui/hostContext";
import { openExternalUrl } from "@/engine/externalUrl";
import { fetchGoogleDrive, subscribeGoogleScope } from "@/engine/googleBridgeClient";
import { OutilFrame } from "../cadre/OutilFrame";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { EASE, emitOutilToast, prefersReduced } from "../cadre/outilKit";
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

function SheetArt({ doc, fr }: { readonly doc: DriveDocItem; readonly fr: boolean }) {
  if (doc.kind === "sheet") {
    const cells = doc.url
      ? ["A1", "B1", "C1", "—", "—", "✓"]
      : fr
        ? ["Rev.", "2 684 €", "+400 €", "Loyer", "1 010 €", "2027"]
        : ["Rev.", "$2,684", "+$400", "Rent", "$1,010", "2027"];
    return (
      <div className="ws-pg-viz">
        <div className="ws-pg-grid">
          {cells.map((label, i) => (
            <span key={i} className={`ws-pg-cell${i === 2 || i === 5 ? " hi" : ""}`}>{label}</span>
          ))}
        </div>
        <div className="ws-pg-bars" aria-hidden="true">
          <i style={{ height: "44%" }} /><i style={{ height: "62%" }} /><i style={{ height: "78%" }} /><i style={{ height: "96%" }} />
        </div>
      </div>
    );
  }
  if (doc.kind === "pdf") {
    return (
      <div className="ws-pg-viz">
        <div className="ws-pg-lines" aria-hidden="true">
          <span style={{ width: "92%" }} /><span style={{ width: "84%" }} /><span style={{ width: "70%" }} />
        </div>
        <div className="ws-pg-pdf-row">
          <svg viewBox="0 0 80 22" width="64" height="18" aria-hidden="true">
            <path d="M4 16 Q16 4 28 14 T52 10 T76 15" fill="none" stroke={doc.accent} strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span className="ws-pg-pdf-tag" style={{ color: doc.accent }}>PDF</span>
        </div>
      </div>
    );
  }
  if (doc.kind === "folder") {
    return (
      <div className="ws-pg-viz">
        <div className="ws-pg-banner" style={{ background: `color-mix(in srgb, ${doc.accent} 13%, var(--ws-paper-2))` }}>
          <div className="ws-pg-banner-t" style={{ color: doc.accent }}>{doc.folder}</div>
          <div className="ws-pg-banner-bar" style={{ background: doc.accent }} />
        </div>
        <div className="ws-pg-lines" aria-hidden="true">
          <span style={{ width: "82%" }} /><span style={{ width: "58%" }} />
        </div>
      </div>
    );
  }
  return (
    <div className="ws-pg-viz">
      <div className="ws-pg-lines" aria-hidden="true">
        <span style={{ width: "88%", background: `color-mix(in srgb, ${doc.accent} 26%, transparent)` }} />
        <span style={{ width: "76%" }} /><span style={{ width: "90%" }} /><span style={{ width: "62%" }} />
      </div>
    </div>
  );
}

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
    useEffect(() => subscribeGoogleScope("drive", (on) => { setLiveOn(on); setLiveTick((n) => n + 1); }), []);
    useEffect(() => {
      if (!liveOn) { setLiveDocs(null); return; }
      let alive = true; const ac = new AbortController();
      void fetchGoogleDrive(query, ac.signal).then((res) => {
        if (alive && !ac.signal.aborted) setLiveDocs(res ? mapLiveDriveFiles(res.files, lang) : []);
      });
      return () => { alive = false; ac.abort(); };
    }, [liveOn, query, lang, liveTick]);
    const demoDocs = useMemo(() => buildDriveDocs(query, lang), [query, lang]);
    const docs = liveOn ? (liveDocs ?? []) : demoDocs;
    const seedKey = `${query}::${props.focusFirst ? "1" : "0"}`;
    const [focusId, setFocusId] = useState<string | null>(() => {
      if (props.focusFirst && docs[0]) return docs[0].id;
      if (query.trim()) return null;
      const fromField = parseWorkspaceJson<DrivePersistedState>(typeof field.value === "string" ? field.value : undefined);
      const fromDisk = loadLastToolState<DrivePersistedState>("drive");
      const saved = fromField?.focusId ?? fromDisk?.focusId ?? null;
      return saved && docs.some((d) => d.id === saved) ? saved : null;
    });
    const focusRef = useRef(focusId);
    focusRef.current = focusId;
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
    const countCopy = focusedDoc
      ? (fr ? "Cliquer hors fiche" : "Click outside to close")
      : query.trim()
        ? `“${query.trim()}”`
        : (fr ? `${docs.length} récents` : `${docs.length} recent`);

    /* 478 px = éventail 454 px + 12 px de marge par côté pour garder --outil-fit à 1 (scrollWidth mesuré). */
    return (
      <OutilFrame
        toolId="drive"
        title="Google Drive"
        ink="prussian"
        selectedText={formatDriveCopy(focusedDoc ?? docs[0])}
        collapsedLabel={focusedDoc?.shortTitle ?? (fr ? `${docs.length} fichiers` : `${docs.length} files`)}
      >
        <div
          ref={stageRef}
          {...(bindSource ? bindSource() : {})}
          className="obj ws-drv-stage"
          style={{ width: 478 }}
          data-testid="outil-drive-tray"
          data-sk-nocontour="true"
        >
          <div className="ws-drv-sheets" style={{ width: 454, marginLeft: "auto", marginRight: "auto" }} data-focus={focusId ? "true" : "false"}>
            {docs.map((doc, idx) => {
              const active = doc.id === focusId;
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
                  data-no-drag="true"
                  data-sk="struct"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button")) return;
                    e.stopPropagation();
                    commitFocus(active ? null : doc.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      commitFocus(active ? null : doc.id);
                    }
                  }}
                >
                  <div className="ws-pg-bar" style={{ background: doc.accent }} />
                  <div className="ws-pg-kicker" style={{ color: doc.accent }}>{doc.kicker}</div>
                  <div className="ws-pg-h1">{doc.shortTitle}</div>
                  <div className="ws-pg-desc">{doc.text}</div>
                  <SheetArt doc={doc} fr={fr} />
                  <div className="ws-pg-acts">
                    <button
                      type="button"
                      className="ws-mini-pill done"
                      style={{ background: "var(--ws-drive-btn)" }}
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
                      className="ws-mini-pill"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (doc.url) void navigator.clipboard?.writeText(doc.url).catch(() => {});
                        emitOutilToast(fr ? `Lien copié · ${doc.shortTitle}` : `Link copied · ${doc.shortTitle}`);
                      }}
                    >
                      {fr ? "Lien" : "Link"}
                    </button>
                  </div>
                  <div className="ws-pg-foot"><span>{doc.sub}</span></div>
                </div>
              );
            })}
          </div>
          <div className="ws-drv-tray" style={{ width: 454, marginLeft: "auto", marginRight: "auto" }} data-sk="contour">
            <div className="ws-drv-brand">
              <GoogleDriveIcon size={20} />
              <span className="ws-drv-label">{focusedDoc ? focusedDoc.shortTitle : "Google Drive"}</span>
            </div>
            <span className="ws-drv-count num">{countCopy}</span>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
