/**
 * Hidden SVG goo filters + transient merge bridge for the CommandDock capsule.
 * Mounts ONLY during the ~280ms merging beat so idle GPU cost is zero.
 */
export function LiquidDockFilters() {
  return (
    <svg className="forma-liquid-filters-svg" aria-hidden="true" focusable="false">
      <defs>
        <filter id="liquid-goo-light" x="-16%" y="-40%" width="132%" height="180%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -9"
            result="goo"
          />
          <feMorphology in="goo" operator="erode" radius="0.6" result="rim" />
          <feDropShadow in="rim" dx="0" dy="2" stdDeviation="3" floodColor="#000000" floodOpacity="0.14" />
        </filter>
        <filter id="liquid-goo-dark" x="-16%" y="-40%" width="132%" height="180%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -9"
            result="goo"
          />
          <feMorphology in="goo" operator="erode" radius="0.6" result="rim" />
          <feDropShadow in="rim" dx="0" dy="2" stdDeviation="3" floodColor="#000000" floodOpacity="0.45" />
        </filter>
      </defs>
    </svg>
  );
}

/** Transient liquid-bridge visual played only while the Send Orb pulls into the capsule. */
export function LiquidMergeOverlay() {
  return (
    <>
      <LiquidDockFilters />
      <div className="forma-liquid-bridge" aria-hidden="true">
        <span className="forma-liquid-pill-ghost" />
        <span className="forma-liquid-orb-ghost" />
      </div>
    </>
  );
}
