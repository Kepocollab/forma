import type { NotebookPaper } from "@/engine/notebookIntent";

export interface NotebookRow {
  id: string;
  kind: "section" | "task" | "bullet";
  text: string;
  done?: boolean;
  time?: string;
}

export interface NotebookPageData {
  id: string;
  title: string;
  rows: NotebookRow[];
  freeText: string;
  paperStyle?: NotebookPaper;
}

export interface NotebookState {
  paperStyle: NotebookPaper;
  activeIdx: number;
  pages: NotebookPageData[];
}

export const PAPER_ORDER: readonly NotebookPaper[] = ["lined", "grid"];
export const PAPER_LABELS: Record<"fr" | "en", Record<NotebookPaper, string>> = {
  fr: { lined: "Ligné", grid: "Grille", dotted: "Grille", blank: "Ligné" },
  en: { lined: "Lined", grid: "Grid", dotted: "Grid", blank: "Lined" },
};

let uid = 0;
export const nextRowId = (): string => `nb-r-${++uid}-${Math.random().toString(36).slice(2, 6)}`;

/** Parses compact OpenUI starter strings into structured interactive rows. */
export function parseStarterLines(lines: readonly string[]): NotebookRow[] {
  return lines.map((raw) => {
    const trimmed = raw.trim();
    const taskMatch = /^\[(x| )\]\s*(.+)$/i.exec(trimmed);
    if (taskMatch) {
      const done = taskMatch[1]?.toLowerCase() === "x";
      const body = taskMatch[2] ?? "";
      const timeMatch = /^(.*?)\s*[·•|-]\s*(\d{1,2}:\d{2})$/.exec(body);
      return {
        id: nextRowId(),
        kind: "task",
        text: (timeMatch?.[1] ?? body).trim(),
        done,
        ...(timeMatch?.[2] ? { time: timeMatch[2] } : {}),
      };
    }
    if (/^[•\-*]\s+/.test(trimmed)) {
      return { id: nextRowId(), kind: "bullet", text: trimmed.replace(/^[•\-*]\s+/, "") };
    }
    if (trimmed.length <= 36 && trimmed === trimmed.toUpperCase() && /[A-ZÀ-Ÿ]/.test(trimmed)) {
      return { id: nextRowId(), kind: "section", text: trimmed };
    }
    return { id: nextRowId(), kind: "bullet", text: trimmed };
  });
}

/** Hydrates persisted `$notebook` JSON or falls back cleanly to initial OpenUI props. */
export function hydrateNotebookState(
  rawState: string | undefined,
  title: string,
  paperStyle: NotebookPaper,
  lines: readonly string[],
): NotebookState {
  if (rawState && rawState.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(rawState) as Partial<NotebookState>;
      if (Array.isArray(parsed.pages) && parsed.pages.length > 0) {
        const safePaper = PAPER_ORDER.includes(parsed.paperStyle as NotebookPaper)
          ? (parsed.paperStyle as NotebookPaper)
          : paperStyle;
        const idx = typeof parsed.activeIdx === "number"
          ? Math.max(0, Math.min(parsed.pages.length - 1, parsed.activeIdx))
          : 0;
        const pages = parsed.pages.map((page) => ({
          ...page,
          paperStyle: PAPER_ORDER.includes(page.paperStyle as NotebookPaper)
            ? (page.paperStyle as NotebookPaper)
            : safePaper,
        }));
        return { paperStyle: safePaper, activeIdx: idx, pages };
      }
    } catch {
      /* Ignore corrupted JSON and initialize cleanly from props. */
    }
  }
  return {
    paperStyle,
    activeIdx: 0,
    pages: [{ id: "page-1", title, rows: parseStarterLines(lines), freeText: "", paperStyle }],
  };
}

export function serializeNotebookState(state: NotebookState): string {
  return JSON.stringify(state);
}

/** Triggers a hinged 3D spiral page-turn around the left twin-wire spine. */
export function runHingedPageTurn(
  paper: HTMLDivElement | null,
  outgoingHtml: string,
  dir: 1 | -1,
  reduced: boolean,
): void {
  if (!paper || reduced || typeof paper.animate !== "function") return;
  paper.querySelectorAll(".nb-flip-sheet, .nb-flip-cast").forEach((el) => el.remove());
  const cast = document.createElement("div");
  cast.className = "nb-flip-cast";
  const sheet = document.createElement("div");
  sheet.className = "nb-flip-sheet";
  sheet.innerHTML = outgoingHtml;
  const shade = document.createElement("div");
  shade.className = "nb-flip-shade";
  sheet.appendChild(shade);
  paper.appendChild(cast);
  paper.appendChild(sheet);

  const ease = "cubic-bezier(0.32, 0.06, 0.18, 1)";
  const frames = dir > 0
    ? [
        { transform: "perspective(1400px) rotateY(0deg)", boxShadow: "0 0 0 rgba(0,0,0,0)", opacity: 1 },
        { transform: "perspective(1400px) rotateY(-58deg)", boxShadow: "18px 8px 30px rgba(20,16,12,0.22)", opacity: 0.98, offset: 0.48 },
        { transform: "perspective(1400px) rotateY(-108deg)", boxShadow: "4px 4px 10px rgba(20,16,12,0.06)", opacity: 0 },
      ]
    : [
        { transform: "perspective(1400px) rotateY(-104deg)", boxShadow: "4px 4px 10px rgba(20,16,12,0.08)", opacity: 0 },
        { transform: "perspective(1400px) rotateY(-46deg)", boxShadow: "16px 8px 28px rgba(20,16,12,0.20)", opacity: 0.96, offset: 0.42 },
        { transform: "perspective(1400px) rotateY(0deg)", boxShadow: "0 0 0 rgba(0,0,0,0)", opacity: 1 },
      ];
  sheet.animate(frames, { duration: 420, easing: ease, fill: "forwards" }).onfinish = () => {
    sheet.remove();
    cast.remove();
  };
  shade.animate(dir > 0 ? [{ opacity: 0 }, { opacity: 0.85, offset: 0.55 }, { opacity: 1 }] : [{ opacity: 0.9 }, { opacity: 0.35, offset: 0.55 }, { opacity: 0 }], { duration: 420, easing: ease, fill: "forwards" });
  cast.animate(dir > 0 ? [{ opacity: 0.7 }, { opacity: 0.35, offset: 0.5 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0.55, offset: 0.55 }, { opacity: 0 }], { duration: 420, easing: ease, fill: "forwards" });
}
