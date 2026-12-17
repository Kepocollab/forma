import { createLibrary } from "@openuidev/react-lang";
import { Surface } from "./components/LayoutComponents";
import { NotebookBoard } from "@/openui/lazyBoards";
import { ALL_OUTIL_COMPONENTS } from "@/openui/lazyOutils";
import { ALL_GIT_OUTIL_COMPONENTS } from "@/openui/lazyGitOutils";
import { ALL_WORKSPACE_COMPONENTS } from "@/openui/lazyWorkspaceOutils";
import { LogStream } from "@/openui/lazyLogs";

/**
 * Lightweight OpenUI library for Desktop & Outils Mode: Surface + NotebookBoard +
 * the 20 drawn Outils + 3 status cards (OutilClarify, OutilPluginPrompt, OutilFallback).
 */
export const notebookLibrary = createLibrary({
  id: "forma-notebook-only",
  root: "Surface",
  components: [Surface, NotebookBoard, LogStream, ...ALL_OUTIL_COMPONENTS, ...ALL_GIT_OUTIL_COMPONENTS, ...ALL_WORKSPACE_COMPONENTS],
  componentGroups: [
    { name: "Notebook", components: ["Surface", "NotebookBoard", "OutilClarify", "OutilPluginPrompt", "OutilFallback"], notes: [] },
    { name: "Temps", components: ["KitchenTimer", "MorningRoutine", "LeaveWhen", "SleepCycles", "CountdownBlock"], notes: [] },
    { name: "Argent", components: ["WeeklyEnvelopes", "BillSplit", "SubDial", "SavingsJar", "UnitPriceScale"], notes: [] },
    { name: "Maison", components: ["ShoppingList", "WeeklyMenu", "RecipeCard", "ChoreWheel", "LoanTags"], notes: [] },
    { name: "Logs", components: ["LogStream"], notes: [] },
    { name: "Vivant", components: ["PillBox", "WaterGlass", "HabitGrid", "PlantWatering", "FridgeMagnets"], notes: [] },
    { name: "Git", components: ["GitCommitBox", "GitTimeMachine", "GitBranchSwitch", "GitSyncBridge", "GitConflictArbiter"], notes: [] },
    { name: "GitHub", components: ["GitHubPrGate", "GitHubDiffLens", "GitHubIssuesBoard", "GitHubCiBench", "GitHubRepoShelf"], notes: [] },
    { name: "Workspace", components: ["GmailStack", "DriveTray", "CalendarPlanner"], notes: [] },
  ],
});
