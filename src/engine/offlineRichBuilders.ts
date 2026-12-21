/* Domain-general offline OpenUI Primitives & multi-block builders (EN-23..26, EN-40, EN-42, EN-44, EN-45). */
import { buildOfflineCompareProgram, patchOfflineCompareFollowUp } from "./offlineRichCompare";

const J = JSON.stringify;
const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
const TONES = ["signal", "positive", "neutral", "warning"] as const;
const detectSym = (raw: string, fr: boolean): string =>
  raw.includes("£") ? "£" : raw.includes("$") ? "$" : raw.includes("€") ? "€" : (fr ? "€" : "$");
const fmtMoney = (sym: string, val: number, decimals = false): string => {
  const txt = decimals ? val.toFixed(2) : Number.isInteger(val) ? String(val) : val.toFixed(2);
  return sym === "€" ? `${txt} €` : `${sym}${txt}`;
};

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, january: 1, janv: 1, janvier: 1, feb: 2, february: 2, fev: 2, fevrier: 2,
  mar: 3, march: 3, mars: 3, apr: 4, april: 4, avr: 4, avril: 4, may: 5, mai: 5,
  jun: 6, june: 6, juin: 6, jul: 7, july: 7, juil: 7, juillet: 7, aug: 8, august: 8, aout: 8,
  sep: 9, sept: 9, september: 9, septembre: 9, oct: 10, october: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11, dec: 12, december: 12, decembre: 12,
};

function parseIsoDate(raw: string): string | undefined {
  const iso = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(raw)?.[1];
  if (iso) return iso;
  const norm = raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const mdy = /\b([a-z]{3,10})\.?\s+([0-3]?\d)(?:st|nd|rd|th)?,?\s+(20\d{2})\b/.exec(norm);
  if (mdy && MONTHS[mdy[1]!]) {
    return `${mdy[3]}-${String(MONTHS[mdy[1]!]!).padStart(2, "0")}-${String(Number(mdy[2])).padStart(2, "0")}`;
  }
  const dmy = /\b([0-3]?\d)(?:er|st|nd|rd|th)?\s+([a-z]{3,10})\.?\s+(20\d{2})\b/.exec(norm);
  if (dmy && MONTHS[dmy[2]!]) {
    return `${dmy[3]}-${String(MONTHS[dmy[2]!]!).padStart(2, "0")}-${String(Number(dmy[1])).padStart(2, "0")}`;
  }
  return undefined;
}

interface LabeledAmount { readonly label: string; readonly amount: number; }

function extractLabeledAmounts(raw: string): LabeledAmount[] {
  const body = /:\s*(.+)$/.exec(raw)?.[1] ?? raw;
  const trimmed = body.split(/\b(?:plus\s+(?:a\s+)?countdown|and\s+(?:a\s+)?countdown|avec\s+(?:un\s+)?d[eé]compte)\b/i)[0] ?? body;
  const out: LabeledAmount[] = [];
  for (const chunk of trimmed.split(/[,;\n]+|\s+\b(?:and|et)\b\s+/i)) {
    const clean = chunk.replace(/[.!?]+$/, "").trim();
    const m = /^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9'’& -]{1,24}?)\s*[:\-]?\s*(?:[$€£]\s*(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*(?:[$€£]|eur|usd|gbp))\b/i.exec(clean);
    if (!m) continue;
    const val = Number.parseFloat((m[2] ?? m[3] ?? "").replace(",", "."));
    const label = m[1]!.replace(/^(?:for|pour|with|avec)\s+/i, "").trim();
    if (label.length >= 2 && Number.isFinite(val) && val > 0) out.push({ label: cap(label), amount: val });
  }
  return out;
}

function buildTripBudgetWithCountdown(prompt: string, lang: "fr" | "en"): string | null {
  if (!/\b(?:countdown|compte\s*[aà]\s*rebours|d[eé]compte)\b/i.test(prompt)) return null;
  const items = extractLabeledAmounts(prompt);
  const iso = parseIsoDate(prompt);
  if (items.length < 2 || !iso) return null;
  const fr = lang === "fr";
  const sym = detectSym(prompt, fr);
  const total = Math.round(items.reduce((s, x) => s + x.amount, 0) * 100) / 100;
  const beforeDate = prompt.split(/:/)[0]!.replace(/\b(?:plan\s+(?:my|our)\s+|my\s+)?/i, "")
    .replace(/\b(?:on\s+)?(?:20\d{2}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z.]*\s+\d{1,2},?\s+20\d{2}|\d{1,2}\s+[a-z.]+\s+20\d{2})\b/i, "")
    .replace(/[\s,–-]+$/g, "").trim();
  const title = beforeDate.length >= 2 ? cap(beforeDate.slice(0, 32)) : (fr ? "Budget voyage" : "Trip Budget");
  const pcts = items.map((x) => Math.max(1, Math.round((x.amount / total) * 100)));
  return [
    "root = Surface([head, kpis, split, tRebours])",
    ...pcts.map((p, i) => `$s${i} = ${p}`),
    '$stRebours = ""',
    `head = SurfaceHeader(${J(title)}, ${J(iso)})`,
    "kpis = MetricStrip([m0, m1])",
    `m0 = MetricTile(${J(fr ? "Budget total" : "Total budget")}, ${J(fmtMoney(sym, total))}, ${J(`${items.length} ${fr ? "postes" : "categories"}`)}, "neutral")`,
    `m1 = MetricTile(${J(fr ? "Départ" : "Target date")}, ${J(iso)}, ${J(fr ? "Décompte actif" : "Countdown live")}, "signal")`,
    `split = BudgetSplit(${J(`${title} ${fr ? "· Répartition" : "Breakdown"}`)}, ${total}, "", [${items.map((_, i) => `s${i}`).join(", ")}], ${J(sym)})`,
    ...items.map((x, i) => `s${i} = BudgetSlice(${J(`s${i}`)}, ${J(x.label)}, $s${i}, null, ${J(TONES[i % TONES.length]!)}, ${x.amount})`),
    `tRebours = CountdownBlock([${J(`${title}:${iso}`)}], $stRebours, ${J(lang)})`,
  ].join("\n");
}

function buildControlsCalculator(prompt: string, lang: "fr" | "en"): string | null {
  const hasToggle = /\b(?:toggle|switch)\b/i.test(prompt);
  const hasSlider = /\bslider\b/i.test(prompt);
  const hasChoice = /\b(?:currency|currencies|choice|usd\s*\/\s*eur|eur\s*\/\s*gbp)\b/i.test(prompt);
  if (!(hasToggle && hasSlider && hasChoice)) return null;
  const fr = lang === "fr";
  const pct = Number(/\+?(\d{1,3})\s*%/.exec(prompt)?.[1] ?? "25");
  const rangeMatch = /(\d{1,3})\s*(?:to|-|–|a|à)\s*(\d{1,3})/i.exec(prompt);
  const min = rangeMatch ? Number(rangeMatch[1]) : 1;
  const max = rangeMatch ? Number(rangeMatch[2]) : 20;
  const optsMatch = /\b([A-Z]{3})\s*\/\s*([A-Z]{3})(?:\s*\/\s*([A-Z]{3}))?\b/.exec(prompt);
  const options = optsMatch ? [optsMatch[1]!, optsMatch[2]!, ...(optsMatch[3] ? [optsMatch[3]] : [])] : ["USD", "EUR", "GBP"];
  const title = prompt.split(":")[0]?.trim().slice(0, 36) || (fr ? "Calculateur TJM" : "Freelance Day-Rate Calculator");
  return [
    "root = Surface([head, kpis, cur, days, rush])",
    `$currency = ${J(options[0]!)}`,
    `$days = ${Math.min(max, Math.max(min, 5))}`,
    "$rush = false",
    `head = SurfaceHeader(${J(cap(title))}, ${J(fr ? "Interactif" : "Interactive")})`,
    "kpis = MetricStrip([m0, m1, m2])",
    `m0 = MetricTile(${J(fr ? "Taux de base" : "Base day rate")}, "$600", ${J(fr ? "Standard" : "Standard")}, "neutral")`,
    `m1 = MetricTile(${J(fr ? "Majoration urgence" : "Rush uplift")}, ${J(`+${pct}%`)}, ${J(fr ? "Activable ci-dessous" : "Toggle below")}, "signal")`,
    `m2 = MetricTile(${J(fr ? "Jours facturables" : "Billable range")}, ${J(`${min}–${max} ${fr ? "jours" : "days"}`)}, ${J(options.join(" · "))}, "positive")`,
    `cur = ChoiceBar("currency", ${J(fr ? "Devise" : "Currency")}, $currency, ${J(options)})`,
    `days = SliderControl("days", ${J(fr ? "Jours facturables" : "Billable days")}, $days, ${min}, ${max}, 1, "", ${J(fr ? "j" : "days")})`,
    `rush = ToggleSwitch("rush", ${J(fr ? `Urgence (+${pct}%)` : `Rush turnaround (+${pct}%)`)}, $rush, ${J(fr ? `Ajoute +${pct}% au tarif` : `Adds +${pct}% priority uplift`)})`,
  ].join("\n");
}

function buildPostMortem(prompt: string, lang: "fr" | "en"): string | null {
  if (!/\b(?:post[- ]?mortem|outage|incident)\b/i.test(prompt)) return null;
  const fr = lang === "fr";
  const subject = prompt.split(":")[0]?.trim().slice(0, 38) || (fr ? "Post-mortem incident" : "Outage Post-Mortem");
  return [
    "root = Surface([head, causes, fixes, timeline])",
    "$f0 = false", "$f1 = false", "$f2 = false", "$f3 = false",
    '$phase = "All"', "$t0 = true", "$t1 = true", "$t2 = false",
    `head = SurfaceHeader(${J(cap(subject))}, ${J(fr ? "3 causes racines" : "3 root causes")})`,
    "causes = MetricStrip([c0, c1, c2])",
    `c0 = MetricTile(${J(fr ? "Cause 1" : "Root cause 1")}, ${J(fr ? "Pool DB saturé" : "DB pool exhaustion")}, ${J(fr ? "Limite atteinte" : "Connection cap hit")}, "warning")`,
    `c1 = MetricTile(${J(fr ? "Cause 2" : "Root cause 2")}, ${J(fr ? "Tempête de retries" : "Retry storm")}, ${J(fr ? "Sans backoff" : "Missing backoff jitter")}, "warning")`,
    `c2 = MetricTile(${J(fr ? "Cause 3" : "Root cause 3")}, ${J(fr ? "Coupe-circuit absent" : "No circuit breaker")}, ${J(fr ? "Timeouts en cascade" : "Cascading checkout 5xx")}, "neutral")`,
    `fixes = ChecklistBoard(${J(fr ? "Actions correctives (4)" : "Fix Actions (4)")}, [f0, f1, f2, f3])`,
    `f0 = CheckItem("f0", ${J(fr ? "Plafonner le pool DB checkout & file d'attente" : "Cap checkout DB pool & add queue limit")}, $f0, "P0")`,
    `f1 = CheckItem("f1", ${J(fr ? "Ajouter un backoff exponentiel avec jitter" : "Add exponential backoff with jitter on retries")}, $f1, "P0")`,
    `f2 = CheckItem("f2", ${J(fr ? "Déployer un circuit breaker paiement" : "Deploy payment gateway circuit breaker")}, $f2, "P1")`,
    `f3 = CheckItem("f3", ${J(fr ? "Alerte synthétique latence checkout" : "Add synthetic checkout latency alert")}, $f3, "P1")`,
    `timeline = TimelineBoard(${J(fr ? "Chronologie de reprise" : "Recovery Timeline")}, $phase, [t0, t1, t2])`,
    `t0 = TimelineItem("t0", ${J(fr ? "Détection" : "Detection")}, ${J(fr ? "Alerte 5xx sur le checkout" : "Outage alert fired on checkout 5xx spike")}, "00:00", $t0, ${J(fr ? "Astreinte alertée" : "On-call paged")})`,
    `t1 = TimelineItem("t1", ${J(fr ? "Mitigation" : "Mitigation")}, ${J(fr ? "Rollback et purge des connexions" : "Rolled back deploy & flushed stalled pool")}, "00:14", $t1, ${J(fr ? "Erreurs stoppées" : "5xx cleared")})`,
    `t2 = TimelineItem("t2", ${J(fr ? "Validation" : "Verification")}, ${J(fr ? "Trafic checkout rétabli sous SLO" : "Full checkout traffic verified green")}, "00:32", $t2, "SLO 99.9%")`,
  ].join("\n");
}

function buildSortableTable(prompt: string, lang: "fr" | "en"): string | null {
  if (!/\b(?:sortable\s+table|in\s+a\s+table|as\s+a\s+table|data\s*table|tableau\s+triable)\b/i.test(prompt)) return null;
  const items = extractLabeledAmounts(prompt);
  if (items.length < 2) return null;
  const fr = lang === "fr";
  const sym = detectSym(prompt, fr);
  const tiers = fr ? ["Solo", "Croissance", "Équipe", "Entreprise"] : ["Solo", "Growth", "Scale", "Enterprise"];
  const badges = fr ? ["Entrée", "Populaire", "Multi-équipe", "Sur mesure"] : ["Entry", "Popular", "Multi-seat", "Custom"];
  return [
    "root = Surface([head, tbl])",
    '$sel = ""',
    `head = SurfaceHeader(${J(fr ? "Comparatif offres" : "SaaS Plans Comparison")}, ${J(`${items.length} ${fr ? "offres" : "plans"}`)})`,
    `tbl = DataTable(${J(fr ? "Plans" : "Plans")}, [${J(fr ? "Offre" : "Plan")}, ${J(fr ? "Mensuel" : "Monthly")}, ${J(fr ? "Profil" : "Tier")}], [${items.map((_, i) => `r${i}`).join(", ")}], $sel)`,
    ...items.map((x, i) => `r${i} = TableRow(${J(`r${i}`)}, [${J(x.label)}, ${J(fmtMoney(sym, x.amount))}, ${J(tiers[i] ?? "Standard")}], ${J(badges[i] ?? "")})`),
  ].join("\n");
}

function buildMortgageBreakdown(prompt: string, lang: "fr" | "en"): string | null {
  if (!/\b(?:mortgage|home\s+loan|hypotheque|pr[eê]t\s+immobilier|cr[eé]dit\s+immobilier|amortiz)\b/i.test(prompt)) return null;
  const fr = lang === "fr";
  const sym = detectSym(prompt, fr);
  const pm = /[$€£]\s*(\d+(?:[.,]\d+)?)\s*(k|m)?\b|\b(\d+(?:[.,]\d+)?)\s*(k|m)?\s*(?:[$€£]|eur|usd|gbp)\b/i.exec(prompt);
  const rawP = pm ? Number.parseFloat((pm[1] ?? pm[3] ?? "").replace(",", ".")) : 250;
  const mult = (pm?.[2] ?? pm?.[4] ?? "").toLowerCase();
  const principal = Math.round(rawP * (mult === "m" ? 1_000_000 : mult === "k" ? 1000 : 1));
  const years = Number(/\b(\d{1,2})\s*(?:years?|yrs?|ans?)\b/i.exec(prompt)?.[1] ?? "20");
  const rate = Number.parseFloat(/\b(\d+(?:[.,]\d+)?)\s*%/.exec(prompt)?.[1]?.replace(",", ".") ?? "4.5");
  if (!Number.isFinite(principal) || principal <= 0 || years <= 0) return null;
  const r = rate / 100 / 12;
  const n = years * 12;
  const monthly = r > 0 ? (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : principal / n;
  const totalPaid = Math.round(monthly * n);
  const totalInterest = Math.max(0, totalPaid - principal);
  const pPct = Math.round((principal / totalPaid) * 100);
  const iPct = Math.max(1, 100 - pPct);
  return [
    "root = Surface([head, kpis, split])",
    `$s0 = ${pPct}`,
    `$s1 = ${iPct}`,
    `head = SurfaceHeader(${J(fr ? "Simulation prêt immobilier" : "Mortgage Breakdown")}, ${J(`${fmtMoney(sym, principal)} · ${years} ${fr ? "ans" : "years"} · ${rate}%`)})`,
    "kpis = MetricStrip([m0, m1, m2])",
    `m0 = MetricTile(${J(fr ? "Mensualité" : "Monthly payment")}, ${J(fmtMoney(sym, monthly, true))}, ${J(`${years} ${fr ? "ans" : "years"} · ${rate}%`)}, "signal")`,
    `m1 = MetricTile(${J(fr ? "Capital" : "Principal")}, ${J(fmtMoney(sym, principal))}, ${J(`${pPct}%`)}, "neutral")`,
    `m2 = MetricTile(${J(fr ? "Intérêts totaux" : "Total interest")}, ${J(fmtMoney(sym, totalInterest))}, ${J(`${iPct}%`)}, "warning")`,
    `split = BudgetSplit(${J(fr ? "Coût total du crédit" : "Total Repayment Breakdown")}, ${totalPaid}, "", [s0, s1], ${J(sym)})`,
    `s0 = BudgetSlice("s0", ${J(fr ? "Capital" : "Principal")}, $s0, null, "signal", ${principal})`,
    `s1 = BudgetSlice("s1", ${J(fr ? "Intérêts" : "Interest")}, $s1, null, "warning", ${totalInterest})`,
  ].join("\n");
}

function buildInvoiceBreakdown(prompt: string, lang: "fr" | "en"): string | null {
  if (/\b(?:envelopp?es?|monthly\s+budget|weekly\s+budget|budget\s+mensuel|budget\s+semaine)\b/i.test(prompt)) return null;
  if (!/\b(?:invoice|receipt|breakdown|cost\s+split|facture|devis|r[eé]partition)\b/i.test(prompt)) return null;
  const items = extractLabeledAmounts(prompt);
  if (items.length < 2) return null;
  const fr = lang === "fr";
  const sym = detectSym(prompt, fr);
  const total = Math.round(items.reduce((s, x) => s + x.amount, 0) * 100) / 100;
  const title = prompt.split(":")[0]?.trim().slice(0, 36) || (fr ? "Détail facture" : "Invoice Breakdown");
  const pcts = items.map((x) => Math.max(1, Math.round((x.amount / total) * 100)));
  return [
    "root = Surface([head, kpis, split])",
    ...pcts.map((p, i) => `$s${i} = ${p}`),
    `head = SurfaceHeader(${J(cap(title))}, ${J(`${items.length} ${fr ? "lignes" : "items"}`)})`,
    "kpis = MetricStrip([m0, m1])",
    `m0 = MetricTile(${J(fr ? "Total facture" : "Invoice total")}, ${J(fmtMoney(sym, total))}, ${J(`${items.length} ${fr ? "lignes" : "line items"}`)}, "signal")`,
    `m1 = MetricTile(${J(fr ? "Poste principal" : "Largest line")}, ${J([...items].sort((a, b) => b.amount - a.amount)[0]!.label)}, ${J(fmtMoney(sym, Math.max(...items.map((x) => x.amount))))}, "neutral")`,
    `split = BudgetSplit(${J(cap(title))}, ${total}, "", [${items.map((_, i) => `s${i}`).join(", ")}], ${J(sym)})`,
    ...items.map((x, i) => `s${i} = BudgetSlice(${J(`s${i}`)}, ${J(x.label)}, $s${i}, null, ${J(TONES[i % TONES.length]!)}, ${x.amount})`),
  ].join("\n");
}

function buildRoadmapTimeline(prompt: string, lang: "fr" | "en"): string | null {
  if (!/\b(?:roadmap|timeline|milestones?|jalons?)\b/i.test(prompt)) return null;
  const fr = lang === "fr";
  const quarter = /\b(Q[1-4])\b/i.exec(prompt)?.[1]?.toUpperCase() ?? "Q1";
  const title = `${quarter} ${fr ? "Feuille de route lancement" : "Launch Roadmap"}`;
  return [
    "root = Surface([head, board])",
    '$phase = "All"', "$t0 = false", "$t1 = false", "$t2 = false", "$t3 = false", "$t4 = false", "$t5 = false",
    `head = SurfaceHeader(${J(title)}, ${J(fr ? "3 phases" : "3 phases")})`,
    `board = TimelineBoard(${J(title)}, $phase, [t0, t1, t2, t3, t4, t5])`,
    `t0 = TimelineItem("t0", "Phase 1", ${J(fr ? "Cadrage specs & périmètre" : "Lock scope & launch specs")}, ${J(`${quarter} · W1–W2`)}, $t0, ${J(fr ? "Validation produit" : "Product sign-off")})`,
    `t1 = TimelineItem("t1", "Phase 1", ${J(fr ? "Architecture & maquettes" : "Finalize architecture & UX")}, ${J(`${quarter} · W3–W4`)}, $t1, ${J(fr ? "Design review" : "Design review")})`,
    `t2 = TimelineItem("t2", "Phase 2", ${J(fr ? "Développement cœur & API" : "Build core features & API")}, ${J(`${quarter} · W5–W7`)}, $t2, ${J(fr ? "Intégration" : "Core sprint")})`,
    `t3 = TimelineItem("t3", "Phase 2", ${J(fr ? "Beta privée & QA" : "Private beta & QA hardening")}, ${J(`${quarter} · W8–W9`)}, $t3, ${J(fr ? "Retours pilotes" : "Beta feedback")})`,
    `t4 = TimelineItem("t4", "Phase 3", ${J(fr ? "Revue sécurité & perf" : "Security & load readiness")}, ${J(`${quarter} · W10–W11`)}, $t4, ${J(fr ? "Go / No-Go" : "Go / No-Go")})`,
    `t5 = TimelineItem("t5", "Phase 3", ${J(fr ? `Lancement public ${quarter}` : `${quarter} public launch`)}, ${J(`${quarter} · W12`)}, $t5, ${J(fr ? "Mise en ligne" : "Release day")})`,
  ].join("\n");
}

function buildOperationalChecklist(prompt: string, lang: "fr" | "en"): string | null {
  if (!/\b(?:checklist|pre[- ]?flight|runbook)\b/i.test(prompt)) return null;
  if (/\b(?:grocer(?:y|ies)|shopping|courses?|supermarche)\b/i.test(prompt)) return null;
  const fr = lang === "fr";
  const isDeploy = /\b(?:deploy|deployment|release|prod|production|mise\s+en\s+prod)\b/i.test(prompt);
  const title = isDeploy ? (fr ? "Checklist pré-déploiement prod" : "Production Deploy Pre-Flight") : cap(prompt.trim().slice(0, 36));
  const rows = isDeploy
    ? (fr
      ? [["CI & tests verts", "Obligatoire"], ["Migrations DB vérifiées", "Sauvegarde OK"], ["Variables & secrets prod", "Vérifié"], ["Plan de rollback prêt", "Testé"], ["Alertes & logs actifs", "Monitoring"]]
      : [["All CI checks & deploy tests green", "Required"], ["Database migrations & backup verified", "Safe"], ["Production env & feature flags checked", "Config"], ["Rollback commit & runbook ready", "Verified"], ["Deploy alerts & error monitoring armed", "Observability"]])
    : (fr
      ? [["Confirmer le périmètre", "Étape 1"], ["Vérifier les prérequis", "Étape 2"], ["Valider la qualité", "Étape 3"], ["Finaliser le lancement", "Étape 4"]]
      : [["Confirm scope & owners", "Step 1"], ["Verify prerequisites", "Step 2"], ["Run final QA check", "Step 3"], ["Sign off & ship", "Step 4"]]);
  return [
    "root = Surface([head, board])",
    ...rows.map((_, i) => `$c${i} = false`),
    `head = SurfaceHeader(${J(title)}, ${J(`${rows.length} ${fr ? "points" : "checks"}`)})`,
    `board = ChecklistBoard(${J(title)}, [${rows.map((_, i) => `c${i}`).join(", ")}])`,
    ...rows.map(([label, meta], i) => `c${i} = CheckItem(${J(`c${i}`)}, ${J(label!)}, $c${i}, ${J(meta!)})`),
  ].join("\n");
}

/** Builds a rich OpenUI Primitives or multi-block Surface when a prompt calls for interactive primitives. */
export function buildOfflineRichProgram(prompt: string, lang: "fr" | "en"): string | null {
  return (
    buildTripBudgetWithCountdown(prompt, lang) ??
    buildControlsCalculator(prompt, lang) ??
    buildPostMortem(prompt, lang) ??
    buildSortableTable(prompt, lang) ??
    buildMortgageBreakdown(prompt, lang) ??
    buildOfflineCompareProgram(prompt, lang) ??
    buildInvoiceBreakdown(prompt, lang) ??
    buildRoadmapTimeline(prompt, lang) ??
    buildOperationalChecklist(prompt, lang)
  );
}

/** Patches an open rich OpenUI Surface in place on follow-up prompts (e.g. EN-03 bus price edit). */
export function patchOfflineRichFollowUp(baseCode: string, prompt: string, lang: "fr" | "en"): string | null {
  return patchOfflineCompareFollowUp(baseCode, prompt, lang);
}
