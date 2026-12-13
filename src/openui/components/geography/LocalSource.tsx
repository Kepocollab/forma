import { FileUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MAX_FILE_BYTES, readGeoJSON, type GeoSource } from "@/geography/geojson";

interface SourceProps {
  fr: boolean;
  onSource: (s: GeoSource | null) => void;
  source: GeoSource | null;
}

export function LocalSource({ fr, onSource, source }: SourceProps) {
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const [status, setStatus] = useState<"opening" | "idle" | "invalid" | "large">("idle");
  useEffect(() => () => { ++request.current; }, []);

  function detach() {
    ++request.current;
    setStatus("idle");
    onSource(null);
  }
  async function load(file: File) {
    const token = ++request.current;
    if (file.size > MAX_FILE_BYTES) { setStatus("large"); return; }
    setStatus("opening");
    try {
      const text = await file.text();
      if (token !== request.current) return;
      const parsed = readGeoJSON(text, file.name, Date.now());
      onSource(parsed);
      setStatus("idle");
    } catch {
      if (token === request.current) setStatus("invalid");
    }
  }

  return <div className="geo-source">
    <div className="geo-top">
      <input type="file" ref={input} hidden data-testid="place-source" accept=".geojson,.json,application/geo+json,application/json"
        aria-label={fr ? "Choisir un fichier GeoJSON" : "Choose GeoJSON file"}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void load(file);
        }} />
      <button type="button" className="geo-action forma-press" onClick={() => input.current?.click()}>
        <FileUp size={16} aria-hidden />
        {source ? (fr ? "Remplacer" : "Replace") : (fr ? "Importer mes lieux (.geojson)" : "Import places (.geojson)")}
      </button>
      {(source || status === "opening") && <button type="button" className="geo-action forma-press" onClick={status === "opening" ? () => { ++request.current; setStatus("idle"); } : detach}>
        <X size={15} aria-hidden />{status === "opening" ? (fr ? "Annuler la lecture" : "Cancel reading") : (fr ? "Retirer le fichier" : "Remove file")}
      </button>}
    </div>
    <div role="status" className="geo-text">
      {status === "large" && (fr ? "Fichier trop lourd. Limite : 1 Mo." : "File too large. Limit: 1 MB.")}
      {status === "invalid" && (fr ? "Source incompatible. Vérifie le format et les coordonnées." : "Unsupported source. Check the format and coordinates.")}
      {status === "opening" && (fr ? "Lecture du fichier…" : "Reading file…")}
      {source && <>{source.file} · {fr ? "ouvert le " : "opened "}
        {new Date(source.opened).toLocaleString(fr ? "fr-FR" : "en-US", { dateStyle: "medium", timeStyle: "short" })}</>}
    </div>
    <details>
      <summary>{fr ? "Format et confidentialité" : "Format and privacy"}</summary>
      <p>{fr ? "GeoJSON local, 1 Mo max. Collection de points nommés (name ou address) en longitude, latitude. Lignes et contours facultatifs. Précision : exact pour un point précis, city pour une ville."
        : "Local GeoJSON, up to 1 MB. A FeatureCollection of points with name or address and longitude, latitude. Optional lines and outlines. Use precision: exact for specific points, city for city-level locations."}</p>
      <p>{fr ? "Le fichier ne quitte pas cet écran. À la réouverture, rattache-le. Les libellés que tu ajoutes restent dans la liste."
        : "The file stays on this screen. Reattach it when reopening. Labels you add stay in the list."}</p>
    </details>
  </div>;
}
