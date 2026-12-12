/**
 * FormaMark — bespoke Swiss architectural F monogram (Option A, LOT 27).
 * Continuous curved `var(--fg)` upper ribbon paired with a nested
 * `var(--fg-muted)` leaf counter-plane on a 5-unit modular grid.
 * Borderless, static at rest; while streaming ONLY, a calm 2.8s
 * opacity/translate breath, fully disabled under reduced motion.
 * Geometry mirrors `public/favicon.svg` exactly.
 */
export interface FormaMarkProps {
  isStreaming?: boolean;
  size?: number;
}

const MARK_CSS = `
.forma-mark--streaming{animation:forma-mark-breathe 2.8s cubic-bezier(0.45,0,0.15,1) infinite alternate}
@keyframes forma-mark-breathe{from{opacity:.72;transform:translateY(.45px)}to{opacity:1;transform:translateY(-.45px)}}
@media (prefers-reduced-motion:reduce){.forma-mark--streaming{animation:none}}`;

export function FormaMark({ isStreaming = false, size = 24 }: FormaMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0${isStreaming ? " forma-mark--streaming" : ""}`}
    >
      <style>{MARK_CSS}</style>
      <path d="M2 22V8.5A6.5 6.5 0 0 1 8.5 2H22V4A3 3 0 0 1 19 7H8.8A1.8 1.8 0 0 0 7 8.8V22H2Z" fill="var(--fg)" />
      <path d="M9.2 14.5V12.6A3.1 3.1 0 0 1 12.3 9.5H19.5V11.4A3.1 3.1 0 0 1 16.4 14.5H9.2Z" fill="var(--fg-muted)" />
    </svg>
  );
}
