import { useMemo, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fetchLiveStatus } from "@/engine/liveClient";
import { destinationLabel } from "@/engine/liveShared";
import type { useFormaSession } from "@/hooks/useFormaSession";
import { available, FieldDesk, oneLine, type FieldOwner, type FieldSlip, type FieldView } from "./fieldDesk";
import { FieldContext, FieldOwnerContext } from "./useWritingField";
import { FieldPickup } from "./FieldPickup";
import { ChangeDialog } from "./ChangeDialog";
import "./fieldQuery.css";

type Session = ReturnType<typeof useFormaSession>;
type Props = { session: Session; lang: "fr" | "en"; children: ReactNode };

export function FieldScope({ session, children, lang, allowReference }: Props & {allowReference:boolean}) {
  const [desk] = useState(() => new FieldDesk());
  const {peerDrafts,refreshFromDisk}=session;
  const refresh=useRef(refreshFromDisk);
  refresh.current=refreshFromDisk;
  useLayoutEffect(()=>{
    const unwatch=peerDrafts.watch(id=>desk.dirtyEditor(id),()=>refresh.current());
    const unlisten=desk.subscribe(peerDrafts.changed);
    return ()=>{unlisten();unwatch();};
  },[desk,peerDrafts]);
  useLayoutEffect(() => {
    const warn=(event:BeforeUnloadEvent)=>{ event.preventDefault(); event.returnValue=true; };
    let active=false;
    const sync=()=>{
      const pending=desk.unsaved();
      if (pending===active) return;
      if (pending) window.addEventListener("beforeunload",warn);
      else window.removeEventListener("beforeunload",warn);
      active=pending;
    };
    const stop=desk.subscribe(sync);
    sync();
    return ()=>{stop();window.removeEventListener("beforeunload",warn);};
  },[desk]);
  useLayoutEffect(() => desk.keepOwners(new Set(session.workspaces.map(w => w.id))), [desk, session.workspaces]);
  useLayoutEffect(() => () => desk.keepOwners(new Set()), [desk]);
  const { activeWorkspaceId:id, liveStatus:status, code, patchCount } = session;
  const localEdit = !session.isStreaming && !session.showHome && session.currentWorkspace(id)?.status !== "locked";
  const peerChanged=peerDrafts.pending(id);
  const writable = session.mode === "live" && localEdit && !peerChanged;
  const owner = useMemo(() => ({ id, status, code, patchCount, writable,localEdit,peerChanged }), [id,status,code,patchCount,writable,localEdit,peerChanged]);
  return <FieldContext.Provider value={desk}>
    <FieldOwnerContext.Provider value={owner}>{children}</FieldOwnerContext.Provider>
    <FieldPickup desk={desk} session={session} lang={lang} />
    {session.change.review && <ChangeDialog session={session} review={session.change.review} fr={lang==="fr"} allowReference={allowReference}/>}
  </FieldContext.Provider>;
}

/** One proposal at the point of use. Detached drafts stay reachable in the dock. */
export function FieldQuery({ session, lang, children }: Props) {
  const desk = useContext(FieldContext)!;
  useSyncExternalStore(desk.subscribe, desk.version, desk.version);
  const id = session.activeWorkspaceId;
  const owner = useContext(FieldOwnerContext)!;
  const field = desk.target?.id === id && !desk.target.measurement ? desk.target : undefined;
  const slip = desk.get(id);
  const fr = lang === "fr";
  if (owner.peerChanged) return null;
  if (session.isStreaming || !slip && (!field || !owner.writable)) return children;
  const rail = field?.rail;
  // An editor closing with inert still owns its rail. Never flash the old
  // action as a second tool in the dock during that exit.
  if (!slip && rail && !rail.isConnected) return null;
  const place = (child:ReactNode) => rail?.isConnected && field &&
    (!slip || slip.address===field.address || !!slip.anchor && slip.anchor.slot===field.draft?.slot)
    ? createPortal(child,rail) : child;
  if (slip) return place(<Proposal key={id} onVerified={session.onVerified} {...{ desk, owner, slip, field, fr }} />);
  if (!field || !oneLine(field.value) || owner.status.available && !available(owner)) return null;
  const label = fr ? "Retoucher " + field.name + " avec l’IA" : "Edit " + field.name + " with AI";
  return place(<div className="field-retouch-anchor">
    <button type="button" className="field-retouch-open forma-press" data-testid="field-ai-open"
      aria-label={label} title={label} onClick={() => {
        if (!available(owner)) session.notify(fr ? "L’IA n’est pas connectée." : "AI is not connected.");
        else desk.open(field, owner);
      }}>
      <span>{fr ? "Avec l’IA" : "Ask AI"}</span><bdi>{field.name}</bdi>
    </button>
  </div>);
}

type ProposalProps = { desk: FieldDesk; owner: FieldOwner; slip: FieldSlip; field?: FieldView; fr: boolean; onVerified: Session["onVerified"] };

function Proposal({ desk, owner, slip, field, fr, onVerified }: ProposalProps) {
  const instruction = slip.instruction ?? "";
  const input = useRef<HTMLTextAreaElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const opening = useRef(true);
  const panel = useRef<HTMLDivElement>(null);
  const canEdit = desk.matches(slip, owner, field);
  const waiting = slip.phase === "waiting";
  const preview = slip.phase === "preview";
  const obsolete = slip.problem === "reviewed_route_changed";
  const composing = !waiting && !preview && canEdit && !obsolete;
  const checking = useRef<AbortController | null>(null);
  const [probe, setProbe] = useState<"ready" | "busy" | "failed">("ready");
  const route = slip.owner.status.reviewedRoute;
  const invalid = preview && !!slip.result && field?.accept?.(slip.result)===false;
  const destination = route && destinationLabel(route,fr);
  const changed = !available(owner) || field?.address === slip.address && !canEdit || owner.code !== slip.owner.code ||
    owner.patchCount !== slip.owner.patchCount || owner.status !== slip.owner.status;
  const problem = slip.problem === "limit_exceeded" || slip.problem === "rate_limited"
    ? fr ? "Limite de l’IA atteinte. Ta consigne reste ici." : "AI limit reached. Your instruction is still here."
    : slip.problem === "empty_stream" || slip.problem === "empty_response" ? fr ? "Aucun texte reçu. Rien n’a changé." : "No text received. Nothing changed."
    : slip.problem === "field_suggestion_unchanged" ? fr ? "Aucun changement proposé." : "No change suggested."
    : slip.problem === "field_unit_wrong" ? fr ? "Conversion incorrecte. La valeur reste intacte." : "Incorrect conversion. Your value is unchanged."
    : slip.problem === "field_unit_unverified" ? fr ? "Conversion non vérifiable. Précise les unités ou le taux." : "Can’t verify this conversion. Specify the units or rate."
    : slip.problem === "field_suggestion_invalid" ? fr ? "Réponse inexploitable. Ton texte reste intact." : "Unusable answer. Your text is intact."
    : fr ? "L’IA n’a pas répondu. Rien n’a changé." : "AI did not respond. Nothing changed.";

  useLayoutEffect(() => {
    if (opening.current && slip.phase === "compose" && canEdit) {
      input.current?.focus({ preventScroll:true });
      opening.current = false;
    }
  }, [slip.phase,canEdit]);

  useLayoutEffect(() => {
    setProbe("ready");
    return () => { checking.current?.abort(); checking.current = null; };
  }, [slip,canEdit]);

  async function verify() {
    if (!obsolete || !canEdit || checking.current) return;
    const request = new AbortController();
    checking.current = request;
    setProbe("busy");
    const status = await fetchLiveStatus(request.signal).catch(() => null);
    if (request.signal.aborted) return;
    checking.current = null;
    if (!status || !desk.retarget(slip,owner,field,status)) {
      setProbe("failed");
      return;
    }
    opening.current = true;
    onVerified(status);
  }

  useLayoutEffect(()=>{
    const el=input.current;
    if (!el || CSS.supports("field-sizing","content")) return;
    el.style.height="auto";
    el.style.height=el.scrollHeight+2+"px";
  },[instruction, composing]);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!el?.closest("[data-field-rail]") || !el.contains(document.activeElement)) return;
    el.scrollIntoView({ block:"nearest", inline:"nearest" });
  }, [slip.phase, canEdit, obsolete]);

  function dismiss() {
    desk.close(slip);
    if (field?.current()) field.focus();
  }
  function send() {
    if (composing && instruction.trim()) {
      close.current?.focus({ preventScroll:true });
      void desk.ask(slip, owner, field, instruction);
    }
  }
  return <div role="group" ref={panel} className="field-retouch" data-testid="field-ai" aria-label={fr ? "Retoucher le texte" : "Edit this text"}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
      event.stopPropagation(); event.preventDefault(); dismiss();
    }}>
    <div className="field-retouch-words">
      <div className="field-retouch-identity"><bdi>{slip.place}</bdi> · <bdi>{slip.name}</bdi></div>
      <div className="field-retouch-value">
        <bdi>{slip.value}</bdi>
        {preview && <><span aria-hidden="true"> → </span><strong data-testid="field-suggestion" dir="auto">{slip.result}</strong></>}
      </div>
    </div>
    <p role="status" className="field-retouch-status">
      {!canEdit ? changed
        ? fr ? "La version a changé. Ton texte est intact." : "This version changed. Your text is intact."
        : fr ? "Rouvre ce champ pour continuer." : "Reopen this field to continue."
        : obsolete ? probe === "failed"
          ? fr ? "Connexion non vérifiée. Aucun texte envoyé." : "Connection not verified. No text sent."
          : fr ? "La connexion a changé. Vérifie la destination avant de renvoyer." : "Connection changed. Check the destination before resending."
        : waiting ? fr ? "Proposition en cours…" : "Waiting for a suggestion…"
        : invalid ? fr ? "Cette réponse ne tient pas dans ce champ." : "This response does not fit this field."
        : preview ? fr ? "À vérifier avant d’enregistrer." : "Check before saving."
        : <>{slip.problem && <>{problem}<br/></>}
          {fr ? "Ce texte et ta consigne uniquement" : "Only this text and your instruction"} → <bdi dir="ltr">{destination}</bdi></>}
    </p>
    <div className="field-retouch-line">
      {composing && <textarea rows={1} ref={input} data-testid="field-instruction" autoComplete="off" maxLength={1600} dir="auto"
        aria-label={fr ? "Consigne pour ce texte" : "Instruction for this text"}
        placeholder={fr ? "Que changer ?" : "What should change?"}
        onKeyDown={event=>{
          if(event.key!=="Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();event.stopPropagation();send();
        }}
        value={instruction} onChange={event => desk.writeInstruction(slip,event.currentTarget.value)} />}
      <button ref={close} type="button" className="forma-press field-retouch-cancel" onClick={dismiss}>
        {waiting ? fr ? "Arrêter" : "Stop" : preview ? fr ? "Ignorer" : "Dismiss" : fr ? "Annuler" : "Cancel"}
      </button>
      {composing && <button className="forma-press field-retouch-primary" type="button" data-testid="send-field" onClick={send} disabled={!instruction.trim()}>
        {fr ? "Envoyer" : "Send"}
      </button>}
      {obsolete && canEdit && <button className="forma-press field-retouch-primary" type="button" data-testid="refresh-field"
        disabled={probe==="busy"} onClick={() => void verify()}>
        {probe==="busy" ? fr ? "Vérification…" : "Checking…" : fr ? "Vérifier la connexion" : "Check connection"}
      </button>}
      {preview && canEdit && !invalid && <button className="forma-press field-retouch-primary" type="button" data-testid="insert-field"
        onClick={() => desk.insert(slip, owner, field)}>{fr ? "Insérer" : "Insert"}</button>}
    </div>
  </div>;
}
