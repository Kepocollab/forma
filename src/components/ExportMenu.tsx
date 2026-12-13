import { Braces, Copy, Download, FileDown, Link2 } from "lucide-react";
import { useId } from "react";
import { getChromeCopy } from "@/components/chromeCopy";
import type { ContextLang } from "@/context/types";
import type { ExportKind } from "@/hooks/sessionHelpers";

export type { ExportKind } from "@/hooks/sessionHelpers";

export function ExportMenu({ onExport, onBackup, summaryOnly, lang = "en", hasNote, noteInBrief, filename }: {
  hasNote?: boolean; noteInBrief?: boolean; filename?: string;
  onExport?: (kind: ExportKind) => void; onBackup: () => void; summaryOnly?: boolean; lang?: ContextLang;
}) {
  const copy = getChromeCopy(lang);
  const fr = lang === "fr";
  const id = useId();
  const note = hasNote && noteInBrief ? fr ? "note incluse" : "includes note" : fr ? "sans la note" : "no note";
  const items = [
    { kind: "copy-share-link" as const, label: copy.copyShareLink, Icon: Link2 },
    { kind: "copy" as const, label: copy.copyMarkdown, Icon: Copy },
    { kind: "download-markdown" as const, label: copy.downloadMd, Icon: FileDown },
    { kind: "download-openui" as const, label: copy.downloadOpenUi, Icon: Braces },
  ].filter(({ kind }) => !summaryOnly || kind === "copy" || kind === "download-markdown");
  return <div data-testid="space-export-panel">
    {!summaryOnly && <p className="fs-caption" id={id+"link"}>
      {fr ? "Toute personne ayant ce lien peut lire l’outil et ses valeurs" : "Anyone with this link can see the tool and its values"}
      {hasNote ? fr ? ", note incluse." : ", including the note." : "."}
    </p>}
    {items.map(({ kind, label, Icon }) => {
      const description = kind === "copy-share-link" ? "link" : kind === "download-openui" ? "code" : "summary";
      return <div key={kind} role="none">
        {kind === "copy" && <p className="fs-caption" id={id+"summary"}>
          {fr ? "Résumé sans fichiers joints" : "Brief without attachments"}{hasNote ? " · " + note : ""}
        </p>}
        {kind === "download-openui" && <p className="fs-caption" id={id+"code"}>
          {fr ? "Code et valeurs, sans la note." : "Code and values only, no note."}
        </p>}
        <button className="fs-item" role="menuitem" type="button" aria-describedby={id+description} onClick={() => onExport?.(kind)}>
          <Icon size={16}/>{label}
        </button>
      </div>;
    })}
    <hr/>
    <p className="fs-caption [overflow-wrap:anywhere]" id={id+"backup"}>
      <strong>{filename ? filename + ".forma" : ".forma"}</strong>
      {fr ? " contient valeurs, notes et brouillons en clair. Les pièces jointes restent ici." :
        " stores values, notes and drafts in plain text. Attachments stay here."}
    </p>
    <button type="button" role="menuitem" className="fs-item" aria-describedby={id+"backup"} onClick={onBackup} data-testid="save-backup">
      <Download size={16}/>{fr ? "Sauvegarder cet espace" : "Back up this space"}
    </button>
  </div>;
}
