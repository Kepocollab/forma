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

export const PAPER_ORDER: readonly NotebookPaper[] = ["lined", "grid", "dotted", "blank"];
export const PAPER_LABELS: Record<"fr" | "en", Record<NotebookPaper, string>> = {
  fr: { lined: "Ligné", grid: "Grille", dotted: "Points", blank: "Vierge" },
  en: { lined: "Lined", grid: "Grid", dotted: "Dotted", blank: "Blank" },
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

export interface PageTurnSnapshot {
  title: string;
  body: HTMLElement | null;
  paperStyle?: NotebookPaper;
}

function buildSafeTurnBody(body: HTMLElement): HTMLDivElement {
  const clone = body.cloneNode(true) as HTMLDivElement;
  clone.style.overflow = "hidden";
  clone.removeAttribute("id");
  const srcFields = body.querySelectorAll("input, textarea");
  const dstFields = clone.querySelectorAll("input, textarea");
  srcFields.forEach((el, i) => {
    const dst = dstFields[i];
    if (el instanceof HTMLInputElement && dst instanceof HTMLInputElement) {
      dst.value = el.value;
      dst.setAttribute("value", el.value);
    } else if (el instanceof HTMLTextAreaElement && dst instanceof HTMLTextAreaElement) {
      dst.value = el.value;
      dst.textContent = el.value;
    }
  });
  clone.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  clone.querySelectorAll("input, textarea, button").forEach((el) => el.setAttribute("tabindex", "-1"));
  return clone;
}

/** Triggers a hinged 3D spiral page-turn around the left twin-wire spine (safe DOM clone, GPU-only transform + opacity). */
export function runHingedPageTurn(
  paper: HTMLDivElement | null,
  outgoing: PageTurnSnapshot | string,
  dir: 1 | -1,
  reduced: boolean,
): void {
  if (!paper || reduced || typeof paper.animate !== "function") return;
  paper.querySelectorAll(".nb-flip-sheet, .nb-flip-cast").forEach((el) => el.remove());
  const cast = document.createElement("div");
  cast.className = "nb-flip-cast";
  const sheet = document.createElement("div");
  sheet.className = "nb-flip-sheet";
  const head = document.createElement("div");
  head.className = "notebook-head";
  const titleEl = document.createElement("span");
  titleEl.className = "notebook-title";
  if (typeof outgoing === "string") {
    titleEl.textContent = outgoing;
    head.appendChild(titleEl);
    sheet.appendChild(head);
  } else {
    if (outgoing.paperStyle) sheet.dataset.paper = outgoing.paperStyle;
    titleEl.textContent = outgoing.title;
    head.appendChild(titleEl);
    sheet.appendChild(head);
    if (outgoing.body) sheet.appendChild(buildSafeTurnBody(outgoing.body));
  }
  const shade = document.createElement("div");
  shade.className = "nb-flip-shade";
  sheet.appendChild(shade);
  paper.appendChild(cast);
  paper.appendChild(sheet);

  const ease = "cubic-bezier(0.32, 0.06, 0.18, 1)";
  const frames = dir > 0
    ? [
        { transform: "perspective(1400px) rotateY(0deg)", opacity: 1 },
        { transform: "perspective(1400px) rotateY(-58deg)", opacity: 0.98, offset: 0.48 },
        { transform: "perspective(1400px) rotateY(-108deg)", opacity: 0 },
      ]
    : [
        { transform: "perspective(1400px) rotateY(-104deg)", opacity: 0 },
        { transform: "perspective(1400px) rotateY(-46deg)", opacity: 0.96, offset: 0.42 },
        { transform: "perspective(1400px) rotateY(0deg)", opacity: 1 },
      ];
  sheet.animate(frames, { duration: 420, easing: ease, fill: "forwards" }).onfinish = () => {
    sheet.remove();
    cast.remove();
  };
  shade.animate(dir > 0 ? [{ opacity: 0 }, { opacity: 0.85, offset: 0.55 }, { opacity: 1 }] : [{ opacity: 0.9 }, { opacity: 0.35, offset: 0.55 }, { opacity: 0 }], { duration: 420, easing: ease, fill: "forwards" });
  cast.animate(dir > 0 ? [{ opacity: 0.7 }, { opacity: 0.35, offset: 0.5 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0.55, offset: 0.55 }, { opacity: 0 }], { duration: 420, easing: ease, fill: "forwards" });
}
