import type { LocalSource, SourceExcerpt } from "@/context/types";
import type { DesktopFileNode } from "./desktopTypes";
export const DESKTOP_FILE_MIME = "application/x-forma-desktop-file";
export interface DesktopToolContext { matchedNames: string[]; contextBlock: string; }
const STOP_WORDS = new Set(
  "les des une dans sur pour avec sans que qui quoi est sont mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs cet cette ces aux par pas plus mais comme fait fais peux peut veux voir voici voila tout tous toute toutes bien tres deja encore juste quel quelle quels quelles combien quand comment pourquoi celui celle ceux celles nous vous ils elles moi toi eux aussi entre sous vers chez faut avoir etre suis es sommes etes avait avaient aura the and for with from this that these those have has had are was were you your yours can could would should will just about into over under what which who whom whose when where why how much many does did say says said tell show list open read give need want make create using use based help please explain summarize summary translate merci bonjour salut resume resumer synthese explique expliquer analyse analyser cree creer ecris ecrire redige rediger fais faire genere generer prepare preparer besoin aide fichier fichiers dossier dossiers file files folder folders document documents image images photo photos projet projets project projects note notes bureau desktop telechargement telechargements download downloads corbeille trash md txt csv html pdf url png".split(/\s+/),
);
const FOLDER_ALIASES: readonly { id: string; tokens: readonly string[]; phrases?: readonly string[] }[] = [
  { id: "downloads", tokens: ["downloads", "download", "telechargements", "telechargement"] },
  { id: "documents", tokens: ["documents"] },
  { id: "desktop", tokens: ["bureau", "desktop"] },
  { id: "pictures", tokens: ["images", "image", "pictures", "picture", "photos", "photo"] },
  { id: "doc-projets", tokens: ["projets", "projet", "projects", "project"] },
  { id: "doc-notes", tokens: ["notes", "note"] },
  { id: "trash", tokens: ["corbeille", "trash"], phrases: ["recycle bin"] },
];
const ALIAS_TOKENS = new Set(FOLDER_ALIASES.flatMap((entry) => entry.tokens));
const GENERIC_REF = new Set(["dossier", "dossiers", "fichier", "fichiers", "file", "files", "folder", "folders"]);
const INLINE_AMOUNT_RE = /(?:[$€£]\s*\d|\d\s*(?:[$€£]|eur|euros?|usd|dollars?|gbp))/i;
const EXPLICIT_FILE_RE = /\b(?:fichier|fichiers|file|files|csv|txt|md|pdf|dossier|dossiers|folder|folders|documents?|downloads?|telechargements?|bureau|desktop|q4|spreadsheet|tableur)\b/i;
const MIME_BY_EXT: Record<NonNullable<DesktopFileNode["ext"]>, string> = {
  md: "text/markdown", txt: "text/plain", csv: "text/csv", html: "text/html",
  pdf: "application/pdf", url: "text/plain", png: "image/png",
};
const normalize = (value: string): string => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function directNameMatch(norm: string, rawName: string): boolean {
  const name = normalize(rawName);
  if (!name) return false;
  if (norm.includes(name)) return true;
  const stem = name.slice(0, Math.max(0, name.lastIndexOf(" "))).trim() || name;
  return stem.length >= 3 && norm.includes(stem);
}
function hasReference(norm: string, tokens: ReadonlySet<string>, nodes: readonly DesktopFileNode[]): boolean {
  for (const token of tokens) if (ALIAS_TOKENS.has(token) || GENERIC_REF.has(token)) return true;
  if (norm.includes("recycle bin")) return true;
  for (const node of nodes) {
    if (node.kind !== "file") continue;
    if (directNameMatch(norm, node.name)) return true;
    for (const part of normalize(node.name).split(" ")) if (part.length >= 3 && tokens.has(part)) return true;
  }
  return false;
}
function detectTargetFolders(norm: string, tokens: ReadonlySet<string>, present: ReadonlySet<string>): string[] {
  const found: string[] = [];
  for (const alias of FOLDER_ALIASES) {
    if (!present.has(alias.id)) continue;
    const hit = alias.tokens.some((token) => tokens.has(token)) || (alias.phrases?.some((phrase) => norm.includes(phrase)) ?? false);
    if (hit && !found.includes(alias.id)) found.push(alias.id);
  }
  return found;
}
function isWithinFolder(node: DesktopFileNode, folderIds: readonly string[], byId: ReadonlyMap<string, DesktopFileNode>): boolean {
  let parentId = node.parentId;
  for (let depth = 0; parentId && depth < 24; depth += 1) {
    if (folderIds.includes(parentId)) return true;
    parentId = byId.get(parentId)?.parentId ?? null;
  }
  return false;
}
function scoreFile(node: DesktopFileNode, norm: string, words: readonly string[], inTarget: boolean): number {
  const name = normalize(node.name), parts = name.split(" ");
  let score = directNameMatch(norm, node.name) ? 10 : 0;
  for (const word of words) score += parts.includes(word) ? 6 : word.length >= 4 && name.includes(word) ? 3 : 0;
  const head = normalize((node.content ?? node.url ?? "").slice(0, 240));
  if (head) for (const word of words) if (head.includes(word)) score += 3;
  return score > 0 && inTarget ? score + 4 : score;
}
/* Valid PNG placeholder for desk images, encoded synchronously (no canvas round-trip). */
const PNG_MAGIC = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) { let c = i; for (let bit = 0; bit < 8; bit += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); table[i] = c >>> 0; }
  return table;
})();
function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i += 1) crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0);
  return (crc ^ 0xffffffff) >>> 0;
}
function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length; i += 1) { a = (a + (bytes[i] ?? 0)) % 65521; b = (b + a) % 65521; }
  return ((b << 16) | a) >>> 0;
}
function concatBytes(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length), false);
  return out;
}
function parseAccent(hex: string | undefined, art: DesktopFileNode["art"]): [number, number, number] {
  const clean = (hex ?? "").replace("#", "");
  if (/^[0-9a-f]{6}$/i.test(clean)) return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
  return art === "bloom-dark" ? [44, 110, 155] : art === "wireframe" ? [175, 192, 206] : [140, 199, 242];
}
function buildPlaceholderPng(node: DesktopFileNode): Uint8Array<ArrayBuffer> {
  const width = 96, height = 72, [r, g, b] = parseAccent(node.accent, node.art);
  const raw = new Uint8Array(height * (1 + width * 3));
  let cursor = 0;
  for (let y = 0; y < height; y += 1) {
    raw[cursor++] = 0;
    for (let x = 0; x < width; x += 1) {
      const u = x / (width - 1), v = y / (height - 1);
      const glow = Math.max(0, 1 - Math.hypot(u - 0.62, v - 0.4) * 1.6);
      const vignette = 1 - 0.22 * Math.max(0, (u - 0.5) ** 2 + (v - 0.5) ** 2 - 0.1);
      const mix = (0.18 + 0.5 * glow) * vignette;
      raw[cursor++] = Math.round(r + (255 - r) * mix); raw[cursor++] = Math.round(g + (255 - g) * mix); raw[cursor++] = Math.round(b + (255 - b) * mix);
    }
  }
  const zlib = new Uint8Array(raw.length + 11);
  zlib[0] = 0x78; zlib[1] = 0x01; zlib[2] = 0x01;
  zlib[3] = raw.length & 0xff; zlib[4] = (raw.length >>> 8) & 0xff;
  zlib[5] = (~raw.length) & 0xff; zlib[6] = ((~raw.length) >>> 8) & 0xff;
  zlib.set(raw, 7);
  const sum = adler32(raw), tail = 7 + raw.length;
  zlib[tail] = (sum >>> 24) & 0xff; zlib[tail + 1] = (sum >>> 16) & 0xff; zlib[tail + 2] = (sum >>> 8) & 0xff; zlib[tail + 3] = sum & 0xff;
  const ihdr = new Uint8Array(13), view = new DataView(ihdr.buffer);
  view.setUint32(0, width, false); view.setUint32(4, height, false); ihdr[8] = 8; ihdr[9] = 2;
  return concatBytes([PNG_MAGIC, pngChunk("IHDR", ihdr), pngChunk("IDAT", zlib), pngChunk("IEND", new Uint8Array(0))]);
}
export function desktopFileNodeToFile(node: DesktopFileNode): File {
  const ext = node.ext ?? "txt";
  if (ext === "png") return new File([buildPlaceholderPng(node)], node.name, { type: "image/png", lastModified: Date.now() });
  return new File([node.content ?? node.url ?? ""], node.name, { type: MIME_BY_EXT[ext], lastModified: Date.now() });
}
/* On-demand desktop context: < 0.5 ms, only mentioned files/folders are read. */
export function resolveDesktopToolContext(prompt: string, nodes: readonly DesktopFileNode[] | undefined, lang: "fr" | "en"): DesktopToolContext | null {
  if (!nodes || nodes.length === 0) return null;
  const norm = normalize(prompt);
  if (!norm) return null;
  const tokens = new Set(norm.split(" "));
  if (!hasReference(norm, tokens, nodes)) return null;
  const hasDirectFile = nodes.some((node) => node.kind === "file" && directNameMatch(norm, node.name));
  if (!hasDirectFile && INLINE_AMOUNT_RE.test(prompt) && !EXPLICIT_FILE_RE.test(norm)) return null;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const targetFolders = detectTargetFolders(norm, tokens, new Set(byId.keys()));
  const words = [...tokens].filter((token) => token.length >= 3 && !STOP_WORDS.has(token) && !ALIAS_TOKENS.has(token) && !GENERIC_REF.has(token));
  const inTarget = (node: DesktopFileNode): boolean => targetFolders.length > 0 && isWithinFolder(node, targetFolders, byId);
  const matched = nodes.filter((node) => node.kind === "file")
    .map((node) => ({ node, score: scoreFile(node, norm, words, inTarget(node)) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name));
  const direct = matched.filter((entry) => directNameMatch(norm, entry.node.name));
  const focused = direct.length > 0 ? direct : targetFolders.length > 0 ? matched.filter((entry) => inTarget(entry.node)) : matched;
  if (focused.length > 0) {
    const blocks: string[] = [], matchedNames: string[] = [];
    let remaining = 2800;
    for (const { node } of focused.slice(0, 2)) {
      const folder = (node.parentId ? byId.get(node.parentId)?.name ?? node.parentId : "") || (lang === "fr" ? "Bureau" : "Desktop");
      const header = `[OUTIL BUREAU · Fichier lu: ${node.name} (${folder})]\n`;
      const sep = blocks.length > 0 ? 2 : 0, room = remaining - sep - header.length;
      if (room <= 16) break;
      const raw = (node.content ?? node.url ?? "").trim();
      const fallback = node.ext === "png"
        ? (lang === "fr" ? `[Image PNG du bureau · ${node.sizeLabel ?? "image"}]` : `[Desktop PNG image · ${node.sizeLabel ?? "image"}]`)
        : (lang === "fr" ? "(fichier vide)" : "(empty file)");
      const content = raw || fallback, body = content.length > room ? `${content.slice(0, room - 1)}…` : content;
      blocks.push(header + body);
      matchedNames.push(node.name);
      remaining -= sep + header.length + body.length;
    }
    if (blocks.length > 0) return { matchedNames, contextBlock: blocks.join("\n\n") };
  }
  if (targetFolders.length === 0) return null;
  const sections: string[] = [], listed: string[] = [];
  let remaining = 2800;
  for (const folderId of targetFolders) {
    const folder = byId.get(folderId);
    if (!folder) continue;
    const files = nodes.filter((node) => node.kind === "file" && node.parentId === folderId);
    const lines = files.map((file) => {
      const raw = (file.content ?? file.url ?? "").split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
      const preview = raw.length > 80 ? `${raw.slice(0, 79)}…` : raw;
      const meta = [file.sizeLabel, preview].filter(Boolean).join(" · ");
      listed.push(file.name);
      return `- ${file.name}${meta ? ` (${meta})` : ""}`;
    });
    if (lines.length === 0) lines.push(lang === "fr" ? "- (dossier vide)" : "- (empty folder)");
    const sep = sections.length > 0 ? 2 : 0, room = remaining - sep;
    if (room <= 24) break;
    const block = `[OUTIL BUREAU · Dossier: ${folder.name}]\n${lines.join("\n")}`;
    const trimmed = block.length > room ? `${block.slice(0, room - 1)}…` : block;
    sections.push(trimmed);
    remaining -= sep + trimmed.length;
  }
  return sections.length > 0 ? { matchedNames: listed, contextBlock: sections.join("\n\n") } : null;
}
/* Compact context from attached sources (max 2000 chars total). */
type SourceWithExcerpt = LocalSource & { raw?: string; excerpt?: string };
export function buildAttachedSourceContext(sources: readonly LocalSource[] | undefined, excerpts: readonly SourceExcerpt[] | undefined): string {
  if (!sources || sources.length === 0) return "";
  const blocks: string[] = [];
  let budget = 2000;
  for (const source of sources) {
    if (budget <= 40) break;
    const rich = source as SourceWithExcerpt;
    const picked = excerpts?.filter((item) => item.sourceId === source.id && item.selected && item.text.trim()).map((item) => item.text.trim()).join("\n") ?? "";
    const raw = (rich.excerpt || rich.raw || picked || source.rawText || "").trim();
    if (!raw) continue;
    const header = `[SOURCE JOINTE · ${source.title}]\n`;
    const sep = blocks.length > 0 ? 2 : 0, room = budget - sep - header.length;
    if (room <= 24) break;
    const body = raw.length > room ? `${raw.slice(0, room - 1)}…` : raw;
    blocks.push(header + body);
    budget -= sep + header.length + body.length;
  }
  return blocks.join("\n\n");
}
