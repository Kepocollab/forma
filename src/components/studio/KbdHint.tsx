import { formatShortcut } from "@/utils/platformShortcut";

type KbdHintProps = { className?: string } & (
  | { shortcut: Parameters<typeof formatShortcut>[0] }
  | { label: string }
);

/** Decorative keycap: native ⌘/Ctrl wording on desktop pointers, never shown on touch. */
export function KbdHint({ className, ...props }: KbdHintProps) {
  const text = "shortcut" in props ? formatShortcut(props.shortcut) : props.label;
  return (
    <kbd
      aria-hidden="true"
      className={`forma-kbd hidden sm:inline-flex h-5 items-center justify-center rounded-[5px] border border-[var(--line-strong)] bg-[var(--surface-alt)] px-1.5 font-sans text-[12px] font-medium leading-none text-[var(--fg-muted)] shadow-[0_1px_0_var(--line-strong)] [@media(pointer:coarse)]:hidden!${className ? ` ${className}` : ""}`}
    >
      {text}
    </kbd>
  );
}
