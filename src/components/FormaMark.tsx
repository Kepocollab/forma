/**
 * FormaMark — refined optical prism monogram (extracted from TopBar, LOT 14).
 * Two balanced intersecting trajectories cross at a luminous fulcrum inside a
 * crisp rounded-square frame (rx 6), razor-sharp at 16/20/24/32px.
 * Completely static at rest. While streaming ONLY, the fulcrum pulses gently
 * and the primary trajectory breathes +/-6deg (12deg sweep) about the pivot —
 * GPU-safe transform/opacity only, fully disabled under reduced motion.
 */
export interface FormaMarkProps {
  isStreaming?: boolean;
  size?: number;
}

const MARK_CSS = `
.forma-mark-traj,.forma-mark-fulcrum{transform-box:fill-box;transform-origin:center}
.forma-mark--streaming .forma-mark-traj--active{animation:forma-mark-breathe 2.4s cubic-bezier(0.45,0,0.15,1) infinite alternate}
.forma-mark--streaming .forma-mark-fulcrum{animation:forma-mark-pulse 2.4s cubic-bezier(0.45,0,0.15,1) infinite alternate}
@keyframes forma-mark-breathe{from{transform:rotate(-6deg)}to{transform:rotate(6deg)}}
@keyframes forma-mark-pulse{from{transform:scale(1);opacity:.9}to{transform:scale(1.18);opacity:1}}
@media (prefers-reduced-motion:reduce){.forma-mark--streaming .forma-mark-traj--active,.forma-mark--streaming .forma-mark-fulcrum{animation:none}}`;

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
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" stroke="var(--line-strong)" strokeWidth="1.25" fill="var(--surface)" />
      <path d="M5 5.5C8 8.5 10 11 12 12C14 13 17 15.5 19 18.5" className="forma-mark-traj" stroke="var(--fg-muted)" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.6" />
      <path d="M5 18.5C8 15.5 10 13 12 12C14 11 17 8.5 19 5.5" className="forma-mark-traj forma-mark-traj--active" stroke="var(--fg)" strokeWidth="2" strokeLinecap="round" />
      <g className="forma-mark-fulcrum">
        <circle cx="12" cy="12" r="4.2" fill="var(--fg)" fillOpacity="0.18" />
        <circle cx="12" cy="12" r="2.1" fill="var(--fg)" stroke="var(--surface)" strokeWidth="1" />
      </g>
    </svg>
  );
}
