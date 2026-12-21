/**
 * Lightweight event listener host that keeps SavedFolderModal & its preview cards
 * out of initial Home paint until the user opens Saved Creations.
 */
import { lazy, Suspense, useEffect, useState, type JSX } from "react";
import {
  dispatchOpenCreation, OPEN_CREATIONS_EVENT, OPEN_CREATION_EVENT, type SavedCreation,
} from "@/storage/savedCreations";

let savedModalPromise: Promise<typeof import("./SavedFolderModal")> | null = null;

export function preloadSavedFolderModal(): Promise<typeof import("./SavedFolderModal")> {
  return (savedModalPromise ??= import("./SavedFolderModal"));
}

const LazySavedFolderModal = lazy(() => preloadSavedFolderModal().then((m) => ({ default: m.SavedFolderModal })));

export function LazySavedCreationsHost({
  lang, onLaunchCreation,
}: {
  lang: "fr" | "en";
  onLaunchCreation?: (creation: SavedCreation, origin: { x: number; y: number }) => void;
}): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const onOpenFolder = () => {
      void preloadSavedFolderModal();
      setMounted(true);
      setOpen(true);
    };
    window.addEventListener(OPEN_CREATIONS_EVENT, onOpenFolder);
    return () => window.removeEventListener(OPEN_CREATIONS_EVENT, onOpenFolder);
  }, []);

  useEffect(() => {
    const onOpenCreation = (e: Event) => {
      if (e.defaultPrevented) return;
      const detail = (e as CustomEvent<{ creation: SavedCreation; anchorRect?: DOMRect | null }>).detail;
      if (!detail?.creation) return;
      const rect = detail.anchorRect ?? null;
      onLaunchCreation?.(detail.creation, {
        x: rect ? rect.left + rect.width / 2 : 60,
        y: rect ? rect.top + rect.height / 2 : window.innerHeight - 60,
      });
    };
    window.addEventListener(OPEN_CREATION_EVENT, onOpenCreation);
    return () => window.removeEventListener(OPEN_CREATION_EVENT, onOpenCreation);
  }, [onLaunchCreation]);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazySavedFolderModal
        open={open}
        lang={lang}
        onClose={() => setOpen(false)}
        onOpenCreation={(item, rect) => dispatchOpenCreation(item, rect)}
      />
    </Suspense>
  );
}
