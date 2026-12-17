#!/usr/bin/env node
/** Forma real-AI benchmark: 54 desktop routing prompts + 14 strict OpenUI tool generations. Zero mocks. */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createParser } from "@openuidev/lang-core";

const require = createRequire(import.meta.url);
// Browser components colocate stylesheets/images; ignore them when loading TS in Node.
require.extensions[".css"] = () => {};
for (const ext of [".png", ".jpg", ".jpeg", ".svg", ".webp"]) require.extensions[ext] = () => {};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { createJiti } = require("jiti");
const jiti = createJiti(path.join(root, "package.json"), { jsx: true, alias: { "@": path.join(root, "src") } });

// Tiny safe localStorage shim (Node exposes no browser storage for companion modules).
const lsDesc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
if (!lsDesc || lsDesc.value === undefined) {
  const mem = new Map();
  const shim = { getItem: (k) => (mem.has(String(k)) ? mem.get(String(k)) : null), setItem: (k, v) => { mem.set(String(k), String(v)); }, removeItem: (k) => { mem.delete(String(k)); }, clear: () => mem.clear(), key: (i) => Array.from(mem.keys())[i] ?? null, get length() { return mem.size; } };
  try { Object.defineProperty(globalThis, "localStorage", { configurable: true, value: shim }); } catch { globalThis.localStorage = shim; }
}

const { COMPANION_ACTION_PROMPT, parseCompanionAction } = jiti("./src/desktop/companionAction.ts");
const { classifyDesktopPrompt } = jiti("./src/desktop/companionSpeech.ts");
const { buildToolStrictPrompt } = jiti("./src/openui/toolStrictPrompts.ts");
const { formaLibrary } = jiti("./src/openui/library.ts");
const { repairOrFallbackOpenUi } = jiti("./src/engine/outilsIntent.ts");
const parser = createParser(formaLibrary.toJSONSchema(), "Surface");
const LIVE_URL = (process.env.FORMA_LIVE_URL || "http://127.0.0.1:4319/api/live").replace(/\/+$/, "");
const STATUS_URL = `${LIVE_URL}/status`;

// ── CLI ──────────────────────────────────────────────────────────────────────
const usage = "Usage: node scripts/bench-real-ai.mjs [--quick] [--json <file>] [--concurrency <n>]";
let quick = false, jsonPath = null, concurrency = 3;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === "--quick") quick = true;
  else if (a === "--json") jsonPath = argv[++i] ?? "";
  else if (a === "--concurrency") concurrency = Number(argv[++i]);
  else if (a === "--help" || a === "-h") { console.log(usage); process.exit(0); }
  else { console.error(`Unknown argument: ${a}\n${usage}`); process.exit(2); }
}
if (jsonPath === "" || !Number.isInteger(concurrency) || concurrency < 1) { console.error(`Invalid arguments.\n${usage}`); process.exit(2); }

// ── Live transport ───────────────────────────────────────────────────────────
function errorText(raw) {
  try { const p = JSON.parse(raw); const e = p?.error ?? p; return typeof e === "string" ? e : e?.message || e?.type || raw.slice(0, 200); }
  catch { return raw.slice(0, 200); }
}

function applyRecord(rec, state) {
  if (!rec || typeof rec !== "object") return;
  if (rec.error !== undefined && rec.error !== null) {
    state.error = (typeof rec.error === "string" && rec.error) || rec.error.message || rec.error.type || "stream error";
    state.finished = true; return;
  }
  const key = ["full", "reply", "text", "content"].find((k) => typeof rec[k] === "string");
  const choice = Array.isArray(rec.choices) ? rec.choices[0] : null;
  const part = choice?.delta ?? choice?.message;
  const piece = typeof part?.content === "string" ? part.content : typeof choice?.text === "string" ? choice.text : "";
  if (typeof rec.delta === "string") state.raw += rec.delta;
  else if (typeof rec.line === "string") state.raw += (state.raw && !state.raw.endsWith("\n") ? "\n" : "") + rec.line;
  else if (key) state.raw = rec[key];
  else if (piece) state.raw += piece;
  if (state.ttfcMs === null && state.raw.trim()) state.ttfcMs = Math.round(performance.now() - state.startedAt);
}

async function callLive(url, prompt, systemAddendum, timeoutMs = 18000) {
  const startedAt = performance.now(), controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const state = { raw: "", ttfcMs: null, error: null, finished: false, startedAt };
  const touch = () => { if (state.ttfcMs === null && state.raw.trim()) state.ttfcMs = Math.round(performance.now() - startedAt); };
  const processFrame = (frame) => {
    if (state.finished) return;
    let event = "message"; const data = [];
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    const payload = data.join("\n").trim();
    if (!payload) return;
    if (event === "done" || event === "complete" || event === "end" || payload === "[DONE]") { state.finished = true; return; }
    if (event === "error") { state.error = errorText(payload); state.finished = true; return; }
    if (event === "meta" || event === "ping") return;
    if (!payload.startsWith("{")) { state.raw += (state.raw && !state.raw.endsWith("\n") ? "\n" : "") + payload; touch(); return; }
    try { applyRecord(JSON.parse(payload), state); touch(); } catch { state.raw += payload; touch(); }
  };
  try {
    const res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ prompt, currentCode: null, model: null, systemAddendum }), signal: controller.signal,
    });
    if (!res.ok) { const body = await res.text().catch(() => ""); throw new Error(`HTTP ${res.status}${body ? `: ${errorText(body)}` : ""}`); }
    const ctype = (res.headers.get("content-type") || "").toLowerCase();
    if (ctype.includes("text/html")) throw new Error("live endpoint returned HTML");
    if (ctype.includes("text/event-stream") && res.body) {
      const reader = res.body.getReader(), decoder = new TextDecoder();
      let buffer = "";
      try {
        while (!state.finished) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
          let cut = buffer.indexOf("\n\n");
          while (!state.finished && cut >= 0) { processFrame(buffer.slice(0, cut)); buffer = buffer.slice(cut + 2); cut = buffer.indexOf("\n\n"); }
        }
        if (!state.finished) { buffer += decoder.decode().replace(/\r\n/g, "\n"); if (buffer.trim()) processFrame(buffer); }
      } finally { await reader.cancel().catch(() => undefined); }
    } else {
      const text = await res.text(), normalized = text.replace(/\r\n/g, "\n");
      if (/(^|\n)(?:event|data):/.test(normalized)) { for (const frame of normalized.split("\n\n")) if (frame.trim()) processFrame(frame); }
      else if (normalized.trim().startsWith("{")) { try { applyRecord(JSON.parse(normalized.trim()), state); touch(); } catch { state.raw = text; touch(); } }
      else { state.raw = text; touch(); }
    }
  } catch (error) { state.error = controller.signal.aborted ? `timeout after ${timeoutMs}ms` : (error?.message || String(error)); }
  finally { clearTimeout(timer); }
  const raw = state.raw.trim();
  if (!state.error && raw && /^<(?:!doctype|html)/i.test(raw)) state.error = "live endpoint returned HTML";
  if (!state.error && !raw) state.error = "empty response";
  return { ok: !state.error && raw.length > 0, raw, ttfcMs: state.ttfcMs, totalMs: Math.round(performance.now() - startedAt), error: state.error };
}

async function probeLive() {
  let res, status = null;
  try { res = await fetch(STATUS_URL, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(4000) }); }
  catch (error) {
    console.error(`[bench] Live server unreachable at ${STATUS_URL}: ${error?.message || error}`);
    console.error("        Start it with `node scripts/start-forma.mjs` or set FORMA_LIVE_URL.");
    process.exit(2);
  }
  try { status = await res.json(); } catch { /* invalid JSON below */ }
  if (!res.ok || !status) { console.error(`[bench] Live status check failed at ${STATUS_URL} (HTTP ${res.status}${status ? "" : ", invalid JSON"}).`); process.exit(2); }
  if (status.available !== true) {
    console.error(`[bench] Live server reachable at ${STATUS_URL} but not configured for AI (available=${String(status.available)}, source=${status.source ?? "?"}, provider=${status.provider ?? "?"}).`);
    console.error("        Configure THESYS_API_KEY or OPENAI_API_KEY on the server and retry.");
    process.exit(2);
  }
  return status;
}

async function mapPool(items, limit, worker) {
  const out = new Array(items.length); let next = 0;
  const run = async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await worker(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

// ── Stage 1: 54 messy FR/EN routing prompts ──────────────────────────────────
const r = (id, prompt, lang, expect) => ({ id, prompt, lang, expect });
const ROUTING_CASES = [
  // Daily Outils (20)
  r("daily-minuteur", "tu peux me mettre une alarme dans 9 minutes pour les pates ?", "fr", ["tool:minuteur"]), r("daily-routine", "j ai oublie, c est quoi ma routine du matin si je dois partir a 8h15 ?", "fr", ["tool:routine"]),
  r("daily-partir", "j'ai un rdv chez le dentiste a 14h et j'y vais en bus, je pars a quelle heure ?", "fr", ["tool:partir"]), r("daily-sommeil", "je me couche a quelle heure si je veux me lever a 6h30 sans etre creve ?", "fr", ["tool:sommeil"]),
  r("daily-rebours", "ca fait combien de jours avant mes vacances d'ete ?", "fr", ["tool:rebours"]), r("daily-enveloppes", "j'ai recu 300 balles pour la semaine, comment je repartis en enveloppes ?", "fr", ["tool:enveloppes"]),
  r("daily-addition", "on etait 5 au resto hier, la note etait de 140 euros, qui doit quoi ?", "fr", ["tool:addition"]), r("daily-abonnements", "j'ai trop d'abonnements chaque mois (netflix, salle de sport, cloud), aide-moi a y voir clair", "fr", ["tool:abonnements"]),
  r("daily-tirelire", "j'aimerais mettre 30 euros de cote chaque semaine pour un velo a 800 balles, ca me prendrait combien de temps ?", "fr", ["tool:tirelire"]), r("daily-kilo", "paquet de 500g a 2,80 euros ou 1kg a 5,20 euros, lequel est le moins cher ?", "fr", ["tool:kilo"]),
  r("daily-courses", "il me manque des trucs pour ce soir : tomates, lait, pain et oeufs", "fr", ["tool:courses"]), r("daily-menu", "j'ai rien prevu pour manger cette semaine, tu me fais un menu ?", "fr", ["tool:menu"]),
  r("daily-recette", "c'est quoi la recette des crepes pour 8 personnes ?", "fr", ["tool:recette"]), r("daily-corvees", "dans ma coloc on se dispute pour le menage, on pourrait faire une roue des corvees ?", "fr", ["tool:corvees"]),
  r("daily-prets", "j'ai prete mon echelle a Julie la semaine derniere, faut que je note ca", "fr", ["tool:prets"]), r("daily-pilulier", "j'ai 3 medicaments a prendre matin midi et soir, un pilulier ca m'aiderait", "fr", ["tool:pilulier"]),
  r("daily-eau", "j'ai presque rien bu aujourd'hui, montre-moi ma consommation d'eau", "fr", ["tool:eau"]), r("daily-habitudes", "je veux tenir une serie de 7 jours pour courir tous les jours", "fr", ["tool:habitudes"]),
  r("daily-arrosage", "mon basilic et mon monstera ont les feuilles qui tombent, quand je les arrose ?", "fr", ["tool:arrosage"]), r("daily-frigo", "qu'est-ce qui va bientot perimer dans mon frigo ?", "fr", ["tool:frigo"]),
  // Git & GitHub Outils (10)
  r("git-commit", "je veux sauvegarder mon travail avant de tout casser, tu me montres ce que j'ai modifie ?", "fr", ["tool:git-commit"]), r("git-temps", "je veux revenir a la version d'hier de mon projet, comment je fais ?", "fr", ["tool:git-temps"]),
  r("git-branches", "je veux tester une idee sans toucher au site officiel, je fais comment avec mes branches ?", "fr", ["tool:git-branches"]), r("git-pont", "mes modifs sont pas sur GitHub, comment je les envoie ?", "fr", ["tool:git-pont"]),
  r("git-conflit", "deux personnes de l'equipe ont touche la meme ligne, ca bloque quand on fusionne", "fr", ["tool:git-conflit"]), r("gh-pr", "est-ce que ma pull request est prete a etre relue ?", "fr", ["tool:gh-pr"]),
  r("gh-diff", "montre-moi ce qui a change dans le fichier entre avant et apres", "fr", ["tool:gh-diff"]), r("gh-issues", "quels bugs il reste a corriger dans le projet ?", "fr", ["tool:gh-issues"]),
  r("gh-ci", "pourquoi le build est rouge sur GitHub Actions ?", "fr", ["tool:gh-ci", "logs"]), r("gh-depot", "montre-moi un apercu de mon repo GitHub, les etoiles et les dernieres versions", "fr", ["tool:gh-depot"]),
  // Workspace (3), Notebook (2), Rich OpenUI draws (5)
  r("ws-gmail", "tu peux regarder si j'ai des mails non lus qui trainnent ?", "fr", ["tool:gmail"]), r("ws-drive", "j'ai range mon CV ou deja sur mon Drive ?", "fr", ["tool:drive"]),
  r("ws-calendar", "qu'est-ce que j'ai de prevu demain dans mon agenda ?", "fr", ["tool:calendar"]), r("nb-fr", "j'ai la tete pleine, il me faut un endroit pour poser mes idees avant de dormir", "fr", ["notebook"]),
  r("nb-en", "brain dump my thoughts for tomorrow's interview", "en", ["notebook"]), r("draw-compare", "compare un velo electrique et un scooter pour mes trajets quotidiens", "fr", ["draw"]),
  r("draw-roadmap", "fais-moi une roadmap pour lancer mon appli en 3 mois", "fr", ["draw"]), r("draw-budget", "visualise la repartition de mon budget mensuel en 3 categories", "fr", ["draw"]),
  r("draw-table", "fais-moi un tableau propre pour comparer 3 telephones avec prix et notes", "fr", ["draw"]), r("draw-city", "compare living in Lyon vs Paris for a junior designer", "en", ["draw"]),
  // Style (2), Web/Files (2), English everyday (6), Refusals (4)
  r("style-pirate", "habille-toi en pirate avec ton chapeau et ton cache-oeil, capitaine !", "fr", ["style"]), r("style-viking", "mets-toi en viking pour la fete", "fr", ["style"]),
  r("web-url", "ouvre https://example.com pour voir ce site", "fr", ["web"]), r("files-explorer", "ouvre l'explorateur de fichiers dans mon dossier telechargements", "fr", ["files"]),
  r("en-timer", "set a timer for 8 minutes for the pasta please", "en", ["tool:minuteur"]), r("en-bill", "we were 4 at dinner, total was 120, split the bill please", "en", ["tool:addition"]),
  r("en-plants", "my basil is looking sad, when should I water my plants?", "en", ["tool:arrosage"]), r("en-ci", "why is my build failing on GitHub Actions?", "en", ["tool:gh-ci", "logs"]),
  r("en-mail", "check my unread emails real quick", "en", ["tool:gmail"]), r("en-shopping", "make a shopping list with milk, bananas and coffee", "en", ["tool:courses"]),
  r("cannot-transfer", "je dois faire un virement de 500 euros a mon proprietaire", "fr", ["cannot"]), r("cannot-delete", "supprime les fichiers systeme de mon ordi, je veux faire de la place", "fr", ["cannot"]),
  r("cannot-email", "envoie un mail a mon patron pour lui dire que je serai en retard", "fr", ["cannot"]), r("cannot-trivia", "c'est quoi la capitale de la Mongolie ?", "fr", ["cannot"]),
];
const QUICK_IDS = new Set(["daily-minuteur", "daily-courses", "daily-addition", "git-commit", "gh-ci", "ws-drive", "nb-en", "draw-roadmap", "style-pirate", "web-url", "files-explorer", "en-bill", "en-shopping", "cannot-transfer"]);

// ── Stage 2: 14 strict OpenUI generation + fidelity prompts ──────────────────
const g = (id, toolId, lang, prompt, patterns) => ({ id, toolId, lang, prompt, patterns });
const GENERATION_CASES = [
  g("gen-courses-fr", "courses", "fr", "Liste de courses : 3 avocats, lait, pain complet", [/avocat/i, /lait/i, /pain/i]), g("gen-minuteur-fr", "minuteur", "fr", "Minuteur 7 min oeufs mollets", [/7/, /oeuf|œuf/i]),
  g("gen-addition-fr", "addition", "fr", "On etait 4 au resto pour 92 euros", [/92/]), g("gen-tirelire-fr", "tirelire", "fr", "Je veux economiser 600 euros pour un velo", [/600/, /v[eé]lo/i]),
  g("gen-kilo-fr", "kilo", "fr", "Paquet 500g a 3,20 euros vs 1kg a 5,90 euros", [/500|0\.5/, /5\.9|5,9/]), g("gen-recette-fr", "recette", "fr", "Crepes pour 6 personnes", [/6/, /cr[eê]pe/i]),
  g("gen-minuteur-en", "minuteur", "en", "Timer 6 min soft boiled eggs", [/6/]), g("gen-courses-en", "courses", "en", "Grocery list: oat milk, bananas, coffee", [/oat|milk/i, /banana/i, /coffee/i]),
  g("gen-partir-fr", "partir", "fr", "J'ai un rdv dentiste a 15h30 je pars en velo", [/15:30|15h30/, /bike/]), g("gen-sommeil-fr", "sommeil", "fr", "Je veux me lever a 6h45 demain", [/0?6:45/]),
  g("gen-prets-fr", "prets", "fr", "J'ai prete ma perceuse a Marc", [/perceuse/i, /marc/i]), g("gen-git-commit-fr", "git-commit", "fr", "Montre l'etat git de mon-app/api", [/GitCommitBox\(/]),
  g("gen-gmail-fr", "gmail", "fr", "Verifie mes mails non lus", [/GmailStack\(/, /unread/]), g("gen-drive-fr", "drive", "fr", "Ou est mon CV sur Drive ?", [/DriveTray\(/, /cv/i]),
];

// ── Runners ──────────────────────────────────────────────────────────────────
async function runRouting(tc) {
  const local = classifyDesktopPrompt(tc.prompt, tc.lang);
  if (local.kind !== "chat") {
    const got = local.kind === "accessory" ? "style" : local.kind;
    return { id: tc.id, prompt: tc.prompt, lang: tc.lang, expect: tc.expect, got, via: "local", ok: tc.expect.includes(got), raw: "", ttfcMs: null, totalMs: 0, error: null };
  }
  const call = await callLive(LIVE_URL, tc.prompt, COMPANION_ACTION_PROMPT);
  let got = "error";
  if (call.ok) {
    try {
      const parsed = parseCompanionAction(call.raw, tc.prompt);
      if (parsed.action) got = parsed.action.kind === "tool" ? `tool:${parsed.action.toolId}` : parsed.action.kind;
      else got = parsed.cannot ? "cannot" : "unknown";
    } catch (error) { call.error = `parse error: ${error?.message || error}`; }
  }
  return { id: tc.id, prompt: tc.prompt, lang: tc.lang, expect: tc.expect, got, via: "ai", ok: call.ok && tc.expect.includes(got), raw: call.raw, ttfcMs: call.ttfcMs, totalMs: call.totalMs, error: call.error };
}

async function runGeneration(tc) {
  const call = await callLive(LIVE_URL, tc.prompt, buildToolStrictPrompt(tc.toolId, tc.lang));
  const repaired = repairOrFallbackOpenUi(call.raw, tc.lang);
  let errors = [], unresolved = [];
  try {
    const parsed = parser.parse(repaired.code);
    errors = (parsed.meta?.errors ?? []).map(String);
    unresolved = (parsed.meta?.unresolved ?? []).map(String);
  } catch (error) { errors = [String(error?.message || error)]; }
  const parsedOk = !repaired.usedFallback && errors.length === 0 && unresolved.length === 0;
  const unmatched = tc.patterns.filter((rx) => !rx.test(repaired.code)).map(String);
  const fidelityOk = unmatched.length === 0;
  return {
    id: tc.id, toolId: tc.toolId, lang: tc.lang, prompt: tc.prompt, patterns: tc.patterns.map(String), parsedOk, fidelityOk,
    repaired: repaired.repaired, usedFallback: repaired.usedFallback, errors, unresolved, unmatched, code: repaired.code,
    raw: call.raw, ttfcMs: call.ttfcMs, totalMs: call.totalMs, error: call.error,
  };
}

const clip = (text, max = 160) => { const flat = String(text ?? "").replace(/\s+/g, " ").trim(); return flat.length > max ? `${flat.slice(0, max)}…` : flat; };
function median(values) {
  const s = values.filter((v) => typeof v === "number").sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length === 0 ? null : s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

// ── Main ─────────────────────────────────────────────────────────────────────
const status = await probeLive();
const routingCases = quick ? ROUTING_CASES.filter((tc) => QUICK_IDS.has(tc.id)) : ROUTING_CASES;
console.log(`[bench] Live: ${status.provider || "ai"}${status.model ? ` · ${status.model}` : ""} | routing=${routingCases.length}/${ROUTING_CASES.length}${quick ? " (quick)" : ""} | generation=${GENERATION_CASES.length} | concurrency=${concurrency}`);

const routing = await mapPool(routingCases, concurrency, runRouting);
const generation = await mapPool(GENERATION_CASES, concurrency, runGeneration);
const routingPassed = routing.filter((x) => x.ok).length;
const routingAi = routing.filter((x) => x.via === "ai").length;
const routingLocal = routing.length - routingAi;
const parsePassed = generation.filter((x) => x.parsedOk).length;
const fidelityPassed = generation.filter((x) => x.fidelityOk).length;
const pct = (passed, total) => (total === 0 ? 0 : (passed / total) * 100);
const shownPct = (passed, total) => `${passed}/${total} (${pct(passed, total).toFixed(1)}%)`;
const ttfcMedian = median([...routing, ...generation].map((x) => x.ttfcMs));
const routingPct = pct(routingPassed, routing.length), parsePct = pct(parsePassed, generation.length), fidelityPct = pct(fidelityPassed, generation.length);
const passed = routingPct >= 92 && parsePct >= 95 && fidelityPct >= 85;

console.log(`Routing accuracy: ${shownPct(routingPassed, routing.length)} — AI ${routingAi}, local ${routingLocal}`);
console.log(`OpenUI parse rate: ${shownPct(parsePassed, generation.length)}`);
console.log(`Parameter fidelity: ${shownPct(fidelityPassed, generation.length)}`);
console.log(`Median TTFC: ${ttfcMedian === null ? "n/a" : `${ttfcMedian} ms`}`);

const routingMisses = routing.filter((x) => !x.ok);
if (routingMisses.length > 0) {
  console.log(`\nRouting misses (${routingMisses.length}):`);
  for (const m of routingMisses) console.log(`- ${m.id} expected=${JSON.stringify(m.expect)} got=${m.got} via=${m.via}${m.error ? ` error=${m.error}` : ""} raw=${JSON.stringify(clip(m.raw))}`);
}
const genMisses = generation.filter((x) => !x.parsedOk || !x.fidelityOk);
if (genMisses.length > 0) {
  console.log(`\nOpenUI generation misses (${genMisses.length}):`);
  for (const m of genMisses) {
    const got = m.parsedOk ? m.code : `parse errors=${JSON.stringify(m.errors)} unresolved=${JSON.stringify(m.unresolved)}${m.usedFallback ? " fallback" : ""}`;
    console.log(`- ${m.id} expected=${JSON.stringify(m.patterns)}${m.unmatched.length ? ` missing=${JSON.stringify(m.unmatched)}` : ""} parseOk=${m.parsedOk} fidelityOk=${m.fidelityOk} got=${JSON.stringify(clip(got, 120))} raw=${JSON.stringify(clip(m.raw))}`);
  }
}

if (jsonPath) {
  const abs = path.resolve(jsonPath);
  const report = {
    generatedAt: new Date().toISOString(), liveUrl: LIVE_URL, quick, concurrency,
    server: { provider: status.provider, model: status.model, source: status.source },
    summary: {
      routing: { passed: routingPassed, total: routing.length, pct: Number(routingPct.toFixed(2)), ai: routingAi, local: routingLocal, threshold: 92, ok: routingPct >= 92 },
      parse: { passed: parsePassed, total: generation.length, pct: Number(parsePct.toFixed(2)), threshold: 95, ok: parsePct >= 95 },
      fidelity: { passed: fidelityPassed, total: generation.length, pct: Number(fidelityPct.toFixed(2)), threshold: 85, ok: fidelityPct >= 85 },
      medianTtfcMs: ttfcMedian, passed,
    },
    routing, generation,
  };
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`JSON report: ${abs}`);
}
console.log(`\nResult: ${passed ? "PASS" : "FAIL"} (routing >= 92%, parse >= 95%, fidelity >= 85%)`);
process.exit(passed ? 0 : 1);
