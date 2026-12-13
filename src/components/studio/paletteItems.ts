import {
  Box, Clock3, Code2, Columns2, FolderKanban, GitBranch, Globe, Home, Images,
  Languages, Layers, LayoutGrid, Lock, LockOpen, Moon, PieChart, Receipt,
  Redo2, RotateCcw, Scale, Share2, SlidersHorizontal, Sun, TrendingUp, Undo2,
} from "lucide-react";
import { createElement, type ReactNode } from "react";
import type { ContextLang } from "@/context/types";
import type { EverydayTool } from "@/engine/homePreview";
import type { StarterToolId } from "@/engine/starterTools";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { deriveWorkspaceVerdict } from "@/engine/workspaceVerdict";
import { nextForkLabel } from "@/hooks/sessionHelpers";
import { formatShortcut } from "@/utils/platformShortcut";

export type StarterLaunchId = EverydayTool | StarterToolId;
export type PaletteGroupId = "spaces" | "actions" | "starters" | "prompt";

export interface PaletteItem {
  id: string;
  group: PaletteGroupId;
  title: string;
  note?: string;
  pill?: string;
  shortcut?: string;
  search: string;
  testId?: string;
  restoresFocus?: boolean;
  icon: ReactNode;
  run: () => void;
}

export interface PaletteGroup {
  id: PaletteGroupId;
  label: string;
  items: PaletteItem[];
}

export interface PaletteBuildInput {
  lang: ContextLang;
  theme: "light" | "dark";
  showHome: boolean;
  isStreaming: boolean;
  inspectorOpen: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  canReset?: boolean;
  workspaces: SavedWorkspace[];
  activeWorkspaceId: string;
  onOpenSpace: (id: string) => void;
  onCreateStarter: (id: StarterLaunchId) => void;
  onGoHome?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onReset?: () => void;
  onExportCopy?: () => void;
  onOpenConnect?: () => void;
  onFork?: () => void;
  onCompare?: () => void;
  onToggleLock?: () => void;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
  onToggleInspector?: () => void;
}

const ic = (Icon: typeof Home) => createElement(Icon, { size: 15, "aria-hidden": true });

const STARTERS: readonly { id: StarterLaunchId; en: string; fr: string; kw: string; icon: ReactNode }[] = [
  { id: "day", en: "My day", fr: "Ma journée", kw: "day schedule tasks time blocks journee taches", icon: ic(Clock3) },
  { id: "ledger", en: "My spending", fr: "Mes dépenses", kw: "ledger expenses spending money depenses comptes", icon: ic(Receipt) },
  { id: "project", en: "My project", fr: "Mon projet", kw: "project plan gantt kanban timeline milestone projet taches jalons", icon: ic(FolderKanban) },
  { id: "quotes", en: "My quotes", fr: "Mes devis", kw: "quotes offers pricing compare vendors devis offres tarifs", icon: ic(Scale) },
  { id: "media", en: "Media board", fr: "Galerie média", kw: "media gallery images video photos board galerie media video", icon: ic(Images) },
  { id: "map", en: "World map", fr: "Carte du monde", kw: "map places cities geography carte monde lieux", icon: ic(Globe) },
  { id: "room", en: "Room layout", fr: "Plan d’espace", kw: "room floor spatial studio furniture plan piece", icon: ic(Box) },
  { id: "review", en: "Flashcards", fr: "Cartes mémo", kw: "flashcards review deck study memo cartes", icon: ic(Layers) },
  { id: "budget", en: "Budget split", fr: "Budget mensuel", kw: "budget split allocation income depenses repartition", icon: ic(PieChart) },
  { id: "matrix", en: "Decision matrix", fr: "Matrice de choix", kw: "matrix weighted criteria compare matrice choix", icon: ic(LayoutGrid) },
  { id: "projection", en: "Projection simulator", fr: "Simulateur", kw: "savings compound growth simulateur epargne projection", icon: ic(TrendingUp) },
];

export const foldPaletteText = (text: string): string =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function truncateNote(raw?: string): string | undefined {
  const clean = raw?.trim().replace(/\s+/gu, " ");
  return !clean ? undefined : clean.length > 72 ? `${clean.slice(0, 71).trimEnd()}…` : clean;
}

/** Builds spaces, workspace/global actions, and starter entries for CommandPalette. */
export function buildPaletteLists(input: PaletteBuildInput): {
  spaces: PaletteItem[];
  actions: PaletteItem[];
  starters: PaletteItem[];
} {
  const { lang, theme, showHome, isStreaming, inspectorOpen, workspaces, activeWorkspaceId } = input;
  const fr = lang === "fr";
  const active = workspaces.find((w) => w.id === activeWorkspaceId);

  const spaces: PaletteItem[] = [...workspaces]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((ws) => {
      const verdict = deriveWorkspaceVerdict(ws, lang);
      const note = truncateNote(ws.note);
      const pill = verdict.pill || (!showHome && ws.id === activeWorkspaceId ? (fr ? "Ouvert" : "Open") : undefined);
      return {
        id: `space-${ws.id}`, group: "spaces", title: ws.title, note, pill, testId: `command-space-${ws.id}`,
        search: foldPaletteText([ws.title, note ?? "", pill ?? "", ws.scenarioId].join(" ")),
        icon: ws.status === "locked" ? ic(Lock) : ic(Layers), restoresFocus: false,
        run: () => input.onOpenSpace(ws.id),
      };
    });

  const actions: PaletteItem[] = [];
  if (!showHome && input.onGoHome) {
    actions.push({
      id: "action-home", group: "actions", testId: "command-action-home",
      title: fr ? "Accueil / Nouvel espace" : "Home / New space",
      search: foldPaletteText("home new space accueil nouvel espace"),
      icon: ic(Home), restoresFocus: false, run: input.onGoHome,
    });
  }
  if (!showHome && input.canUndo && !isStreaming && input.onUndo) {
    actions.push({
      id: "action-undo", group: "actions", testId: "command-action-undo",
      title: fr ? "Annuler la modification" : "Undo change",
      shortcut: formatShortcut({ mod: true, key: "Z" }),
      search: foldPaletteText("undo revert back annuler retour"),
      icon: ic(Undo2), restoresFocus: true, run: input.onUndo,
    });
  }
  if (!showHome && input.canRedo && !isStreaming && input.onRedo) {
    actions.push({
      id: "action-redo", group: "actions", testId: "command-action-redo",
      title: fr ? "Rétablir la modification" : "Redo change",
      shortcut: formatShortcut({ mod: true, shift: true, key: "Z" }),
      search: foldPaletteText("redo restore retablir"),
      icon: ic(Redo2), restoresFocus: true, run: input.onRedo,
    });
  }
  if (!showHome && active && active.status !== "locked" && !isStreaming && input.onFork) {
    const forkLabel = nextForkLabel(active.title, workspaces.map((w) => w.title));
    actions.push({
      id: "action-fork", group: "actions", title: fr ? `Créer ${forkLabel}` : `Create ${forkLabel}`,
      pill: forkLabel, testId: "command-action-fork",
      search: foldPaletteText(`create fork branch duplicate variant ${forkLabel}`),
      icon: ic(GitBranch), restoresFocus: false, run: input.onFork,
    });
  }
  if (workspaces.length >= 2 && input.onCompare) {
    actions.push({
      id: "action-compare", group: "actions", title: fr ? "Comparer les espaces" : "Compare spaces",
      testId: "command-action-compare", search: foldPaletteText("compare spaces diff side by side comparer ecart"),
      icon: ic(Columns2), restoresFocus: false, run: input.onCompare,
    });
  }
  if (!showHome && active && !isStreaming && input.onToggleLock) {
    const locked = active.status === "locked";
    actions.push({
      id: "action-lock", group: "actions",
      title: locked ? (fr ? "Déverrouiller l’espace" : "Unlock space") : (fr ? "Verrouiller l’espace" : "Lock space"),
      testId: "command-action-lock", search: foldPaletteText("lock unlock space decision verrouiller deverrouiller"),
      icon: locked ? ic(LockOpen) : ic(Lock), restoresFocus: true, run: input.onToggleLock,
    });
  }
  if (!showHome && active && !isStreaming && input.onExportCopy) {
    actions.push({
      id: "action-export", group: "actions", testId: "command-action-export",
      title: fr ? "Exporter / Copier le résumé" : "Export / Copy summary",
      search: foldPaletteText("export copy markdown summary share exporter copier resume"),
      icon: ic(Share2), restoresFocus: true, run: input.onExportCopy,
    });
  }
  if (!showHome && input.canReset && !isStreaming && input.onReset) {
    actions.push({
      id: "action-reset", group: "actions", testId: "command-action-reset",
      title: fr ? "Réinitialiser l’espace" : "Reset workspace",
      search: foldPaletteText("reset restore values reinitialiser"),
      icon: ic(RotateCcw), restoresFocus: true, run: input.onReset,
    });
  }
  if (input.onOpenConnect) {
    actions.push({
      id: "action-connect", group: "actions", testId: "command-action-connect",
      title: fr ? "Connexion IA" : "AI connection settings",
      search: foldPaletteText("ai connection key model provider settings connexion ia modele cle"),
      icon: ic(SlidersHorizontal), restoresFocus: false, run: input.onOpenConnect,
    });
  }
  actions.push({
    id: "action-theme", group: "actions", testId: "command-action-theme",
    title: theme === "dark" ? (fr ? "Passer au thème clair" : "Switch to Light theme") : (fr ? "Passer au thème sombre" : "Switch to Dark theme"),
    search: foldPaletteText("theme dark light mode appearance theme clair sombre"),
    icon: theme === "dark" ? ic(Sun) : ic(Moon), restoresFocus: true, run: input.onToggleTheme,
  });
  actions.push({
    id: "action-language", group: "actions", title: fr ? "Switch to English" : "Passer en français",
    testId: "command-action-language", search: foldPaletteText("language french english francais anglais lang"),
    icon: ic(Languages), restoresFocus: true, run: input.onToggleLanguage,
  });
  if (!showHome && active && input.onToggleInspector) {
    actions.push({
      id: "action-inspector", group: "actions", testId: "command-action-inspector",
      title: inspectorOpen ? (fr ? "Fermer le code OpenUI" : "Close OpenUI code") : (fr ? "Ouvrir le code OpenUI" : "Open OpenUI code"),
      search: foldPaletteText("openui code inspector source inspecteur"),
      icon: ic(Code2), restoresFocus: inspectorOpen, run: input.onToggleInspector,
    });
  }

  const starters: PaletteItem[] = STARTERS.map((tool) => ({
    id: `starter-${tool.id}`, group: "starters", title: fr ? tool.fr : tool.en, testId: `start-${tool.id}`,
    search: foldPaletteText(`${tool.en} ${tool.fr} ${tool.kw}`),
    icon: tool.icon, restoresFocus: false, run: () => input.onCreateStarter(tool.id),
  }));

  return { spaces, actions, starters };
}
