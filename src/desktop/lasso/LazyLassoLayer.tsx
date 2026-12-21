/**
 * Zero-loss lazy boundary for Web Lasso ("Tracé").
 * Keeps the 430 KB+ Lasso bundle and stylesheet out of Home's initial paint while
 * listening immediately for Cmd/Ctrl+Shift+L and `armLasso(...)`, buffering any
 * pre-mount trigger and warming the chunk on idle or starter-chip hover.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { armLasso, isLassoShortcut, subscribeLassoEvents, type LassoArmDetail } from "./lassoEvents";
import type { LassoLayerProps } from "./LassoLayer";

let lassoModulePromise: Promise<typeof import("./LassoLayer")> | null = null;

export function preloadLassoLayer(): Promise<typeof import("./LassoLayer")> {
  return (lassoModulePromise ??= import("./LassoLayer"));
}

const LazyLassoInner = lazy(() => preloadLassoLayer().then((m) => ({ default: m.LassoLayer })));

function LassoReplayBridge({ pendingRef }: { pendingRef: { current: LassoArmDetail | null } }) {
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      armLasso(pending.source, {
        ...(pending.cross !== undefined ? { cross: pending.cross } : {}),
        ...(pending.entryId ? { entryId: pending.entryId } : {}),
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [pendingRef]);
  return null;
}

export function LazyLassoLayer(props: LassoLayerProps) {
  const [mounted, setMounted] = useState(false);
  const pendingArmRef = useRef<LassoArmDetail | null>(null);

  useEffect(() => {
    if (mounted || typeof window === "undefined") return;
    const wake = (detail?: LassoArmDetail) => {
      if (detail) pendingArmRef.current = detail;
      void preloadLassoLayer();
      setMounted(true);
    };
    const unsub = subscribeLassoEvents({
      onArm: (detail) => wake(detail),
      onDisarm: () => { pendingArmRef.current = null; },
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !isLassoShortcut(e)) return;
      e.preventDefault();
      e.stopPropagation();
      wake({ source: "shortcut" });
    };
    window.addEventListener("keydown", onKeyDown, true);

    let idleId = 0;
    let timerId = 0;
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (typeof ric === "function") {
      idleId = ric(() => { void preloadLassoLayer(); }, { timeout: 2200 });
    } else {
      timerId = window.setTimeout(() => { void preloadLassoLayer(); }, 1400);
    }

    return () => {
      unsub();
      window.removeEventListener("keydown", onKeyDown, true);
      if (idleId && typeof cic === "function") cic(idleId);
      if (timerId) window.clearTimeout(timerId);
    };
  }, [mounted]);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazyLassoInner {...props} />
      <LassoReplayBridge pendingRef={pendingArmRef} />
    </Suspense>
  );
}
