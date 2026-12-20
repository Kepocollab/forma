/* Cross-platform typed client for forma-engine /api/system/* (macOS & Windows native, clean web preview fallback). */
import { isNativeWebview, nativeApiUrl } from "@/utils/nativeFetch";

export type SystemOs = "macos" | "windows" | "linux" | "web";

export interface SystemProcess {
  readonly id: string; readonly name: string; readonly brand: string; readonly hint: string;
  readonly ramGb: number; readonly cpuPct: number; readonly gpuPct: number;
  readonly pids: readonly number[]; readonly protected: boolean; readonly iconKey?: string;
}

export interface SystemStatus {
  readonly mode: "native" | "demo"; readonly os: SystemOs; readonly machine: string;
  readonly memTotalGb: number; readonly memUsedGb: number; readonly memPct: number; readonly swapUsedGb: number;
  readonly cpuPct: number; readonly cpuCores: number; readonly gpuPct: number;
  readonly processes: readonly SystemProcess[];
}

export interface DiskNode {
  readonly id: string; readonly name: string; readonly brand: string;
  readonly tone: "steel" | "forest" | "amber" | "terra" | "ink";
  readonly gb: number; readonly locked?: boolean; readonly purgeId?: string; readonly iconKey?: string;
  readonly children?: readonly DiskNode[];
}

export interface ReclaimItem {
  readonly id: string; readonly name: string; readonly brand: string; readonly path: string;
  readonly gb: number; readonly action: "purge_cache" | "trash_file";
}

export interface DiskStatus {
  readonly mode: "native" | "demo"; readonly os: SystemOs; readonly volume: string;
  readonly totalGb: number; readonly usedGb: number; readonly freeGb: number; readonly usedPct: number;
  readonly tccLocked: boolean; readonly root: DiskNode; readonly reclaimable: readonly ReclaimItem[];
}

let bridgeDeadUntil = 0;

export function resolveSystemIconUrl(iconKey?: string): string | null {
  if (!iconKey || !/^[a-z0-9_-]{1,64}$/.test(iconKey)) return null;
  const path = `/api/system/icon?key=${encodeURIComponent(iconKey)}`;
  return isNativeWebview() ? nativeApiUrl(path) : path;
}

export function resetSystemBridgeCooldownForTests(): void {
  bridgeDeadUntil = 0;
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted) || (err instanceof Error && err.name === "AbortError");
}

function detectBrowserOs(): "macos" | "windows" {
  if (typeof navigator === "undefined") return "macos";
  const ua = `${navigator.platform || ""} ${navigator.userAgent || ""}`.toLowerCase();
  return ua.includes("win") ? "windows" : "macos";
}

function resolveDiskLang(lang?: "fr" | "en"): "fr" | "en" {
  if (lang === "fr" || lang === "en") return lang;
  try {
    const stored = typeof localStorage !== "undefined" ? localStorage.getItem("forma-language") : null;
    if (stored === "fr" || stored === "en") return stored;
  } catch { /* ignore storage restrictions */ }
  if (typeof document !== "undefined") {
    const docLang = document.documentElement?.lang?.trim().toLowerCase() ?? "";
    if (docLang === "fr" || docLang.startsWith("fr-") || docLang.startsWith("fr_")) return "fr";
  }
  return "en";
}

const DISK_LABELS: Readonly<Record<"fr" | "en", Readonly<Record<string, string>>>> = {
  fr: {
    media: "Médias", docs: "Bureau & Docs", apps: "Applications", caches: "Caches Dev", downloads: "Téléchargements",
    "dir-pictures": "Photos", "dir-movies": "Vidéos", "dir-music": "Musique", "dir-desktop": "Bureau", "dir-documents": "Documents",
  },
  en: {
    media: "Media", docs: "Desktop & Docs", apps: "Applications", caches: "Dev Caches", downloads: "Downloads",
    "dir-pictures": "Photos", "dir-movies": "Movies", "dir-music": "Music", "dir-desktop": "Desktop", "dir-documents": "Documents",
  },
};

function localizeVolumeName(raw: string, lang: "fr" | "en"): string {
  const trimmed = raw.trim();
  const m = /^(?:disque local|local disk)\s*\(([a-z]:)\)$/i.exec(trimmed);
  if (m?.[1]) return lang === "fr" ? `Disque local (${m[1].toUpperCase()})` : `Local Disk (${m[1].toUpperCase()})`;
  return trimmed || (lang === "fr" ? "Disque" : "Disk");
}

export function localizeDiskNode(node: DiskNode, os: SystemOs, lang: "fr" | "en"): DiskNode {
  let name = node.name;
  if (node.id === "root") name = localizeVolumeName(node.name, lang);
  else if (node.id === "system") name = os === "windows" ? (lang === "fr" ? "Système & Fichiers" : "System & Files") : (lang === "fr" ? "Système & Biblio." : "System & Library");
  else if (DISK_LABELS[lang][node.id]) name = DISK_LABELS[lang][node.id]!;
  const children = node.children?.map((child) => localizeDiskNode(child, os, lang));
  return children ? { ...node, name, children } : { ...node, name };
}

export function localizeDiskStatus(status: DiskStatus, lang: "fr" | "en"): DiskStatus {
  return { ...status, volume: localizeVolumeName(status.volume, lang), root: localizeDiskNode(status.root, status.os, lang) };
}

export function demoSystemStatus(lang: "fr" | "en"): SystemStatus {
  const os = detectBrowserOs(), win = os === "windows", fr = lang === "fr", unit = fr ? "Go" : "GB";
  return {
    mode: "demo", os, machine: win ? `Windows 11 · 16 ${unit}` : `Apple Silicon Mac · 16 ${unit}`,
    memTotalGb: 16, memUsedGb: 13.1, memPct: 82, swapUsedGb: 2.1, cpuPct: 48, cpuCores: 10, gpuPct: 24,
    processes: [
      { id: "chrome", name: "Google Chrome", brand: "chrome", hint: fr ? "18 onglets" : "18 tabs", ramGb: 4.18, cpuPct: 16.4, gpuPct: 12, pids: [101], protected: false },
      { id: "docker", name: "Docker Desktop", brand: "docker", hint: fr ? "3 conteneurs" : "3 containers", ramGb: 3.12, cpuPct: 11.2, gpuPct: 2, pids: [102], protected: false },
      { id: "figma", name: "Figma", brand: "figma", hint: fr ? "4 fichiers" : "4 files", ramGb: 1.94, cpuPct: 7.1, gpuPct: 8, pids: [103], protected: false },
      { id: "vscode", name: "Visual Studio Code", brand: "vscode", hint: fr ? "2 fenêtres" : "2 windows", ramGb: 1.48, cpuPct: 6.2, gpuPct: 2, pids: [104], protected: false },
      { id: "slack", name: "Slack", brand: "slack", hint: fr ? "En arrière-plan" : "Background", ramGb: 0.92, cpuPct: 2.4, gpuPct: 1, pids: [105], protected: false },
      { id: "sys", name: win ? "Windows DWM" : "WindowServer", brand: win ? "windows" : "macos", hint: fr ? "Système" : "System", ramGb: 0.86, cpuPct: 4.1, gpuPct: 6, pids: [1], protected: true },
    ],
  };
}

export function demoDiskStatus(lang: "fr" | "en"): DiskStatus {
  const os = detectBrowserOs(), win = os === "windows", fr = lang === "fr";
  const root: DiskNode = {
    id: "root", name: win ? (fr ? "Disque local (C:)" : "Local Disk (C:)") : "Macintosh HD", brand: "ssd", tone: "ink", gb: 396.4,
    children: [
      {
        id: "media", name: fr ? "Médias" : "Media", brand: "media", tone: "steel", gb: 138.2,
        children: [
          { id: "photos", name: "Photos", brand: "photos", tone: "steel", gb: 74.6 },
          { id: "videos", name: fr ? "Vidéos 4K" : "4K Videos", brand: "media", tone: "steel", gb: 46.8 },
          { id: "audio", name: fr ? "Audio & Exports" : "Audio & Exports", brand: "media", tone: "steel", gb: 16.8 },
        ],
      },
      {
        id: "apps", name: "Applications", brand: "apps", tone: "forest", gb: 92.4,
        children: [
          { id: "xcode", name: win ? "Visual Studio" : "Xcode", brand: win ? "vscode" : "xcode", tone: "forest", gb: 34.2 },
          { id: "docker-app", name: "Docker Desktop", brand: "docker", tone: "forest", gb: 26.8 },
          { id: "chrome-app", name: "Google Chrome", brand: "chrome", tone: "forest", gb: 14.4 },
          { id: "figma-app", name: "Figma", brand: "figma", tone: "forest", gb: 17.0 },
        ],
      },
      {
        id: "caches", name: fr ? "Caches Dev" : "Dev Caches", brand: "dev", tone: "amber", gb: 64.5,
        children: [
          { id: "xcode-dd", name: win ? "Windows Temp" : "Xcode DerivedData", brand: win ? "windows" : "xcode", tone: "amber", gb: 28.4, purgeId: win ? "win-temp" : "xcode-dd" },
          { id: "cargo-cache", name: "Rust .cargo cache", brand: "rust", tone: "amber", gb: 14.2, purgeId: "cargo-cache" },
          { id: "npm-cache", name: "npm _cacache", brand: "node", tone: "amber", gb: 12.6, purgeId: "npm-cache" },
          { id: "brew-cache", name: win ? "NuGet cache" : "Homebrew cache", brand: win ? "dev" : "brew", tone: "amber", gb: 9.3, purgeId: win ? "nuget-cache" : "brew-cache" },
        ],
      },
      {
        id: "downloads", name: fr ? "Téléchargements" : "Downloads", brand: "downloads", tone: "terra", gb: 34.8,
        children: [
          { id: "dl:SDK_Install.dmg", name: win ? "SDK_Setup.msi" : "SDK_Install.dmg", brand: "dmg", tone: "terra", gb: 11.4, purgeId: "dl:SDK_Install.dmg" },
          { id: "dl:Archive_Raw.zip", name: "Archive_Raw.zip", brand: "zip", tone: "terra", gb: 8.6, purgeId: "dl:Archive_Raw.zip" },
          { id: "dl-rest", name: fr ? "Documents & PDF" : "Documents & PDF", brand: "downloads", tone: "terra", gb: 14.8 },
        ],
      },
      {
        id: "system",
        name: win ? (fr ? "Système & Fichiers" : "System & Files") : (fr ? "Système & Biblio." : "System & Library"),
        brand: win ? "windows" : "macos", tone: "ink", gb: 66.5, locked: !win,
      },
    ],
  };
  const reclaimable: ReclaimItem[] = [
    { id: win ? "win-temp" : "xcode-dd", name: win ? "Windows Temp" : "Xcode DerivedData", brand: win ? "windows" : "xcode", path: win ? "%LOCALAPPDATA%\\Temp" : "~/Library/Developer/Xcode/DerivedData", gb: 28.4, action: "purge_cache" },
    { id: "cargo-cache", name: "Rust .cargo cache", brand: "rust", path: "~/.cargo/registry/cache", gb: 14.2, action: "purge_cache" },
    { id: "npm-cache", name: "npm _cacache", brand: "node", path: "~/.npm/_cacache", gb: 12.6, action: "purge_cache" },
    { id: "dl:SDK_Install.dmg", name: win ? "SDK_Setup.msi" : "SDK_Install.dmg", brand: "dmg", path: "~/Downloads", gb: 11.4, action: "trash_file" },
    { id: win ? "nuget-cache" : "brew-cache", name: win ? "NuGet cache" : "Homebrew cache", brand: win ? "dev" : "brew", path: win ? "~/.nuget/packages" : "~/Library/Caches/Homebrew", gb: 9.3, action: "purge_cache" },
  ];
  return { mode: "demo", os, volume: root.name, totalGb: 494.4, usedGb: 396.4, freeGb: 98.0, usedPct: 80, tccLocked: !win, root, reclaimable };
}

export async function fetchSystemStatus(lang: "fr" | "en", signal?: AbortSignal): Promise<SystemStatus> {
  if (Date.now() < bridgeDeadUntil) return demoSystemStatus(lang);
  try {
    const res = await fetch("/api/system/status", { signal, cache: "no-store" });
    if (!res.ok) { bridgeDeadUntil = Date.now() + 20_000; return demoSystemStatus(lang); }
    const data = (await res.json()) as Partial<SystemStatus> & { ok?: boolean };
    if (!data.ok || !Array.isArray(data.processes)) return demoSystemStatus(lang);
    return {
      mode: "native", os: data.os ?? "macos", machine: data.machine ?? "Machine",
      memTotalGb: Number(data.memTotalGb ?? 8), memUsedGb: Number(data.memUsedGb ?? 4),
      memPct: Number(data.memPct ?? 50), swapUsedGb: Number(data.swapUsedGb ?? 0),
      cpuPct: Number(data.cpuPct ?? 12), cpuCores: Number(data.cpuCores ?? 8),
      gpuPct: Number(data.gpuPct ?? 0), processes: data.processes,
    };
  } catch (err) {
    if (!isAbortError(err, signal)) bridgeDeadUntil = Date.now() + 20_000;
    return demoSystemStatus(lang);
  }
}

export async function killSystemProcess(pids: readonly number[]): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/system/kill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pids }) });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(res.ok && data.ok), error: data.error };
  } catch {
    return { ok: false, error: "network" };
  }
}

export async function fetchDiskStatus(lang?: "fr" | "en", signal?: AbortSignal): Promise<DiskStatus> {
  const effLang = resolveDiskLang(lang);
  if (Date.now() < bridgeDeadUntil) return demoDiskStatus(effLang);
  try {
    const res = await fetch(`/api/system/disk?lang=${encodeURIComponent(effLang)}`, { signal, cache: "no-store" });
    if (!res.ok) { bridgeDeadUntil = Date.now() + 20_000; return demoDiskStatus(effLang); }
    const data = (await res.json()) as Partial<DiskStatus> & { ok?: boolean };
    if (!data.ok || !data.root) return demoDiskStatus(effLang);
    return localizeDiskStatus({
      mode: "native", os: data.os ?? "macos", volume: data.volume ?? "Disk",
      totalGb: Number(data.totalGb ?? 500), usedGb: Number(data.usedGb ?? 300),
      freeGb: Number(data.freeGb ?? 200), usedPct: Number(data.usedPct ?? 60),
      tccLocked: Boolean(data.tccLocked), root: data.root,
      reclaimable: Array.isArray(data.reclaimable) ? data.reclaimable : [],
    }, effLang);
  } catch (err) {
    if (!isAbortError(err, signal)) bridgeDeadUntil = Date.now() + 20_000;
    return demoDiskStatus(effLang);
  }
}

export async function purgeDiskTargets(ids: readonly string[]): Promise<{ ok: boolean; freedGb?: number; error?: string }> {
  try {
    const res = await fetch("/api/system/disk/purge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
    const data = (await res.json()) as { ok?: boolean; freedGb?: number; error?: string };
    return { ok: Boolean(res.ok && data.ok), freedGb: data.freedGb, error: data.error };
  } catch {
    return { ok: false, error: "network" };
  }
}
