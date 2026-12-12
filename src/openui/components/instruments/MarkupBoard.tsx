import { useEffect, useId, useState, type MouseEvent } from "react";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { boundedImage, readInstrumentImage, storeInstrumentImage } from "./imageVault";

const mark = z.object({ x:z.number().min(0).max(100), y:z.number().min(0).max(100), label:z.string().max(120) });
type Mark = z.infer<typeof mark>;
const read = (raw: string): Mark[] => {
  try { const result = z.array(mark).max(24).safeParse(JSON.parse(raw)); if (result.success) return result.data; } catch { /* Empty canvas. */ }
  return [];
};
const within = (value:number) => Number.isFinite(value) ? Math.min(100,Math.max(0,Math.round(value * 10) / 10)) : 50;

export const MarkupBoard = defineComponent({
  name: "MarkupBoard",
  description: "Annotate a private image selected in this workspace. Clicking the image adds a real point and a freely editable label. No external URL, image generation, example marks or inferred image content. Bind blank string state. Works with keyboard or click.",
  props:z.object({ title:z.string(), state:reactive(z.string()), lang:z.enum(["fr","en"]) }),
  component:({props, bindSource}) => {
    const field=useStateField("imageMarks",props.state);
    const host=useFormaHost(), id=useId(), workspace=host?.workspaceId ?? "";
    const locked=Boolean(host?.readOnly);
    const items=read(field.value);
    const [blob,setBlob]=useState<Blob>();
    const [url,setUrl]=useState("");
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState(false);
    const [active,setActive]=useState(-1);
    const [pos,setPos]=useState({x:50,y:50});
    const fr=props.lang==="fr";
    useEffect(() => {
      if (!workspace) return;
      let alive=true;
      void readInstrumentImage(workspace).then(value => { if(alive)setBlob(value); }).catch(() => undefined);
      return () => { alive=false; };
    },[workspace]);
    useEffect(() => {
      if(!blob){setUrl("");return;}
      const next=URL.createObjectURL(blob); setUrl(next);
      return () => URL.revokeObjectURL(next);
    },[blob]);
    function save(next: Mark[]) { if (!locked) field.setValue(JSON.stringify(next)); }
    function add(x: number,y: number) {
      if(!url || items.length>=24 || locked)return;
      save([...items,{x:within(x),y:within(y),label:""}]);setActive(items.length);
    }
    function pin(event: MouseEvent<HTMLImageElement>) {
      const r=event.currentTarget.getBoundingClientRect();
      if(r.width && r.height)add((event.clientX-r.left)*100/r.width,(event.clientY-r.top)*100/r.height);
    }
    async function attach(file?: File) {
      if(!file || !workspace || locked || busy)return;
      setError(false);setBusy(true);
      try {
        const image=await boundedImage(file);
        await storeInstrumentImage(workspace,image);
        setBlob(image);
      } catch { setError(true); }
      finally { setBusy(false); }
    }
    return <section className="fm-markup" data-testid="markup-board" aria-labelledby={id} {...bindSource?.()}>
      <div className="fm-instrument-head"><h2 id={id}>{props.title}</h2><span>{items.length} {fr ? "repères" : "marks"}</span></div>
      {url ? <div className="fm-markup-grid">
        <div className="fm-image-plane">
          <img src={url} alt={fr ? "Image de cet espace" : "This workspace’s image"} onClick={pin} draggable={false}/>
          {items.map((point,i) => <button type="button" className="fm-image-pin forma-press" key={i}
            style={{left:point.x+"%",top:point.y+"%"}} aria-pressed={active===i} onClick={() => setActive(i)}
            aria-label={(fr ? "Repère " : "Mark ") + (i+1) + (point.label ? " : "+point.label : "")}>{i+1}</button>)}
        </div>
        <div className="fm-markup-fields">
          {items.map((point,i) => <div key={i} className="fm-instrument-head" data-active={active===i}>
            <input value={point.label} placeholder={fr ? "Repère "+(i+1) : "Mark "+(i+1)} maxLength={120} disabled={locked}
              aria-label={fr ? "Note du repère "+(i+1) : "Note for mark "+(i+1)}
              onFocus={() => setActive(i)} onChange={event => save(items.map((m,n) => n===i ? {...m,label:event.target.value}:m))}/>
            <button type="button" className="forma-press fm-plain" disabled={locked} aria-label={fr ? "Supprimer le repère "+(i+1) : "Remove mark "+(i+1)}
              onClick={() => { save(items.filter((_,n) => n!==i));setActive(-1); }}><Trash2 size={15}/></button>
          </div>)}
          {!locked && <div className="fm-mark-controls">
            {(["x","y"] as const).map(axis => <label key={axis}>{axis.toUpperCase()} %<input type="number" min={0} max={100} value={pos[axis]}
              onChange={event => setPos({...pos,[axis]:within(event.target.valueAsNumber)})}/></label>)}
            <button type="button" className="forma-press fm-plain" disabled={items.length>=24} aria-label={fr ? "Poser un repère" : "Place a mark"} onClick={() => add(pos.x,pos.y)}><Plus size={18}/></button>
          </div>}
        </div>
      </div> : <label className="fm-image-import">
        <ImagePlus size={25} aria-hidden/><span>{busy ? fr ? "Lecture de l’image…" : "Reading image…" : fr ? "Ouvrir une image locale" : "Open a local image"}</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={locked || busy} onChange={(event) => {
          void attach(event.target.files?.[0]);event.target.value="";
        }}/>
      </label>}
      {error && <p role="status">{fr ? "Image non enregistrée. Choisis un PNG, JPEG ou WebP de moins de 6 Mo et vérifie le stockage local." :
        "Image not saved. Choose a PNG, JPEG or WebP under 6 MB and check local storage."}</p>}
    </section>;
  },
});
