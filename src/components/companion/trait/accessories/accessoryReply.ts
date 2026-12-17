/** Short, warm FR/EN replies when Trait draws, swaps, or removes accessories on himself. */
import { ACCESSORY_BY_ID } from "./catalog";
import type { AccessoryAction, AccessoryCategory, AccessoryId } from "./types";

type Lang = "fr" | "en";

function listNames(ids: readonly AccessoryId[], lang: Lang): string {
  const names = ids.map((id) => {
    const def = ACCESSORY_BY_ID.get(id);
    if (!def) return id;
    return lang === "fr" ? def.nameFr : def.nameEn;
  });
  if (names.length <= 1) return names[0] ?? "";
  const sep = lang === "fr" ? " et " : " and ";
  return `${names.slice(0, -1).join(", ")}${sep}${names[names.length - 1]}`;
}

function catLabel(cat: AccessoryCategory, lang: Lang): string {
  if (lang === "fr") return cat === "eyes" ? "les yeux" : cat === "head" ? "la tête" : "la main";
  return cat === "eyes" ? "my eyes" : cat === "head" ? "my head" : "my hand";
}

export function buildAccessoryReply(action: AccessoryAction, lang: Lang): string {
  const fr = lang === "fr";
  if (action.kind === "remove") {
    if (action.categories.length >= 3) {
      return fr ? "Hop, j’efface tout ! Me revoilà au naturel." : "All erased! Back to my natural sketch.";
    }
    const label = action.categories.map((c) => catLabel(c, lang)).join(fr ? " et " : " and ");
    return fr ? `C’est retiré pour ${label}.` : `Taken off ${label}.`;
  }
  if (action.kind === "swap") {
    const name = listNames([action.item], lang);
    return fr ? `Changement de style : je me suis dessiné ${name} !` : `Fresh switch: I drew myself a ${name}!`;
  }
  if (action.kind === "custom") {
    const names = action.defs.map((d) => (fr ? d.nameFr : d.nameEn)).join(fr ? " et " : " and ");
    return fr ? `Et voilà : ${names} !` : `Done: ${names}!`;
  }
  if (action.kind === "custom_style") {
    return fr ? `Changement de style : ${action.subject} !` : `New style: ${action.subject}!`;
  }
  const names = listNames(action.items, lang);
  if (action.selfChosen) {
    return fr ? `Je me suis choisi ${names} — ça me va bien, non ?` : `I picked ${names} for myself — how does it look?`;
  }
  return fr ? `Et voilà, je me suis dessiné ${names} !` : `Done — I drew ${names} on myself!`;
}
