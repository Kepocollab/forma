/**
 * Hidden SVG goo filters for the capsule merge beat. The layer referencing
 * these filters is visible ONLY during the ~240ms merge; at every other
 * phase it sits at opacity 0 behind the crisp glass bar.
 */
export function LiquidDockFilters() {
  return (
    <svg className="forma-liquid-filters-svg" aria-hidden="true" focusable="false">
      <defs>
        <filter id="liquid-goo-light" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="10" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -10"
            result="goo"
          />
          <feMorphology in="goo" operator="erode" radius="1" result="rim" />
          <feDropShadow in="rim" dx="0" dy="3" stdDeviation="4" floodColor="#000000" floodOpacity="0.16" />
        </filter>
        <filter id="liquid-goo-dark" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="10" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -10"
            result="goo"
          />
          <feMorphology in="goo" operator="erode" radius="1" result="rim" />
          <feDropShadow in="rim" dx="0" dy="3" stdDeviation="4" floodColor="#000000" floodOpacity="0.5" />
        </filter>
      </defs>
    </svg>
  );
}
