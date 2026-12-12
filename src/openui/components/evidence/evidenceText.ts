import { printMeasurement, type Decision, type EvidenceLanguage, type Grid } from "./evidenceMath";
import { durationLabel, labelAliases } from "./evidenceTerms";

export function rowTitle(label: string, index: number, lang: EvidenceLanguage) {
  return label.trim() || `${lang === "fr" ? "Critère" : "Measure"} ${index + 1}`;
}

export function evidenceText(grid: Grid, result: Decision, lang: EvidenceLanguage) {
  const { status, missing, rows, eligible, leaders } = result;
  const fr = lang === "fr";
  const issue = missing[0];
  const rowIndex = issue?.row ?? grid.priority ?? 0;
  const row = rows[rowIndex]!;
  const label = rowTitle(row.label, rowIndex, lang);
  const item = issue?.option != null ? grid.names[issue.option] : fr ? "Limite" : "Limit";
  switch (status) {
    case "invalid":
      if (durationLabel(row.label)) return { title: fr ? "Saisissez une durée positive ou nulle" : "Enter a non-negative number", detail: `${item} · ${label}` };
      return { title: fr ? "Nombre attendu" : "Enter a number", detail: `${item} · ${label}` };
    case "none":
      return { title: fr ? "Aucune option admissible" : "No option fits", detail: fr ? "Vérifiez les limites." : "Check the limits." };
    case "missing": {
      const blank = rows.every(measure => measure.values.every(value => value === null));
      const metric = labelAliases(label)[0];
      const video = metric === "export time";
      const price = metric === "price" || metric === "monthly cost";
      const ask = video ? fr ? "Combien de temps prend chaque export ?" : "How long does each export take?"
        : price ? fr ? "Combien coûte chaque option ?" : "How much does each option cost?"
        : fr ? "Renseignez les valeurs" : "Enter your measurements";
      const specific = fr ? "Valeur manquante" : "Missing value";
      const detail = video
        ? fr ? "Même vidéo, mêmes réglages." : "Use the same clip and settings."
        : fr ? "Utilisez la même unité pour chaque option." : "Use the same unit for each option.";
      return { title: blank ? ask : specific, detail: blank ? detail : `${item} · ${label}` };
    }
    case "tradeoff":
      return { title: fr ? "Le choix dépend du critère" : "Trade-off", detail: fr ? "Choisissez votre priorité." : "Choose the measure that matters most." };
    case "tie": {
      const tied = leaders.map(i => grid.names[i]).sort().join(", ");
      return { title: fr ? "Ex æquo" : "Tie", detail: tied };
    }
    case "winner": {
      const winner = leaders[0]!;
      const title = grid.names[winner]!;
      if (eligible.length === 1) return { title, detail: fr ? "Seule option dans les limites." : "Only option within your limits." };
      if (grid.priority === null && rows.length > 1) {
        return { title, detail: fr ? "En tête sur tous les critères." : "Leads across all measures." };
      }
      const others = eligible.filter(i => i !== winner);
      const value = row.values[winner]!;
      const gap = others.reduce((best, i) => Math.min(best, Math.abs(row.values[i]! - value)), Infinity);
      const next = others.filter(i => Math.abs(row.values[i]! - value) === gap).map(i => grid.names[i]).sort().join(", ");
      const relation = row.goal === "min" ? fr ? "de moins que" : "less than" : fr ? "de plus que" : "more than";
      return { title, detail: `${label} · ${printMeasurement(gap, row.unit, lang)} ${relation} ${next}` };
    }
  }
}

function measurementLines(grid: Grid, result: Decision, lang: EvidenceLanguage) {
  const fr = lang === "fr";
  return result.rows.map((row, i) => {
    const title = rowTitle(row.label, i, lang);
    const prefix = grid.rows.some((other, j) => i !== j && rowTitle(other.label, j, lang) === title)
      ? `${title} (${i + 1})` : title;
    const goal = row.goal === "min" ? fr ? "Plus bas" : "Lowest" : fr ? "Plus haut" : "Highest";
    const limit = row.limit === null ? "" : ` · ${row.goal === "min" ? "≤" : "≥"} ${printMeasurement(row.limit, row.unit, lang)}`;
    const priority = grid.priority === i ? fr ? " · Priorité" : " · Priority" : "";
    const values = grid.names.map((name, option) => {
      const value = row.values[option];
      const shown = value == null ? "—" : printMeasurement(value, row.unit, lang);
      const excluded = row.failures[option] ? fr ? " (Hors limite)" : " (Outside limit)" : "";
      return { name, display: shown + excluded };
    });
    return { prefix, rule: goal + limit + priority, values };
  });
}

export function evidenceFacts(grid: Grid, result: Decision, lang: EvidenceLanguage): Map<string, string> {
  const entries = new Map<string, string>();
  for (const { prefix, rule, values } of measurementLines(grid, result, lang)) {
    entries.set(prefix, rule);
    for (const value of values) entries.set(`${prefix} · ${value.name}`, value.display);
  }
  return entries;
}

export function evidenceSummary(grid: Grid, result: Decision, lang: EvidenceLanguage, purpose: string) {
  const { title, detail } = evidenceText(grid, result, lang);
  const lines = measurementLines(grid, result, lang)
    .filter(({ values }) => values.some(value => value.display !== "—"))
    .map(({ prefix, rule, values }) => [prefix, rule, ...values.map(value => `${value.name} ${value.display}`)].join(" · "));
  return [`${title} · ${detail}`, purpose, ...lines].filter(Boolean).join("\n");
}
