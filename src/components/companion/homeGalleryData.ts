import type { ContextLang } from "@/context/types";
import { ALL_OUTIL_IDS, OUTIL_META, buildOutilProgram, type OutilId } from "@/engine/outilsCatalog";
import type { SavedWorkspace } from "@/engine/workspaceStore";

export interface HomeGalleryCard {
  key: string;
  title: string;
  prompt: string;
  code: string;
  state: Record<string, unknown>;
  toolId?: OutilId;
  paper?: "lined" | "grid";
  rows?: readonly string[];
  empty?: boolean;
  workspaceId?: string;
  primaryTestId?: boolean;
}

const catalogCache = new Map<ContextLang, readonly HomeGalleryCard[]>();
let sessionSeedCache: number | null = null;

export function getGallerySessionSeed(): number {
  if (typeof window === "undefined") return 0;
  if (sessionSeedCache === null) sessionSeedCache = Math.floor(Math.random() * 0x7fffffff) + 1;
  return sessionSeedCache;
}

function nbCard(id: string, title: string, prompt: string, paper: "lined" | "grid", rows: string[], lang: ContextLang): HomeGalleryCard {
  const esc = (s: string) => JSON.stringify(s);
  const code = `$notebook = ""\nnb = NotebookBoard(${esc(title)}, ${esc(paper)}, [${rows.map(esc).join(", ")}], $notebook, ${esc(lang)})\nroot = Surface([nb])`;
  return { key: `gallery-${id}`, title, prompt, code, state: {}, paper, rows };
}

function outilCard(toolId: OutilId, lang: ContextLang): HomeGalleryCard {
  const meta = OUTIL_META[toolId];
  const title = lang === "fr" ? meta.titleFr : meta.titleEn;
  const code = buildOutilProgram(toolId, lang);
  return { key: `outil-${toolId}`, toolId, title, prompt: title, code, state: {} };
}

/**
 * Full Home gallery catalog: all 20 Trait-drawn everyday Outils + 4 spiral Notebooks
 * (24 distinct cards filling 6 columns × 4 rows with zero empty placeholder slots).
 */
export function getHomeGalleryCatalog(lang: ContextLang): readonly HomeGalleryCard[] {
  const hit = catalogCache.get(lang);
  if (hit) return hit;

  const fr = lang === "fr";
  const notebooks: HomeGalleryCard[] = [
    nbCard("meeting", fr ? "Prépa réunion" : "Meeting prep", fr ? "Carnet pour préparer ma réunion" : "Notebook for meeting prep", "lined",
      fr ? ["DÉCISIONS", "[x] Valider le planning", "[ ] Préparer la démo", "• Envoyer le récapitulatif"]
        : ["DECISIONS", "[x] Lock schedule", "[ ] Prep live demo", "• Share summary"], lang),
    nbCard("notes-grid", fr ? "Carnet quadrillé" : "Grid notebook", fr ? "Crée un cahier avec une grille" : "Create a grid notebook", "grid",
      fr ? ["ARCHITECTURE", "[x] Bureau Windows", "[ ] Tracer les flux", "• Repères 120 Hz"]
        : ["ARCHITECTURE", "[x] Desktop shell", "[ ] Map data flows", "• 120 Hz benchmarks"], lang),
    nbCard("study", fr ? "Notes d’algèbre" : "Algebra notes", fr ? "Carnet quadrillé pour mes cours" : "Grid notebook for study notes", "grid",
      fr ? ["CHAPITRE 3", "[x] Matrices inversibles", "[ ] Exercices 4 à 7", "• Vérifier le déterminant"]
        : ["CHAPTER 3", "[x] Invertible matrices", "[ ] Exercises 4–7", "• Check determinant"], lang),
    nbCard("draft", fr ? "Carnet du jour" : "Daily notebook", fr ? "Ouvre un carnet ligné" : "Open a lined notebook", "lined",
      fr ? ["PRIORITÉS", "[x] Finir la maquette", "[ ] Relire les notes", "• Garder l’essentiel"]
        : ["PRIORITIES", "[x] Finish mockup", "[ ] Review notes", "• Keep it focused"], lang),
  ];

  const outils = ALL_OUTIL_IDS.map((id) => outilCard(id, lang));
  const items: HomeGalleryCard[] = [...outils, ...notebooks];
  catalogCache.set(lang, items);
  return items;
}

function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed >>> 0;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

export function buildGalleryColumns(
  lang: ContextLang,
  _workspaces: readonly SavedWorkspace[],
  seed: number,
): HomeGalleryCard[][] {
  const shuffled = shuffleWithSeed(getHomeGalleryCatalog(lang), seed);
  return Array.from({ length: 6 }, (_, col) =>
    [0, 1, 2, 3].map((row) => shuffled[col * 4 + row]!),
  );
}
