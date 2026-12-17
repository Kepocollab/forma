import { useEffect, useLayoutEffect, useRef } from "react";
import {
  exampleMorning, isHiddenSampleHelperId, isSampleDismissed, markSampleDismissed,
  onlyHiddenSamplesRemain,
} from "@/engine/exampleSpaces";
import { readLocalWorkspaceMirror } from "@/engine/workspaceStore";
import { useToday, type TodaySession } from "./useToday";

interface HomeTodaySession extends TodaySession {
  openLocalSurface: (opts: { id?: string; scenarioId: string; title: string; code: string; state?: Record<string, unknown>; localOnly?: boolean }) => string;
  openNewHome: () => void;
  removeWorkspace: (id: string) => void;
  notify: (message: string, undoable?: boolean) => void;
}

/** Seeds the first-visit sample morning and retires its orphaned hidden helper. */
export function useHomeToday(session: HomeTodaySession, lang: "fr" | "en"): void {
  // Keep the private daily snapshot side effect on Home.
  useToday(session, lang);
  const seeded = useRef(false);

  function seedSpaces() {
    // Written last leads the grid: Today is the first card, yesterday stays hidden.
    for (const space of exampleMorning(lang).reverse()) session.openLocalSurface(space);
    session.openNewHome();
  }

  // First visit only: seed before first paint so Home opens directly on the desk with 0 CLS.
  useLayoutEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    if (isSampleDismissed()) return;
    if (session.workspaces.length > 0 || readLocalWorkspaceMirror().length > 0) return;
    if (typeof window === "undefined" || window.location.hash.includes("forma=")) return;
    seedSpaces();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deleting the three visible cards one by one leaves yesterday's hidden helper alone:
  // the grid is empty but Home still counts a card. Retire it so the blank desk is real.
  const orphanedHelper = onlyHiddenSamplesRemain(session.workspaces);
  useEffect(() => {
    if (!orphanedHelper) return;
    markSampleDismissed(true);
    let cleared = true;
    for (const ws of session.workspaces) {
      if (!isHiddenSampleHelperId(ws.id)) continue;
      session.removeWorkspace(ws.id);
      if (session.currentWorkspace(ws.id)) cleared = false;
    }
    if (cleared) session.notify(lang === "fr" ? "Aperçu effacé · Prêt à commencer" : "Sample cleared · Ready to start");
    // Only the boolean matters: it flips once, then the helper is gone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orphanedHelper]);
}
