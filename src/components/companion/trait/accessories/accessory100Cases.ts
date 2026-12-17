/** 100 human, ambiguous, typo, multi-slot, and opposite/trap prompts for Trait accessories. */
import type { AccessoryCategory, AccessoryId } from "./types";

export interface PromptCase {
  id: number;
  prompt: string;
  lang: "fr" | "en";
  expectKind: "accessory" | "notebook" | "draw" | "logs" | "web" | "files" | "greeting" | "cannot" | "chat";
  expectItem?: AccessoryId;
  expectItemsCount?: number;
  expectAction?: "equip" | "remove" | "swap";
  expectRemoveCats?: readonly AccessoryCategory[];
  expectSelfChosen?: boolean;
}

export const HUNDRED_CASES: readonly PromptCase[] = [
  // ── 1–24: Direct requests covering ALL 24 accessories ──
  { id: 1, prompt: "Mets-toi des lunettes rondes", lang: "fr", expectKind: "accessory", expectItem: "glasses-round" },
  { id: 2, prompt: "Dessine-toi une loupe d'horloger", lang: "fr", expectKind: "accessory", expectItem: "loupe-watchmaker" },
  { id: 3, prompt: "Porte des demi-lunes de relecture", lang: "fr", expectKind: "accessory", expectItem: "glasses-halfmoon" },
  { id: 4, prompt: "Mets tes lunettes de soleil", lang: "fr", expectKind: "accessory", expectItem: "sunglasses-day" },
  { id: 5, prompt: "Dessine-toi un monocle", lang: "fr", expectKind: "accessory", expectItem: "monocle-chain" },
  { id: 6, prompt: "Mets un masque de nuit", lang: "fr", expectKind: "accessory", expectItem: "sleep-mask" },
  { id: 7, prompt: "Équipe un viseur de précision", lang: "fr", expectKind: "accessory", expectItem: "architect-visor" },
  { id: 8, prompt: "Mets des lunettes filtre ambre", lang: "fr", expectKind: "accessory", expectItem: "glasses-amber" },
  { id: 9, prompt: "Dessine-toi une couronne", lang: "fr", expectKind: "accessory", expectItem: "crown-goal" },
  { id: 10, prompt: "Mets une casquette", lang: "fr", expectKind: "accessory", expectItem: "cap-focus" },
  { id: 11, prompt: "Porte un béret", lang: "fr", expectKind: "accessory", expectItem: "beret-studio" },
  { id: 12, prompt: "Mets-toi un chapeau feutre", lang: "fr", expectKind: "accessory", expectItem: "hat-fedora" },
  { id: 13, prompt: "Dessine-toi un bonnet à pompon", lang: "fr", expectKind: "accessory", expectItem: "beanie-cozy" },
  { id: 14, prompt: "Mets un casque de chantier", lang: "fr", expectKind: "accessory", expectItem: "hardhat-build" },
  { id: 15, prompt: "Porte une visière de comptable", lang: "fr", expectKind: "accessory", expectItem: "visor-ledger" },
  { id: 16, prompt: "Dessine-toi un chapeau de paille", lang: "fr", expectKind: "accessory", expectItem: "hat-sun" },
  { id: 17, prompt: "Prends un crayon en main", lang: "fr", expectKind: "accessory", expectItem: "tool-pencil" },
  { id: 18, prompt: "Prends une tasse de café", lang: "fr", expectKind: "accessory", expectItem: "tool-coffee" },
  { id: 19, prompt: "Tiens un chronomètre", lang: "fr", expectKind: "accessory", expectItem: "tool-stopwatch" },
  { id: 20, prompt: "Prends une boussole", lang: "fr", expectKind: "accessory", expectItem: "tool-compass" },
  { id: 21, prompt: "Prends une loupe à main", lang: "fr", expectKind: "accessory", expectItem: "tool-magnifier" },
  { id: 22, prompt: "Tiens une calculette", lang: "fr", expectKind: "accessory", expectItem: "tool-calculator" },
  { id: 23, prompt: "Dessine-toi un petit drapeau", lang: "fr", expectKind: "accessory", expectItem: "tool-flag" },
  { id: 24, prompt: "Prends une lampe torche", lang: "fr", expectKind: "accessory", expectItem: "tool-lamp" },

  // ── 25–40: Ambiguous, human, typos & autonomous self-choice ──
  { id: 25, prompt: "stylise doit", lang: "fr", expectKind: "accessory", expectSelfChosen: true },
  { id: 26, prompt: "dessine toi un chapeua", lang: "fr", expectKind: "accessory", expectItem: "hat-fedora" },
  { id: 27, prompt: "fais toi un ptit look", lang: "fr", expectKind: "accessory", expectSelfChosen: true },
  { id: 28, prompt: "relooke toi stp", lang: "fr", expectKind: "accessory", expectSelfChosen: true },
  { id: 29, prompt: "habille-toi", lang: "fr", expectKind: "accessory", expectSelfChosen: true },
  { id: 30, prompt: "surprends-moi avec un style", lang: "fr", expectKind: "accessory", expectSelfChosen: true },
  { id: 31, prompt: "mets-toi un truc sympa sur ta tête", lang: "fr", expectKind: "accessory", expectSelfChosen: true, expectItemsCount: 1 },
  { id: 32, prompt: "dessine-toi quelque chose sur tes yeux", lang: "fr", expectKind: "accessory", expectSelfChosen: true, expectItemsCount: 1 },
  { id: 33, prompt: "mets-toi un truc dans ta main", lang: "fr", expectKind: "accessory", expectSelfChosen: true, expectItemsCount: 1 },
  { id: 34, prompt: "j'ai fini ma journée, célèbre ça !", lang: "fr", expectKind: "accessory", expectItem: "crown-goal" },
  { id: 35, prompt: "il fait froid ce matin", lang: "fr", expectKind: "accessory", expectItem: "beanie-cozy" },
  { id: 36, prompt: "mode détective", lang: "fr", expectKind: "accessory", expectItem: "hat-fedora" },
  { id: 37, prompt: "mode vacances !", lang: "fr", expectKind: "accessory", expectItem: "sunglasses-day" },
  { id: 38, prompt: "t'as l'air fatigué, va dormir", lang: "fr", expectKind: "accessory", expectItem: "sleep-mask" },
  { id: 39, prompt: "j'ai mal aux yeux devant l'écran tard", lang: "fr", expectKind: "accessory", expectItem: "glasses-amber" },
  { id: 40, prompt: "pimp toi un peu", lang: "fr", expectKind: "accessory", expectSelfChosen: true },

  // ── 41–52: Multi-slot combos, swaps & removals ──
  { id: 41, prompt: "Mets-toi des lunettes et un chapeau", lang: "fr", expectKind: "accessory", expectItemsCount: 2 },
  { id: 42, prompt: "Look d'artiste : béret et crayon", lang: "fr", expectKind: "accessory", expectItemsCount: 2 },
  { id: 43, prompt: "Couronne, solaires et drapeau !", lang: "fr", expectKind: "accessory", expectItemsCount: 3 },
  { id: 44, prompt: "Change de chapeau", lang: "fr", expectKind: "accessory", expectAction: "swap" },
  { id: 45, prompt: "Mets une autre paire de lunettes", lang: "fr", expectKind: "accessory", expectAction: "swap" },
  { id: 46, prompt: "Prends un autre outil en main", lang: "fr", expectKind: "accessory", expectAction: "swap" },
  { id: 47, prompt: "Enlève ton chapeau", lang: "fr", expectKind: "accessory", expectAction: "remove", expectRemoveCats: ["head"] },
  { id: 48, prompt: "Retire tes lunettes", lang: "fr", expectKind: "accessory", expectAction: "remove", expectRemoveCats: ["eyes"] },
  { id: 49, prompt: "Enlève ton café de ta main", lang: "fr", expectKind: "accessory", expectAction: "remove", expectRemoveCats: ["hand"] },
  { id: 50, prompt: "Enlève tout", lang: "fr", expectKind: "accessory", expectAction: "remove", expectRemoveCats: ["eyes", "head", "hand"] },
  { id: 51, prompt: "Reviens au naturel", lang: "fr", expectKind: "accessory", expectAction: "remove", expectRemoveCats: ["eyes", "head", "hand"] },
  { id: 52, prompt: "Retire tes accessoires", lang: "fr", expectKind: "accessory", expectAction: "remove", expectRemoveCats: ["eyes", "head", "hand"] },

  // ── 53–80: OPPOSITE / TRAP / ANTI-HALLUCINATION FR PROMPTS (ZERO accessory trigger!) ──
  { id: 53, prompt: "Dessine-moi un carnet", lang: "fr", expectKind: "chat" },
  { id: 54, prompt: "Dessine un notebook pour mes recettes de café", lang: "fr", expectKind: "chat" },
  { id: 55, prompt: "Crée un carnet pour suivre mes achats de lunettes", lang: "fr", expectKind: "chat" },
  { id: 56, prompt: "Fais-moi un planning de chantier", lang: "fr", expectKind: "chat" },
  { id: 57, prompt: "Crée un budget vacances au soleil", lang: "fr", expectKind: "chat" },
  { id: 58, prompt: "Fais une liste de courses : café, chapeau, lampe", lang: "fr", expectKind: "chat" },
  { id: 59, prompt: "Cherche des lunettes de soleil sur Google", lang: "fr", expectKind: "web" },
  { id: 60, prompt: "Ouvre Chrome et cherche une boussole", lang: "fr", expectKind: "web" },
  { id: 61, prompt: "Ouvre mon dossier documents", lang: "fr", expectKind: "files" },
  { id: 62, prompt: "Ouvre l'explorateur de fichiers", lang: "fr", expectKind: "files" },
  { id: 63, prompt: "Combien coûte une couronne dentaire ?", lang: "fr", expectKind: "chat" },
  { id: 64, prompt: "Où acheter un chapeau feutre ?", lang: "fr", expectKind: "chat" },
  { id: 65, prompt: "Achète-moi une tasse de café", lang: "fr", expectKind: "chat" },
  { id: 66, prompt: "Quelle est la recette du café glacé ?", lang: "fr", expectKind: "chat" },
  { id: 67, prompt: "C'est quoi un monocle ?", lang: "fr", expectKind: "chat" },
  { id: 68, prompt: "Quelle heure est-il ?", lang: "fr", expectKind: "chat" },
  { id: 69, prompt: "Quel temps fait-il demain ?", lang: "fr", expectKind: "chat" },
  { id: 70, prompt: "Raconte-moi une blague", lang: "fr", expectKind: "chat" },
  { id: 71, prompt: "Bonjour", lang: "fr", expectKind: "greeting" },
  { id: 72, prompt: "Merci beaucoup", lang: "fr", expectKind: "greeting" },
  { id: 73, prompt: "Qui es-tu ?", lang: "fr", expectKind: "greeting" },
  { id: 74, prompt: "Ne te dessine rien", lang: "fr", expectKind: "chat" },
  { id: 75, prompt: "Ne mets pas de chapeau", lang: "fr", expectKind: "chat" },
  { id: 76, prompt: "Pas de lunettes stp", lang: "fr", expectKind: "chat" },
  { id: 77, prompt: "Ne te déguise pas", lang: "fr", expectKind: "chat" },
  { id: 78, prompt: "Envoie un mail à Paul au sujet du café", lang: "fr", expectKind: "cannot" },
  { id: 79, prompt: "Supprime mes fichiers", lang: "fr", expectKind: "cannot" },
  { id: 80, prompt: "Calcule 250 + 480", lang: "fr", expectKind: "chat" },

  // ── 81–100: EN human, ambiguous, combos, removals & opposite/traps ──
  { id: 81, prompt: "style yourself", lang: "en", expectKind: "accessory", expectSelfChosen: true },
  { id: 82, prompt: "dress yourself up!", lang: "en", expectKind: "accessory", expectSelfChosen: true },
  { id: 83, prompt: "draw yourself a crown", lang: "en", expectKind: "accessory", expectItem: "crown-goal" },
  { id: 84, prompt: "put on sunglasses and a sun hat", lang: "en", expectKind: "accessory", expectItemsCount: 2 },
  { id: 85, prompt: "grab a coffee mug", lang: "en", expectKind: "accessory", expectItem: "tool-coffee" },
  { id: 86, prompt: "switch to a different hat", lang: "en", expectKind: "accessory", expectAction: "swap" },
  { id: 87, prompt: "take off your glasses", lang: "en", expectKind: "accessory", expectAction: "remove", expectRemoveCats: ["eyes"] },
  { id: 88, prompt: "reset your look", lang: "en", expectKind: "accessory", expectAction: "remove", expectRemoveCats: ["eyes", "head", "hand"] },
  { id: 89, prompt: "cold morning vibes", lang: "en", expectKind: "accessory", expectItem: "beanie-cozy" },
  { id: 90, prompt: "detective mode", lang: "en", expectKind: "accessory", expectItem: "hat-fedora" },
  { id: 91, prompt: "done for the day!", lang: "en", expectKind: "accessory", expectItem: "crown-goal" },
  { id: 92, prompt: "draw me a notebook", lang: "en", expectKind: "chat" },
  { id: 93, prompt: "create a budget for my trip", lang: "en", expectKind: "chat" },
  { id: 94, prompt: "search for watches on chrome", lang: "en", expectKind: "web" },
  { id: 95, prompt: "open my files", lang: "en", expectKind: "files" },
  { id: 96, prompt: "how much is a gold crown?", lang: "en", expectKind: "chat" },
  { id: 97, prompt: "don't draw anything on yourself", lang: "en", expectKind: "chat" },
  { id: 98, prompt: "don't wear a hat", lang: "en", expectKind: "chat" },
  { id: 99, prompt: "hello", lang: "en", expectKind: "greeting" },
  { id: 100, prompt: "what time is it?", lang: "en", expectKind: "chat" },
];
