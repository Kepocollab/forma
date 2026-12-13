import { ChevronDown, Cloud, Monitor } from "lucide-react";
import { useRef, useState } from "react";
import type { StreamMode } from "@/engine/types";
import { Popup } from "./Popup";

export function PromptMode({ mode, fr, choose }: { mode: StreamMode; fr: boolean; choose?: (mode: StreamMode) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const live = mode === "live";
  const label = live ? fr ? "Avec l’IA" : "With AI" : fr ? "Sur cet appareil" : "On this device";
  const Icon = live ? Cloud : Monitor;
  function select(next: StreamMode) { setOpen(false); ref.current?.focus({ preventScroll: true }); choose?.(next); }
  return <div className="fs-prompt-mode">
    <button type="button" className="forma-press" data-testid="prompt-mode" aria-expanded={open} aria-haspopup="dialog"
      ref={ref} onClick={() => setOpen(!open)}><Icon size={13}/>{label}<ChevronDown size={12}/></button>
    {live && <span>{fr ? "L’IA recevra ta demande libre" : "Free-form prompts go to AI"}</span>}
    {open && <Popup anchor={ref} label={fr ? "Traitement des demandes" : "Prompt processing"} close={() => setOpen(false)} align="start">
      <div role="menu" aria-label={fr ? "Traitement" : "Processing"}>
        <button className="fs-item" role="menuitemradio" aria-checked={!live} type="button" data-testid="mode-local" onClick={() => select("instant")}>
          <Monitor size={16}/><span>{fr ? "Sur cet appareil" : "On this device"}</span>
        </button>
        <p className="fs-caption">{fr ? "Calculs et saisie sans envoi à une IA." : "Work with local tools without sending data to an AI."}</p>
        <button className="fs-item" role="menuitemradio" aria-checked={live} type="button" data-testid="mode-live" onClick={() => select("live")}>
          <Cloud size={16}/><span>{fr ? "Avec l’IA" : "With AI"}</span>
        </button>
        <p className="fs-caption">{fr ? "Le modèle reçoit ta demande libre. Tu choisis les extraits à joindre avant l’envoi." :
          "Free-form prompts go to the model. You approve which excerpts to include first."}</p>
      </div>
    </Popup>}
  </div>;
}
