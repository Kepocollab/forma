/* 100+ ambiguous FR/EN demand-routing stress suite ("pas plus, pas moins") for /boost, SystemMonitor, DiskMap & cross-router safety. */
import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { classifyDesktopPrompt, offlineFallbackDesktopIntent } from "@/desktop/companionSpeech";
import { buildLocalFallback } from "@/desktop/desktopOpenUiHelpers";
import { routeMonidPrompt } from "./monidIntent";
import { routeSystemPrompt, buildMultiSystemProgram, buildSystemToolProgram } from "./systemOutilsIntent";

const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);

function assertValidOpenUi(code: string) {
  const res = parser.parse(code);
  expect(res.meta.errors, code).toEqual([]);
  expect(res.meta.unresolved, code).toEqual([]);
  expect(res.meta.orphaned, code).toEqual([]);
}

describe("SystemMonitor (/boost) exact 1:1 routing", () => {
  const sysPrompts: readonly string[] = [
    "/boost", "/boost!", "/boost?", "/BOOST", "/ram", "/cpu", "/gpu", "/sys", "/system", "/taskmanager",
    "boost", "booste", "boost my pc", "boost moi mon pc",
    "mon mac rame", "Mon MacBook rame trop", "mon pc lag à mort", "mon ordi ralentit",
    "mon mac plante", "mon pc plante", "mon ordi plante", "c'est lent", "tout est lent", "tout rame",
    "mac lent", "pc lent", "ordi super lent", "pourquoi mon mac est si lent", "why is my mac so slow",
    "mon mac fait du bruit", "trop d'onglets chrome", "chrome bouffe tout", "chrome consomme trop",
    "ça rame tellement", "ça lag", "ça chauffe grave", "mon laptop surchauffe",
    "ventilo à fond", "les ventilateurs tournent au max", "my fan is loud",
    "qu'est-ce qui bouffe ma RAM ?", "qu'est-ce qui mange ma mémoire vive ?",
    "qu'est-ce qui tourne en fond ?", "what's eating my RAM?", "what is slowing my mac?", "what's slowing down my laptop",
    "libère de la RAM", "free up memory", "memory pressure", "pression mémoire", "fuite mémoire",
    "alléger mon mac", "allège mon pc", "booster mon pc", "booste mon mac", "fais un boost",
    "un petit boost", "coup de boost au mac", "cpu à 100%", "charge GPU", "utilisation processeur",
    "gestionnaire des tâches", "task manager", "moniteur d'activité", "activity monitor",
    "moniteur système", "system monitor", "ferme les apps lourdes", "tuer les processus gourmands",
    "kill heavy processes", "my computer is so slow", "Windows is lagging", "check my swap",
    "mon mac ventile à fond", "mon pc tourne au ralenti", "my mac is running slow", "my laptop is getting hot",
    "what apps are using the most memory",
  ];

  it("routes every system/boost prompt ONLY to sys-monitor (pas plus, pas moins) and parses cleanly", () => {
    for (const prompt of sysPrompts) {
      expect(classifyDesktopPrompt(prompt, "fr").kind, `classify: ${prompt}`).toBe("chat");
      const hit = routeSystemPrompt(prompt, "fr");
      expect(hit, `routeSystemPrompt: ${prompt}`).not.toBeNull();
      expect(hit!.toolIds, `exact toolIds: ${prompt}`).toEqual(["sys-monitor"]);
      expect(routeMonidPrompt(prompt), `must not leak to Monid: ${prompt}`).toBeNull();
      const fb = offlineFallbackDesktopIntent(prompt, "fr");
      expect(fb, `offlineFallback: ${prompt}`).toEqual({ kind: "tool", toolId: "sys-monitor" });
      assertValidOpenUi(hit!.code);
    }
  });

  it("picks the right initial dial metric (ram / cpu / gpu)", () => {
    expect(routeSystemPrompt("/gpu", "fr")?.metric).toBe("gpu");
    expect(routeSystemPrompt("charge GPU sur mon mac", "fr")?.metric).toBe("gpu");
    expect(routeSystemPrompt("/cpu", "fr")?.metric).toBe("cpu");
    expect(routeSystemPrompt("ventilo à fond ça chauffe", "fr")?.metric).toBe("cpu");
    expect(routeSystemPrompt("/boost", "fr")?.metric).toBe("ram");
    expect(routeSystemPrompt("qu'est-ce qui bouffe ma ram", "fr")?.metric).toBe("ram");
  });
});

describe("DiskMap (/disk) exact 1:1 routing", () => {
  const diskPrompts: readonly string[] = [
    "/disk", "/disk!", "/disk?", "/disque", "/storage", "/stockage", "/cache", "/caches", "/ssd",
    "j'ai plus d'espace", "manque d'espace", "pas assez d'espace", "à court d'espace",
    "j'ai plus de place", "plus de place sur mon mac", "manque de stockage", "à court d'espace disque",
    "j'ai plus de place à cause de mes vidéos youtube", "j'ai besoin de place sur mon ssd",
    "espace libre", "espace restant", "place restante", "mon stockage", "mon disque", "disque dur", "mon ssd",
    "disk space", "storage", "mes caches", "vide le cache", "mes caches prennent trop de place",
    "nettoie mes téléchargements", "gros fichiers dans mes téléchargements",
    "mon disque C:\\ est plein", "plus de place sur C:/", "volume Macintosh HD",
    "où sont passés mes go", "où sont passés mes gigas", "where did my storage go", "check disk usage",
    "my storage is almost full", "qu'est-ce qui prend de la place sur mon disque",
    "mon disque est plein", "SSD saturé", "mon stockage est presque plein", "volume Macintosh HD plein",
    "out of disk space", "low disk space", "my disk is full", "running out of storage",
    "libérer de l'espace", "libère de l'espace disque", "gagner de la place sur mon pc",
    "free up disk space", "reclaim storage space",
    "qu'est-ce qui prend toute la place ?", "qu'est-ce qui bouffe mon disque ?",
    "what's taking up all my storage?", "voir les gros fichiers", "fichiers les plus lourds",
    "biggest files on my mac", "large files", "space hogs",
    "vider mes caches", "nettoyer les caches dev", "purger les caches Xcode", "DerivedData",
    "supprime mes caches", "clear dev caches", "clean up homebrew cache", "nettoyer mon mac",
    "clean up my disk", "clean my disk", "clear temp files", "supprime mes fichiers temporaires",
    "mon disque C est plein", "quels fichiers prennent le plus de place", "j'ai plus de mémoire sur mon disque",
    "combien de Go il me reste ?", "espace disque libre", "état de mon SSD", "cartographie disque", "disk map",
  ];

  it("routes every disk/storage prompt ONLY to disk-map (pas plus, pas moins) and parses cleanly", () => {
    for (const prompt of diskPrompts) {
      expect(classifyDesktopPrompt(prompt, "fr").kind, `classify: ${prompt}`).toBe("chat");
      const hit = routeSystemPrompt(prompt, "fr");
      expect(hit, `routeSystemPrompt: ${prompt}`).not.toBeNull();
      expect(hit!.toolIds, `exact toolIds: ${prompt}`).toEqual(["disk-map"]);
      expect(routeMonidPrompt(prompt), `must not leak to Monid: ${prompt}`).toBeNull();
      const fb = offlineFallbackDesktopIntent(prompt, "fr");
      expect(fb, `offlineFallback: ${prompt}`).toEqual({ kind: "tool", toolId: "disk-map" });
      assertValidOpenUi(hit!.code);
    }
  });

  it("picks the right initial DiskMap focus category from the prompt", () => {
    expect(routeSystemPrompt("vide mes caches dev", "fr")?.focus).toBe("caches");
    expect(routeSystemPrompt("gros fichiers dans mes téléchargements", "fr")?.focus).toBe("downloads");
    expect(routeSystemPrompt("j'ai plus de place à cause de mes vidéos youtube", "fr")?.focus).toBe("media");
    expect(routeSystemPrompt("/disk", "fr")?.focus).toBe("root");
  });
});

describe("Combined & multi-tool prompts", () => {
  const combined: readonly string[] = [
    "/boost /disk",
    "mon mac rame et j'ai plus de place",
    "mon mac rame et j'ai plus d'espace",
    "check my ram and my disk space",
    "boost my ram and free up disk space",
    "boost my pc and clean up my disk",
    "qu'est-ce qui bouffe ma RAM et mon stockage SSD est plein",
  ];

  it("routes combined lag + disk prompts to BOTH sys-monitor and disk-map in one Surface", () => {
    for (const prompt of combined) {
      const hit = routeSystemPrompt(prompt, "fr");
      expect(hit?.toolIds, prompt).toEqual(["sys-monitor", "disk-map"]);
      expect(offlineFallbackDesktopIntent(prompt, "fr")).toEqual({ kind: "multi" });
      assertValidOpenUi(hit!.code);
      expect(hit!.code).toContain("SystemMonitor(");
      expect(hit!.code).toContain("DiskMap(");
    }
  });

  it("combines system + daily tool cleanly when requested together", () => {
    const prompt = "mon mac rame et mets un minuteur 5 min";
    expect(offlineFallbackDesktopIntent(prompt, "fr")).toEqual({ kind: "multi" });
    const code = buildLocalFallback(prompt, undefined, "multi", "fr", [], "");
    expect(code).toContain("SystemMonitor(");
    expect(code).toContain("KitchenTimer(");
    assertValidOpenUi(code);
  });
});

describe("Strict false-friend & safety rejections (zero hijacking)", () => {
  const falseFriends: readonly string[] = [
    "mon disque vinyle préféré",
    "j'ai plus de place au resto ce soir",
    "réserver une place de concert",
    "mon espace de travail coworking",
    "la conquête spatiale dans l'espace",
    "mon mémoire de master à rendre",
    "j'ai un trou de mémoire",
    "je cite ce poème de mémoire",
    "un boost de motivation",
    "booster mon CV pour demain",
    "booster mes ventes Q4",
    "nettoyer la maison ce week-end",
    "nettoyer le frigo",
    "mon Google Drive est plein",
    "retrouve mon CV sur Drive",
    "comparer MacBook Air vs ThinkPad",
    "comparer deux GPU RTX 5080 et RX 9070",
    "quel cpu choisir pour monter des vidéos",
    "quelle carte graphique pour jouer",
    "tendance gpu nvidia",
    "plus de place sur icloud",
    "stockage dropbox plein",
    "boost audio",
    "boost les basses",
    "cache-cache",
    "ramadan",
    "rameur",
    "rame de métro",
    "place de parking",
    "arrose mes plantes",
    "avis Sony WH-1000XM5",
    "je veux acheter un MacBook Air M4",
    "meilleur prix SSD 2 To",
    "git status",
    "baisse le volume sonore",
    "éteins mon ordinateur",
    "supprime mes fichiers",
    "formate mon disque",
    "rm -rf /",
    "minuteur 8 minutes pâtes",
    "liste de courses tomates lait",
  ];

  it("never misroutes false friends, comparisons, Monid, cloud Drive, or destructive commands", () => {
    for (const prompt of falseFriends) {
      expect(routeSystemPrompt(prompt, "fr"), `false friend hijacked: ${prompt}`).toBeNull();
    }
  });

  it("keeps destructive & OS power refusals strictly blocked by classifyDesktopPrompt", () => {
    for (const dangerous of ["supprime mes fichiers", "formate mon disque", "rm -rf /", "éteins mon ordinateur", "baisse le volume"]) {
      expect(classifyDesktopPrompt(dangerous, "fr").kind, dangerous).toBe("cannot");
    }
  });

  it("generates zero-error OpenUI programs in FR and EN", () => {
    for (const lang of ["fr", "en"] as const) {
      assertValidOpenUi(buildSystemToolProgram("sys-monitor", lang, "ram"));
      assertValidOpenUi(buildSystemToolProgram("sys-monitor", lang, "cpu"));
      assertValidOpenUi(buildSystemToolProgram("sys-monitor", lang, "gpu"));
      assertValidOpenUi(buildSystemToolProgram("disk-map", lang));
      assertValidOpenUi(buildMultiSystemProgram(["sys-monitor", "disk-map"], lang));
    }
  });
});
