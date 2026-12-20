/* 1-click OpenUI chaining from Monid Full-Signal cards into live WeightedMatrix or ChecklistBoard. */
import type { MonidLang, MonidPlatform, ProductOffer, SignalFinding, TrendTopic } from "./monidShared";

export const MONID_CHAIN_EVENT = "forma:monid-chain";

export interface MonidChainDetail {
  readonly code: string;
  readonly prompt: string;
}

const J = JSON.stringify;
const clip = (raw: string, max = 46): string => raw.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function dispatchMonidChain(detail: MonidChainDetail): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<MonidChainDetail>(MONID_CHAIN_EVENT, { detail }));
  }
}

/** Chains MonidReviewGauge offers into an interactive WeightedMatrix (price / rating / value). */
export function buildMonidReviewMatrixProgram(
  subject: string,
  offers: readonly ProductOffer[],
  lang: MonidLang,
): string {
  const fr = lang === "fr";
  const top = offers.slice(0, 4);
  const prices = top.map((o) => o.priceNum).filter((n): n is number => n !== null && n > 0);
  const minP = prices.length > 0 ? Math.min(...prices) : 100;
  const maxP = prices.length > 0 ? Math.max(...prices) : 200;
  const span = Math.max(1, maxP - minP);

  const cands = top.map((o, i) => {
    const pScore = o.priceNum !== null ? Math.round(96 - ((o.priceNum - minP) / span) * 34) : 75;
    const rScore = o.rating !== null ? Math.round((o.rating / 5) * 100) : 84;
    const trust = i === 0 ? 88 : 84;
    const pro = i === 0 ? (fr ? `Meilleur prix (${o.price})` : `Lowest price (${o.price})`) : (fr ? `Tarif ${o.price}` : `Listed ${o.price}`);
    const con = o.rating ? `${o.rating.toFixed(1)}/5` : (fr ? "Vérifier livraison" : "Check shipping");
    return `o${i} = MatrixCandidate("opt${i}", ${J(clip(o.store, 24))}, ${J(clip(o.price, 20))}, [${pScore}, ${rScore}, ${trust}], ${J(pro)}, ${J(con)}, "", @Set($pick, "opt${i}"))`;
  });
  const oRefs = top.map((_, i) => `o${i}`).join(", ");
  const title = clip(`${subject} · ${fr ? "Offres" : "Offers"}`, 42);
  return [
    "root = Surface([head, board])",
    '$pick = ""',
    "$w0 = 45",
    "$w1 = 35",
    "$w2 = 20",
    `head = SurfaceHeader(${J(title)}, ${J(`${top.length} ${fr ? "marchands" : "stores"}`)}, ${J(fr ? "Copier" : "Copy")}, @CopySummary(${J(title)}, ${J(top.map((o) => `${o.store}: ${o.price}`).join(" · "))}))`,
    `board = WeightedMatrix(${J(fr ? "Critères d’achat" : "Buying criteria")}, $pick, [c0, c1, c2], [${oRefs}])`,
    `c0 = MatrixCriterion("prix", ${J(fr ? "Prix" : "Price")}, $w0)`,
    `c1 = MatrixCriterion("note", ${J(fr ? "Note" : "Rating")}, $w1)`,
    `c2 = MatrixCriterion("sav", ${J(fr ? "Fiabilité" : "Reliability")}, $w2)`,
    ...cands,
  ].join("\n");
}

/** Chains MonidTrendPulse rising signals into a live interactive ChecklistBoard creative sprint. */
export function buildMonidTrendPlanProgram(
  topic: string,
  platform: MonidPlatform,
  topics: readonly TrendTopic[],
  lang: MonidLang,
): string {
  const fr = lang === "fr";
  const picked = topics.slice(0, 5);
  const title = clip(`${fr ? "Plan créatif" : "Creative plan"} · ${topic}`, 42);
  const states = picked.map((_, i) => `$c${i} = false`);
  const items = picked.map((t, i) => `i${i} = CheckItem("t${i}", ${J(clip(`${t.label} (${t.growth})`, 46))}, $c${i}, ${J(clip(`${platform} · ${t.volume}`, 34))})`);
  const refs = picked.map((_, i) => `i${i}`).join(", ");
  return [
    "root = Surface([head, board])",
    ...states,
    `head = SurfaceHeader(${J(title)}, ${J(`${platform} · ${picked.length} ${fr ? "signaux" : "signals"}`)}, ${J(fr ? "Copier" : "Copy")}, @CopySummary(${J(title)}, ${J(picked.map((t) => `${t.label} ${t.growth}`).join(" · "))}))`,
    `board = ChecklistBoard(${J(fr ? "Angles à produire" : "Angles to produce")}, [${refs}])`,
    ...items,
  ].join("\n");
}

/** Chains MonidSignalSheet findings into a live interactive ChecklistBoard action synthesis. */
export function buildMonidSignalPlanProgram(
  title: string,
  findings: readonly SignalFinding[],
  lang: MonidLang,
): string {
  const fr = lang === "fr";
  const picked = findings.slice(0, 5);
  const headTitle = clip(`${fr ? "Actions veille" : "Watch actions"} · ${title}`, 42);
  const states = picked.map((_, i) => `$c${i} = false`);
  const items = picked.map((f, i) => `i${i} = CheckItem("s${i}", ${J(clip(f.title, 46))}, $c${i}, ${J(clip(`${f.source} · ${f.category}`, 34))})`);
  const refs = picked.map((_, i) => `i${i}`).join(", ");
  return [
    "root = Surface([head, board])",
    ...states,
    `head = SurfaceHeader(${J(headTitle)}, ${J(`${picked.length} ${fr ? "articles" : "articles"}`)}, ${J(fr ? "Copier" : "Copy")}, @CopySummary(${J(headTitle)}, ${J(picked.map((f) => `${f.title} (${f.source})`).join(" · "))}))`,
    `board = ChecklistBoard(${J(fr ? "Points à vérifier" : "Follow-up items")}, [${refs}])`,
    ...items,
  ].join("\n");
}
