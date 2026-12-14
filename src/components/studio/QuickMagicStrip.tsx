import { decodeLedger } from "@/ledger/batches";
import { readPlanFromCode } from "@/plan/planCode";
import type { SavedWorkspace } from "@/engine/workspaceStore";

interface QuickMagicStripProps {
  fr: boolean;
  onSubmitPrompt: (prompt: string) => void;
  /** Legacy media hook: still accepted so older hosts keep type-checking. */
  onCreate?: (id: "media") => void;
  /** Live spaces: a pill only appears when the space it edits actually exists. */
  workspaces?: readonly SavedWorkspace[];
}

interface QuickAction {
  id: "expense" | "delay" | "quotes";
  label: string;
  prompt: string;
}

const SYMBOLS: Readonly<Record<string, string>> = { EUR: "€", USD: "$", GBP: "£" };

const PILL = "forma-press forma-focus-glow inline-flex min-h-9 max-w-full items-center rounded-full border border-[var(--line)] bg-transparent px-3 text-[12px] font-medium leading-4 text-[var(--fg-muted)] transition-[color,border-color,background-color] duration-[220ms] [transition-timing-function:var(--ease-hover)] hover:border-[var(--line-strong)] hover:text-[var(--fg)] [@media(pointer:coarse)]:min-h-11";

function recentSpace(workspaces: readonly SavedWorkspace[], marker: string): SavedWorkspace | undefined {
  return [...workspaces]
    .filter((ws) => ws.status !== "locked" && !ws.run && ws.code.includes(marker))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** The ledger's own currency, so a tap adds the amount the router can actually book. */
function ledgerSymbol(workspaces: readonly SavedWorkspace[], fr: boolean): string | null {
  const space = recentSpace(workspaces, "MonthlyLedger(");
  if (!space) return null;
  const batches = Array.isArray(space.state.$ledger) ? space.state.$ledger.filter((item): item is string => typeof item === "string") : [];
  const ledger = decodeLedger(batches);
  // A blank ledger accepts a first expense; a non-personal or unreadable one does not.
  if (ledger ? !ledger.personal : batches.length > 0) return null;
  const code = ledger?.currency || (typeof space.state.$ledgerCurrency === "string" ? space.state.$ledgerCurrency : "");
  return SYMBOLS[code] ?? (fr ? "€" : "$");
}

/** The first task the plan editor can really stretch (never a fixed milestone). */
function stretchableTask(workspaces: readonly SavedWorkspace[]): string | null {
  const space = recentSpace(workspaces, "ProjectPlan(");
  const plan = space ? readPlanFromCode(space.code, space.state) : null;
  return plan?.tasks.find((task) => !task.fixed && task.daysVar && task.status !== "done")?.name ?? null;
}

/**
 * Three real everyday actions, one tap each. Each pill is resolved locally in a
 * few milliseconds by the Home router; a pill disappears when its target is gone
 * rather than silently failing, and money always speaks the ledger's currency.
 */
export function QuickMagicStrip({ fr, onSubmitPrompt, workspaces }: QuickMagicStripProps) {
  const symbol = workspaces ? ledgerSymbol(workspaces, fr) : fr ? "€" : "$";
  const task = workspaces ? stretchableTask(workspaces) : fr ? "Maquettes" : "Design";
  const actions: QuickAction[] = [];
  if (symbol) {
    actions.push({
      id: "expense",
      label: fr ? `+38 ${symbol} resto` : `+${symbol}38 dinner`,
      prompt: fr ? `J'ai dépensé 38 ${symbol} au resto` : `Spent ${symbol}38 at dinner`,
    });
  }
  if (task) {
    actions.push({
      id: "delay",
      label: fr ? `Décale ${task} +2 j` : `Delay ${task} +2d`,
      prompt: fr ? `Décale ${task} de 2 jours` : `Delay ${task} by 2 days`,
    });
  }
  actions.push({
    id: "quotes",
    label: fr ? "Comparer 3 devis" : "Compare 3 quotes",
    prompt: fr ? "Compare trois devis et choisis la meilleure offre" : "Compare three quotes and choose the best offer",
  });
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5" data-testid="quick-magic-strip">
      {actions.map((action) => (
        <button key={action.id} type="button" className={PILL} data-testid={`quick-magic-${action.id}`}
          onClick={() => onSubmitPrompt(action.prompt)}>
          <span className="min-w-0 truncate">{action.label}</span>
        </button>
      ))}
    </div>
  );
}
