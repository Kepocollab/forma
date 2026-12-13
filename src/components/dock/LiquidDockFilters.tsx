/**
 * Hidden SVG goo filters for the capsule merge beat. The layer referencing
 * these filters and this SVG mount only during the short merge.
 */
export function LiquidDockFilters() {
  return (
    <svg className="forma-liquid-filters-svg" aria-hidden="true" focusable="false">
      <defs>
        <filter id="liquid-goo-light" x="-16%" y="-40%" width="132%" height="180%">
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
        <filter id="liquid-goo-dark" x="-16%" y="-40%" width="132%" height="180%">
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
