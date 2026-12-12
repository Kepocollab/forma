import { Braces, Copy, Download, FileDown, Link2 } from "lucide-react";
import { getChromeCopy } from "@/components/chromeCopy";
import type { ContextLang } from "@/context/types";
import type { ExportKind } from "@/hooks/sessionHelpers";

export type { ExportKind } from "@/hooks/sessionHelpers";

export function ExportMenu({ onExport, onBackup, summaryOnly, lang = "en" }: {
  onExport?: (kind: ExportKind) => void; onBackup: () => void; summaryOnly?: boolean; lang?: ContextLang;
}) {
  const copy = getChromeCopy(lang);
  const fr = lang === "fr";
  const items = [
    { kind: "copy-share-link" as const, label: copy.copyShareLink, Icon: Link2 },
    { kind: "copy" as const, label: copy.copyMarkdown, Icon: Copy },
    { kind: "download-markdown" as const, label: copy.downloadMd, Icon: FileDown },
    { kind: "download-openui" as const, label: copy.downloadOpenUi, Icon: Braces },
  ].filter(({ kind }) => !summaryOnly || kind === "copy" || kind === "download-markdown");
  return <div data-testid="space-export-panel">
    {summaryOnly && <p className="fs-caption">{fr ? "Le résumé reprend les résultats, sans joindre tes fichiers." : "The brief includes your results and no attachments."}</p>}
    {items.map(({ kind, label, Icon }) => <button key={kind} className="fs-item" role="menuitem" type="button" onClick={() => onExport?.(kind)}>
      <Icon size={16}/>{label}
    </button>)}
    <button type="button" className="fs-item fs-divider" onClick={onBackup} data-testid="save-backup">
      <Download size={16}/>{fr ? "Sauvegarder cet espace" : "Back up this space"}
    </button>
    <p className="fs-caption">{fr ? "Le fichier privé .forma contient tes valeurs, notes et brouillons en clair. Les documents joints restent ici." :
      "This private .forma file saves values, notes and drafts in plain text. Attached files stay here."}</p>
  </div>;
}
