interface QuickMagicStripProps {
  fr: boolean;
  onSubmitPrompt: (prompt: string) => void;
  /** Opens the instant local media starter when available, so no key is ever required. */
  onCreate?: (id: "media") => void;
}

interface QuickAction {
  id: string;
  label: string;
  prompt: string;
  create?: "media";
}

const PILL = "forma-press forma-focus-glow inline-flex min-h-9 max-w-full items-center rounded-full border border-[var(--line)] bg-transparent px-3 text-[12px] font-medium leading-4 text-[var(--fg-muted)] transition-[color,border-color,background-color] duration-[220ms] [transition-timing-function:var(--ease-hover)] hover:border-[var(--line-strong)] hover:text-[var(--fg)] [@media(pointer:coarse)]:min-h-11";

/**
 * Three real everyday actions, one tap each. The Home router resolves the first two
 * locally in a few milliseconds, and the third opens a media surface with no model call.
 */
export function QuickMagicStrip({ fr, onSubmitPrompt, onCreate }: QuickMagicStripProps) {
  const actions: QuickAction[] = [
    {
      id: "expense",
      label: fr ? "+38 € resto" : "+€38 dinner",
      prompt: fr ? "J'ai dépensé 38 € au resto" : "Spent €38 at restaurant",
    },
    {
      id: "delay",
      label: fr ? "Décale Maquettes +2 j" : "Delay Design +2d",
      prompt: fr ? "Décale Maquettes de 2 jours" : "Delay Design by 2 days",
    },
    {
      id: "media",
      label: fr ? "Galerie photos" : "Photo gallery",
      prompt: fr ? "Crée un moodboard architecture Kyoto avec photos" : "Create a Kyoto architecture moodboard with photos",
      create: "media",
    },
  ];
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5" data-testid="quick-magic-strip">
      {actions.map((action) => (
        <button key={action.id} type="button" className={PILL} data-testid={`quick-magic-${action.id}`}
          onClick={() => {
            if (action.create && onCreate) { onCreate(action.create); return; }
            onSubmitPrompt(action.prompt);
          }}>
          <span className="min-w-0 truncate">{action.label}</span>
        </button>
      ))}
    </div>
  );
}
