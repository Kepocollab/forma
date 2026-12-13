import { AtSign } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { WorkspaceMentionMenu } from "@/components/context/WorkspaceMentionChooser";
import type { ContextLang } from "@/context/types";
import { readCheckedMirror } from "@/engine/workspaceStore";
import { toMentionItems } from "@/hooks/contextWorkspaceHelpers";
import type { useFormaSession } from "@/hooks/useFormaSession";
import type { FieldDesk } from "./fieldDesk";
import { localChoices, prepareForField, takeValue, type PickupTarget } from "./localPickup";
import { capturePickupTrace, playPickupTrace } from "./fieldPickupMotion";
import type { WorkspaceFact } from "@/context/sources/visibleFacts";
import "./fieldPickup.css";

type Props={session:ReturnType<typeof useFormaSession>;desk:FieldDesk;lang:ContextLang};
type OpenChoice=PickupTarget & {anchor:HTMLButtonElement};

/** This is an action on a particular field, never a global clipboard or an AI request. */
export function FieldPickup({session,desk,lang}:Props) {
  useSyncExternalStore(desk.subscribe,desk.version,desk.version);
  const [request,open]=useState<OpenChoice>();
  const id=session.activeWorkspaceId;
  const handoff=useRef<()=>void>(undefined);
  useLayoutEffect(()=>()=>handoff.current?.(),[id]);
  const field=desk.target;
  const seat=field?.seat;
  const choices=useMemo(()=>toMentionItems(session.workspaces.filter(ws=>!ws.run),id),
    [session.workspaces,id]);
  const active=field && field.id===id && (field.draft || field.measurement) && seat?.isConnected && !session.showHome &&
    !session.isStreaming && !desk.get(id) && !session.change.review && choices.length>0;
  const visible=active && request && request.field===field;
  useLayoutEffect(()=>{if (request && !visible) open(undefined);},[request,visible]);
  if (!active || !field || !seat) return null;
  const label=lang==="fr" ? "Insérer depuis un espace dans « "+field.name+" »" : "Insert from a workspace into "+field.name;
  const choose=(anchor:HTMLButtonElement)=>{
    if (request) { open(undefined); return; }
    const recipient=session.currentWorkspace(id);
    if (recipient && recipient.status!=="locked" && recipient.code===session.code && field.current())
      open({field,recipient,anchor});
  };
  function insert(key: string, selection: readonly WorkspaceFact[]) {
    if (!request || !seat || desk.get(id) || session.registry.get(key)?.phase==="streaming") return false;
    const geometry = capturePickupTrace(seat);
    const applied = takeValue(request,selection,{current:desk.target,recipient:session.currentWorkspace(id),
      source:session.currentWorkspace(key),stored:readCheckedMirror(),lang});
    if (applied && geometry) {
      handoff.current?.();
      handoff.current = playPickupTrace(geometry, request.field.value);
    }
    return applied;
  }
  return <>
    {createPortal(<button className="field-pickup forma-press" data-testid="field-pickup"
      type="button" aria-haspopup="dialog" aria-expanded={!!visible} aria-label={label} title={label}
      onMouseDown={e=>{if (field.measurement) e.preventDefault();}}
      onClick={e=>choose(e.currentTarget)}>
      <AtSign size={16} strokeWidth={1.7} aria-hidden />
    </button>,seat)}
    {visible && <WorkspaceMentionMenu open lang={lang} workspaces={choices}
      getFacts={key=>{
        const source=session.currentWorkspace(key);
        const facts=source && key!==id && session.registry.get(key)?.phase!=="streaming" ? localChoices(source,lang) : [];
        return field.measurement ? facts.filter(f=>/^[+−-]?\s*\d/u.test(f.value.trim())) : facts;
      }}
      pickup={{anchor:request.anchor,name:field.name,current:field.measurement?.display ?? field.value,
        preview:field.measurement?.preview,project:item=>prepareForField(field,item,lang)}}
      onSelect={insert}
      onClose={()=>{
        if (field.measurement && document.activeElement===request.anchor && field.current()) field.focus();
        open(undefined);
      }} />}
  </>;
}
