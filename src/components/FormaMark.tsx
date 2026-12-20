/**
 * FormaMark — static inline Trait brand mark.
 * Pure static geometric SVG (zero streaming animation, zero SVG filters,
 * zero `.trait-*` classes so live companion & Lasso hooks never target it).
 * Geometry mirrors `public/favicon.svg` cleanly.
 */
export interface FormaMarkProps {
  isStreaming?: boolean;
  size?: number;
}

export function FormaMark({ size = 24 }: FormaMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <circle cx="12" cy="12" r="9.5" fill="var(--surface)" stroke="var(--fg)" strokeWidth="1.8" />
      <path d="M10 9.6v2.9M14 9.6v2.9" stroke="var(--fg)" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}
