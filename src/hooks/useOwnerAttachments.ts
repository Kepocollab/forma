import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { importLocalFile, loadWorkspaceContext, type ImportedSourceResult } from "@/context/sources";
import type { WorkspaceContextRecord } from "@/context/types";
import { reattachOriginal } from "./reattachSource";
import type { useFormaSession } from "./useFormaSession";
import { attachmentDestination, createPendingAttachments, readAttachmentBase, serialAttachmentReads } from "./attachmentOwner";

type Session = ReturnType<typeof useFormaSession>;
type Ports = {
  session: Session; activeId: string; records: RefObject<Record<string, WorkspaceContextRecord>>;
  remember: (record: WorkspaceContextRecord) => void; save: (record: WorkspaceContextRecord) => void;
  appendHome: (result: ImportedSourceResult) => void;
  evaluateWorkspace: (owner: string, result: ImportedSourceResult) => boolean;
};

export function useOwnerAttachments(ports: Ports) {
  const latest = useRef(ports);
  latest.current = ports;
  const retired = useRef(new Map<string, number>());
  const [pending] = useState(createPendingAttachments);
  const generation = (id: string) => retired.current.get(id) ?? 0;
  const notify = useCallback((fr: string, en: string) => {
    const { session } = latest.current;
    session.notify(/"fr"/.test(session.code) || globalThis.navigator?.language.startsWith("fr") ? fr : en);
  }, []);
  const ensureContext = useCallback(async (id: string, available: () => boolean) => {
    const base = await readAttachmentBase(id, {
      mayAttach: available,
      current: key => latest.current.records.current[key],
      load: key => loadWorkspaceContext(key, { requireReadable: true }),
    });
    if (!base || !available()) return false;
    if (!latest.current.records.current[id]) latest.current.remember(base);
    return true;
  }, []);
  useEffect(() => {
    const id = ports.activeId;
    if (!id) return;
    let active = true;
    const initial = generation(id);
    void ensureContext(id, () => active && generation(id) === initial).catch(() => undefined);
    return () => { active = false; };
  }, [ensureContext, ports.activeId]);

  const ownerAtStart = attachmentDestination(ports.session.showHome, ports.activeId);
  const epochAtStart = ownerAtStart ? generation(ownerAtStart) : 0;
  const editable = (owner: string, epoch: number) => {
    const session = latest.current.session;
    const item = session.currentWorkspace(owner);
    return generation(owner) === epoch && Boolean(item?.code && item.status !== "locked" && !item.run &&
      session.registry.get(owner)?.phase !== "streaming");
  };
  async function accept(result: ImportedSourceResult, owner: string, epoch: number) {
    if (result.source.ownerWorkspaceId !== owner) return;
    if (owner === "draft") {
      latest.current.appendHome(result);
      return;
    }
    const available = () => editable(owner, epoch);
    try {
      if (await ensureContext(owner, available) && available()) {
        latest.current.evaluateWorkspace(owner, result);
        return;
      }
    } catch {
      notify("Sources précédentes illisibles. Le fichier n’a pas été ajouté.", "Previous sources could not be read. The file was not added.");
      return;
    }
    notify("L’espace choisi n’est plus disponible. Le fichier n’a pas été ajouté.", "The original space is unavailable. The file was not added.");
  }

  return {
    reading: () => ownerAtStart !== null && pending.reading(ownerAtStart),
    addFiles: (files: FileList) => {
      if (!ownerAtStart || !files.length) return;
      const done = pending.begin(ownerAtStart);
      void serialAttachmentReads(Array.from(files), ownerAtStart, importLocalFile, (result, owner) => accept(result, owner, epochAtStart),
        () => notify("Impossible de lire ce fichier.", "Could not read this file.")).finally(done);
    },
    addPrepared: (result: ImportedSourceResult) => {
      if (ownerAtStart) void accept(result, ownerAtStart, epochAtStart);
    },
    reattach: (sourceId: string, file?: File) => {
      if (!ownerAtStart || ownerAtStart === "draft" || !file) return;
      const owner = ownerAtStart;
      const done = pending.begin(owner);
      void reattachOriginal({
        workspaceId: owner, sourceId, file, read: importLocalFile,
        mayAttach: () => editable(owner, epochAtStart),
        current: id => latest.current.records.current[id],
        save: record => latest.current.save(record),
      }).then(result => {
        if (result.status === "different") {
          notify("Ce n’est pas la source d’origine. Ajoute ce fichier comme nouvelle source.", "This is not the original document. Add it as a new source.");
        } else if (result.status === "obsolete") {
          notify("L’espace ou la source a changé. Rien n’a été remplacé.", "The space or source changed. Nothing was replaced.");
        } else if (result.status === "unreadable") {
          notify(result.detail || "Impossible de lire ce fichier.", result.detail || "Could not read this file.");
        } else if (result.reviewSelection) {
          notify("Source rattachée. Sélectionne les passages utiles.", "Source reattached. Select the passages you need.");
        } else notify("Source rattachée.", "Source reattached.");
      }).catch(() => notify("Impossible de rattacher ce fichier.", "Could not reattach this file.")).finally(done);
    },
    retire: (id: string) => retired.current.set(id, generation(id) + 1),
  };
}
