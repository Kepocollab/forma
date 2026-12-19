export interface CheckGlyphProps {
  checked: boolean;
  shape?: "square" | "circle";
  className?: string;
}

/**
 * AffectUI check: the box/circle pops (`.forma-tick-pop`) while the SVG
 * check self-draws (`.forma-tick-draw`, `pathLength={1}`) when checked.
 * Unchecked, the path rests hidden at dashoffset 1 — zero layout change.
 */
export function CheckGlyph({ checked, shape = "square", className = "" }: CheckGlyphProps) {
  return (
    <span
      aria-hidden="true"
      data-checked={checked ? "true" : "false"}
      className={`forma-check-glyph flex h-[18px] w-[18px] shrink-0 items-center justify-center border-[1.5px] transition-[background-color,border-color,color] duration-200 motion-reduce:transition-none ${
        shape === "circle" ? "rounded-full" : "rounded-[6px]"
      } ${
        checked
          ? "forma-tick-pop border-transparent bg-[var(--fg)] text-[var(--surface)]"
          : "border-[color:color-mix(in_srgb,var(--control-edge)_72%,var(--fg))] bg-[var(--surface)] text-transparent"
      } ${className}`}
    >
      <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" aria-hidden="true">
        <path
          d="M2.5 6.2 L4.8 8.4 L9.5 3.6"
          pathLength={1}
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={checked ? "forma-tick-draw" : "forma-tick"}
        />
      </svg>
    </span>
  );
}
