import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ImagePlus, Plus, Trash2, Undo2 } from "lucide-react";
import { defineComponent, isReactiveAssign, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { acceptImage, boundedImage, photoId, readInstrumentImage, storeInstrumentImage, type Photo } from "./imageVault";
import { readMarkupState, samePhoto, writeMarkupState, type Mark } from "./imageMarkupState";
import { MarkupPins } from "./MarkupPins";
import { markPercent } from "./markupPositions";

export const MarkupBoard = defineComponent({
  name: "MarkupBoard",
  description: "Annotate a private image selected in this workspace. Clicking the image adds a real point and a freely editable label. No external URL, image generation, example marks or inferred image content. Bind blank string state. Works with keyboard or click.",
  props:z.object({ title:z.string(), state:reactive(z.string()), lang:z.enum(["fr","en"]) }),
  component:({props, bindSource}) => {
    const source = bindSource?.();
    const name = source?.["data-openui-source"];
    const binding = isReactiveAssign(props.state) ? props.state.target : "";
    const slot = name && binding ? name + ":" + binding : "";
    const field=useStateField("imageMarks",props.state);
    const host=useFormaHost(), id=useId(), workspace=host?.workspaceId ?? "";
    const locked=Boolean(host?.readOnly) || !workspace || !slot;
    const { marks: items, photo } = readMarkupState(field.value);
    const [loaded,setLoaded]=useState<{ workspace: string; slot: string; photo: Photo }>();
    const picture = loaded?.workspace === workspace && loaded.slot === slot &&
      (photo ? loaded.photo.id === photo : loaded.photo.id.startsWith("legacy-")) ? loaded.photo : undefined;
    const [url,setUrl]=useState<{ photo: Photo; value: string }>();
    const src = picture && url?.photo === picture ? url.value : "";
    const [checked,setChecked]=useState("");
    const address=JSON.stringify([workspace,slot,photo]);
    const discovering=Boolean(photo && !picture && checked !== address);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState<"" | "format" | "different">("");
    const operation = useRef<AbortController | null>(null);
    const raw = useRef(field.value);
    raw.current = field.value;
    useLayoutEffect(() => {
      if (locked) setBusy(false);
      return () => { operation.current?.abort(); operation.current = null; };
    }, [workspace, slot, locked]);
    const [active,setActive]=useState(-1);
    const [before,setBefore]=useState<string>();
    const fr=props.lang==="fr";
    useEffect(() => {
      if (!workspace || !slot) return;
      let alive=true;
      void readInstrumentImage([workspace, slot], photo).then(value => {
        if (alive && value) setLoaded(previous => previous?.workspace === workspace && previous.slot === slot &&
          previous.photo.id === value.id ? previous : { workspace, slot, photo: value });
      }).catch(() => undefined).finally(() => { if (alive) setChecked(address); });
      return () => { alive=false; };
    },[workspace, slot, photo, address]);
    useEffect(() => {
      if (!picture) return;
      const next=URL.createObjectURL(picture.blob);
      setUrl({ photo: picture, value: next });
      return () => URL.revokeObjectURL(next);
    },[picture]);
    function save(next: Mark[]) {
      if (!locked && picture) {
        setBefore(writeMarkupState(items, picture.id)); field.setValue(writeMarkupState(next, picture.id));
      }
    }
    function add(x: number,y: number) {
      if(!src || items.length>=24 || locked)return;
      save([...items,{x:markPercent(x),y:markPercent(y),label:""}]);setActive(items.length);
    }
    async function attach(file?: File) {
      if (!file || locked || discovering || operation.current || src) return;
      const controller = new AbortController();
      const signal = controller.signal, baseline = raw.current;
      const allowed = () => operation.current === controller && !signal.aborted && raw.current === baseline;
      operation.current = controller;
      setError(""); setBusy(true);
      try {
        acceptImage(file);
        let id: string, blob: Blob;
        if (photo?.startsWith("legacy-")) {
          blob = await boundedImage(file, signal);
          id = await photoId(blob, true);
        } else {
          id = await photoId(file);
          if (!allowed()) return;
          if (!samePhoto(photo, items.length, id)) { setError("different"); return; }
          blob = await boundedImage(file, signal);
        }
        if (!allowed()) return;
        if (!samePhoto(photo, items.length, id)) { setError("different"); return; }
        const asset = { blob, id };
        await storeInstrumentImage([workspace, slot], asset, signal, allowed);
        if (!allowed()) return;
        setLoaded({ workspace, slot, photo: asset });
        if (photo !== id) field.setValue(writeMarkupState(items, id));
      } catch (cause) {
        if (allowed() && !(cause instanceof DOMException && cause.name === "AbortError")) setError("format");
      } finally {
        if (operation.current === controller) { setBusy(false); operation.current = null; }
      }
    }
    const detachedLegacy = !photo && items.length > 0 && !src;
    const wrong = fr ? "Cette image ne correspond pas aux repères. Rattache l’originale."
      : "This image does not match these marks. Attach the original.";
    const missing = fr ? "Rattacher l’image d’origine" : "Attach original image";
    return <section className="fm-markup" data-testid="markup-board" aria-labelledby={id} {...source}>
      <div className="fm-instrument-head"><h2 id={id}>{props.title}</h2><span>{items.length} {fr ? items.length===1?"repère":"repères" : items.length===1?"mark":"marks"}</span></div>
      {src ? <div className="fm-markup-grid">
        <MarkupPins key={address + ":" + items.length} img={src} marks={items} active={active} locked={locked} fr={fr}
          select={setActive} add={add}
          update={(index, x, y) => save(items.map((mark, i) => i === index ? { ...mark, x, y } : mark))}/>
        <div className="fm-markup-fields">
          {items.map((point,i) => <div key={i} className="fm-mark-note-row" data-active={active===i}>
            <span className="fm-mark-number" aria-hidden="true">{i+1}</span>
            <input value={point.label} placeholder={fr ? "Repère "+(i+1) : "Mark "+(i+1)} maxLength={120} disabled={locked}
              aria-label={fr ? "Note du repère "+(i+1) : "Note for mark "+(i+1)}
              onFocus={() => setActive(i)} onChange={event => save(items.map((m,n) => n===i ? {...m,label:event.target.value}:m))}/>
            <button type="button" className="forma-press fm-plain" disabled={locked} aria-label={fr ? "Supprimer le repère "+(i+1) : "Remove mark "+(i+1)}
              onClick={() => { save(items.filter((_,n) => n!==i));setActive(-1); }}><Trash2 size={15}/></button>
          </div>)}
          {!locked && <div className="fm-mark-controls">
            <button type="button" className="forma-press fm-plain" disabled={items.length>=24}
              onClick={() => add(50,50)}><Plus size={18}/>{fr ? "Poser un repère" : "Place a mark"}</button>
            <button type="button" className="forma-press fm-plain" disabled={before===undefined} aria-label={fr?"Annuler dans les repères":"Undo mark edit"}
              onClick={()=>{ if(before!==undefined) field.setValue(before);setBefore(undefined);setActive(-1); }}><Undo2 size={16}/></button>
            <p className="fm-instrument-note">{fr?"Glisse un repère ou déplace-le avec les flèches.":"Drag a mark or use the arrow keys."}</p>
          </div>}
        </div>
      </div> : <div>
        {locked && !detachedLegacy ? <p className="fm-instrument-note">{discovering ? fr ? "Lecture de l’image…" : "Reading image…" : photo
          ? fr ? "Image d’origine détachée." : "Original image detached."
          : fr ? "Aucune image jointe." : "No image attached."}</p> : !detachedLegacy && <label className="fm-image-import">
          <ImagePlus size={25} aria-hidden/><span>{busy || discovering ? fr ? "Lecture de l’image…" : "Reading image…" : photo ? missing
            : fr ? "Ouvrir une image locale" : "Open a local image"}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy || discovering}
            aria-invalid={error ? true : undefined} aria-describedby={error ? id+"-status" : undefined}
            onChange={(event) => { void attach(event.target.files?.[0]); event.target.value=""; }}/>
        </label>}
        {items.length > 0 && <ul aria-label={fr ? "Repères sans image" : "Marks without image"}>
          {items.map((item, i) => <li key={i}>{item.label || (fr ? "Repère " : "Mark ") + (i + 1)}</li>)}
        </ul>}
      </div>}
      <p id={id+"-status"} role="status">{error === "different" ? wrong : error === "format" ?
        fr ? "Image non enregistrée. Choisis un PNG, JPEG ou WebP de moins de 6 Mo et vérifie le stockage local." :
        "Image not saved. Choose a PNG, JPEG or WebP under 6 MB and check local storage." : detachedLegacy && !picture && checked === address
        ? fr ? "Impossible de vérifier l’image d’origine. Tes repères sont conservés."
          : "The original image cannot be verified. Your marks are kept." : ""}</p>
    </section>;
  },
});
