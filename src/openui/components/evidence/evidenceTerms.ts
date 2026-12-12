const LABELS = [
  ["export time", "export duration", "temps d'export", "temps d'exportation", "durée d'export", "duree d'export"],
  ["price", "prix", "cost", "coût", "cout"],
  ["monthly cost", "monthly price", "prix mensuel", "coût mensuel", "cout mensuel"],
  ["latency", "latence"],
  ["battery life", "autonomie"],
  ["travel time", "temps de trajet", "durée du trajet"],
  ["time", "temps"],
];

export function normalizeText(text: string) {
  return text.normalize("NFC").replace(/[’‘]/g, "'").replace(/[ \u00a0\u202f\t]+/g, " ").trim();
}

export function labelAliases(label: string) {
  const key = normalizeText(label).toLowerCase();
  return LABELS.find(group => group.includes(key)) ?? [key];
}

export function durationLabel(label: string) {
  return ["export time", "latency", "battery life", "travel time", "time"].includes(labelAliases(label)[0] ?? "");
}
