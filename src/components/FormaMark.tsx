/**
 * FormaMark — bespoke sculptural F monogram (LOT 27).
 * Two asymmetric folded ribbons form a living-surface F: a `var(--fg)` upper
 * canopy plane and a `var(--fg-muted)` inner counter-plane below a diagonal
 * fold gap. Borderless, static at rest; while streaming ONLY, a calm 2.8s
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
      <path d="M6.8 3.8h11c1.1 0 1.8.9 1.7 1.9-.1.9-.8 1.4-1.8 1.4H9.1c-.5 0-.8.3-.9.8l-.3 2.3c-.1.8-.7 1.3-1.5 1.1l-.9-.2c-.3-2.1-.3-4.8 0-6.4.2-.6.7-.9 1.3-.9Z" fill="var(--fg)" />
      <path d="M5.5 12.7c3-0.4 7-0.25 10.4 0.4.9.2 1.3.9 1 1.7-.3.7-1 1-1.9 0.8-2.4-0.45-4.6-0.5-6.3-0.1l-.35 3.8c-.1.9-.7 1.4-1.6 1.2-.9-.2-1.35-1.1-1.25-2.3.1-1.8.05-3.8.05-5.5Z" fill="var(--fg-muted)" />
    </svg>
  );
}
