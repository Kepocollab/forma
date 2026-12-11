import { createContext, useContext, useMemo, type ReactNode } from "react";

/**
 * Live provenance of `mergeStatements` patches: which statement symbols were
 * rewritten in the last patch, plus a monotonic key so the calm prism halo can
 * restart even when the same symbol is patched twice.
 */
export interface PatchHighlightValue {
  patchedSymbols: ReadonlySet<string>;
  pulseKey: number;
}

export interface PatchBind {
  "data-openui-source"?: string;
  "data-openui-prop"?: string;
}

export type PatchBindSource = () => PatchBind;

export interface PatchAttributes {
  "data-forma-patched"?: "true";
  "data-patch-key"?: number;
}

const EMPTY: PatchHighlightValue = { patchedSymbols: new Set<string>(), pulseKey: 0 };

const PatchHighlightContext = createContext<PatchHighlightValue>(EMPTY);

/**
 * Provides patch provenance to every OpenUI block. Accepts either a ready
 * `value` or the two fields directly, so the shell can wire it in one line.
 */
export function PatchHighlightProvider({
  value,
  patchedSymbols,
  pulseKey = 0,
  children,
}: {
  value?: PatchHighlightValue;
  patchedSymbols?: ReadonlySet<string>;
  pulseKey?: number;
  children: ReactNode;
}) {
  const merged = useMemo<PatchHighlightValue>(
    () =>
      value ?? {
        patchedSymbols: patchedSymbols ?? EMPTY.patchedSymbols,
        pulseKey,
      },
    [value, patchedSymbols, pulseKey],
  );

  return (
    <PatchHighlightContext.Provider value={merged}>{children}</PatchHighlightContext.Provider>
  );
}

/** Resolve the element's own `bindSource` and whether its symbol was patched. */
export function usePatchHighlight(bindSource?: PatchBindSource): {
  bind: PatchBind;
  isPatched: boolean;
  pulseKey: number;
} {
  const ctx = useContext(PatchHighlightContext);
  const bind = bindSource ? bindSource() : {};
  const source = bind["data-openui-source"];
  return {
    bind,
    isPatched: source !== undefined && ctx.patchedSymbols.has(source),
    pulseKey: ctx.pulseKey,
  };
}

/** Alternating class names restart the halo on every new patch key. */
export function patchClass(isPatched: boolean, pulseKey: number): string {
  if (!isPatched) return "";
  return pulseKey % 2 === 0 ? "forma-patch-pulse" : "forma-patch-pulse-b";
}

export function patchAttrs(isPatched: boolean, pulseKey: number): PatchAttributes {
  return isPatched ? { "data-forma-patched": "true", "data-patch-key": pulseKey } : {};
}
