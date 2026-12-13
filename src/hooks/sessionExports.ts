import { buildMarkdownExport, downloadTextFile } from "@/engine/exportSurface";
import { prepareOpenUiExport } from "@/engine/openuiImport";
import { buildShareUrl, ShareLinkOwnershipError, ShareLinkSizeError } from "@/engine/shareLink";
import { isPrivateWorkspace, type SavedWorkspace } from "@/engine/workspaceStore";
import { applyStateOverridesToCode, slugifyFilename, type ExportKind } from "./sessionHelpers";

export type ExportGuard = (id: string, kind: ExportKind, content: string) => { allowed: boolean; notice?: string };

/** Check exactly the content being copied before allowing it to leave the workspace. */
export async function exportWorkspaceBundle(
  workspace: SavedWorkspace, kind: ExportKind, guard: ExportGuard | null, notify: (message: string) => void,
) {
  const local = isPrivateWorkspace(workspace);
  const fr = /\bfr\b/.test(workspace.code);
  const share = kind === "copy-share-link";
  const code = kind === "download-openui";
  if (local && (share || code)) {
    notify(fr ? "Seul le résumé de cet espace local est exportable." : "Only a summary can be exported from a local workspace.");
    return;
  }
  const { id, title, scenarioId, state, note } = workspace;
  let content: string;
  try {
    if (share) content = await buildShareUrl({ title, scenarioId, code: workspace.code, state, ...(note ? { note } : {}) });
    else if (code) {
      const file = prepareOpenUiExport(applyStateOverridesToCode(workspace.code, state));
      if (!file) throw new Error("Cannot reopen this workspace.");
      content = file;
    } else content = buildMarkdownExport(workspace);
  } catch (error) {
    if (share && error instanceof ShareLinkSizeError) {
      notify(fr ? "Lien trop volumineux pour inclure toutes tes modifications. Ton espace est intact."
        : "A complete link would be too large. Your workspace is unchanged.");
    } else if (share && error instanceof ShareLinkOwnershipError) {
      notify(fr ? "Lien non créé : certaines modifications ne sont pas rattachées à un outil visible. Ton espace est intact."
        : "No link created: some edits do not belong to a visible tool. Your workspace is unchanged.");
    } else {
      notify(fr ? "Impossible de préparer l’export." : "Unable to prepare the export.");
    }
    return;
  }
  const check = guard?.(id, kind, content);
  if (check && !check.allowed) {
    notify(check.notice || (fr ? "Export bloqué. Des données privées sont exclues." : "Export blocked. Private information excluded."));
    return;
  }
  const derivedNotice = check?.allowed ? check.notice : undefined;
  if (kind === "copy" || share) {
    try {
      await navigator.clipboard.writeText(content);
      notify(share ? fr ? "Lien copié" : "Copied share link" : fr ? "Résumé copié" : "Copied Markdown brief");
      if (derivedNotice) notify(derivedNotice);
    } catch {
      notify(fr ? "Copie impossible. Téléchargez le résumé." : "Could not copy. Download the brief instead.");
    }
    return;
  }
  const filename = `${slugifyFilename(title)}.${code ? "openui" : "md"}`;
  downloadTextFile(filename, content, code ? "text/plain;charset=utf-8" : "text/markdown;charset=utf-8");
  notify(`${fr ? "Exporté" : "Exported"} · ${filename}`);
  if (derivedNotice) notify(derivedNotice);
}
