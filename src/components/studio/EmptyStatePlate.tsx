import type { ReactNode } from "react";

/** One calm framed plate for a first empty surface: hairline atelier art, one line of
 * human copy, one obvious action. No emoji, no clipart, no decorative noise. */
export type EmptyStateVariant = "day" | "media" | "compare" | "search" | "plan";

export interface EmptyStatePlateProps {
  variant: EmptyStateVariant;
  title: string;
  hint: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  testId?: string;
  actionTestId?: string;
}

const ACCENT = { color: "var(--ink-data, var(--signal))" } as const;

const ART: Record<EmptyStateVariant, ReactNode> = {
  day: (
    <>
      <path d="M6 30h52" />
      <path d="M6 26v8M19 27.5v5M32 26v8M45 27.5v5M58 26v8" opacity=".5" />
      <path d="M11 30a21 21 0 0 1 42 0" />
      <g style={ACCENT}>
        <path d="M32 30V17" />
        <circle cx="32" cy="17" r="1.4" />
      </g>
    </>
  ),
  media: (
    <>
      <rect x="7" y="8" width="21" height="24" rx="1.5" />
      <rect x="10.5" y="11.5" width="14" height="17" rx="1" opacity=".45" />
      <rect x="33" y="13" width="24" height="19" rx="1.5" />
      <g style={ACCENT}>
        <path d="M36.5 27l5.5-6.5 4 4.5 3-3 4.5 5" />
      </g>
    </>
  ),
  compare: (
    <>
      <path d="M32 9v23M22 32h20M13 15h38" />
      <path d="M13 15l-4 9M13 15l4 9M51 15l-4 9M51 15l4 9" />
      <path d="M7.5 24a5.5 5.5 0 0 0 11 0M45.5 24a5.5 5.5 0 0 0 11 0" />
      <g style={ACCENT}>
        <circle cx="32" cy="15" r="1.6" />
      </g>
    </>
  ),
  search: (
    <>
      <circle cx="29" cy="19" r="11" />
      <path d="M37.5 27.5L46 36" />
      <path d="M29 9.5V13M29 25v3.5M19.5 19H23M35 19h3.5" opacity=".5" />
      <g style={ACCENT}>
        <circle cx="29" cy="19" r="2" />
      </g>
    </>
  ),
  plan: (
    <>
      <rect x="11" y="6" width="21" height="26" rx="1.5" opacity=".55" />
      <rect x="20" y="11" width="27" height="23" rx="1.5" />
      <path d="M25 18h16M25 23h16" opacity=".5" />
      <g style={ACCENT}>
        <path d="M25 28h9" />
      </g>
    </>
  ),
};

export function EmptyStatePlate({
  variant, title, hint, actionLabel, onAction, secondaryLabel, onSecondary, testId, actionTestId,
}: EmptyStatePlateProps) {
  const primary = Boolean(actionLabel && onAction);
  const secondary = Boolean(secondaryLabel && onSecondary);
  return (
    <div data-testid={testId} data-empty-plate={variant}
      className="forma-reveal flex w-full flex-wrap items-center gap-x-4 gap-y-3 rounded-[16px] border border-[var(--line)] bg-[var(--surface-alt)] px-4 py-3.5 text-left">
      <span aria-hidden="true" className="grid h-[52px] w-[82px] shrink-0 place-items-center rounded-[10px] border border-dashed border-[var(--line-strong)] bg-[var(--surface)] text-[var(--fg-muted)]">
        <svg viewBox="0 0 64 40" className="h-[38px] w-[66px]" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
          {ART[variant]}
        </svg>
      </span>
      <span className="min-w-0 flex-1 basis-[190px]">
        <span className="block break-words text-[14px] font-medium leading-[1.35] text-[var(--fg)]">{title}</span>
        <span className="mt-1 block text-[12px] leading-[1.45] text-[var(--fg-muted)]">{hint}</span>
      </span>
      {primary || secondary ? (
        <span className="flex flex-wrap items-center gap-2">
          {primary ? <button type="button" data-testid={actionTestId} onClick={onAction}
            className="forma-press forma-focus-glow inline-flex min-h-11 items-center rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)]">{actionLabel}</button> : null}
          {secondary ? <button type="button" onClick={onSecondary}
            className="forma-press forma-focus-glow inline-flex min-h-11 items-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-4 text-[13px] font-medium text-[var(--fg)] transition-colors duration-200 hover:bg-[var(--surface-hover)]">{secondaryLabel}</button> : null}
        </span>
      ) : null}
    </div>
  );
}
