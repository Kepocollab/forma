import type { SavedWorkspace } from "@/engine/workspaceStore";
import { extractInstrumentFacts } from "@/engine/instrumentFacts";
import { compareWorkspaces } from "@/engine/workspaceComparison";
import { formatCentsValue } from "@/openui/contextFunctions";

type Comparison = ReturnType<typeof compareWorkspaces>;
type Row = Comparison["rows"][number];

const labels = new Map([
  ["Decision note","Note de décision"],["Outcome","Résultat"],["Milestone","Jalon"],
  ["Savings rate","Taux d’épargne"],["Monthly income","Revenu mensuel"],["Trip length","Durée"],
  ["Weekly distance","Distance par semaine"],["Trip budget","Budget du voyage"],["Travelers","Voyageurs"],
  ["Home price","Prix du logement"],["Monthly rent","Loyer mensuel"],["Monthly cap","Plafond mensuel"],
  ["Monthly burn","Dépenses mensuelles"],["Hourly rate","Taux horaire"],["Billable hours","Heures facturées"],
]);

function normalize(row:Row,fr:boolean): Row {
  if (!fr) return row;
  const localize = (value:string) => value === "On" ? "Oui" : value === "Off" ? "Non"
    : value.replace(/^([\d,]+) days$/, "$1 j").replace(/^([\d,]+) yrs$/, "$1 ans").replace(/^([\d,]+) mo$/, "$1 mois");
  return { ...row, label: labels.get(row.label) ?? row.label,
    left:localize(row.left),right:localize(row.right) };
}

export function compareForDisplay(left:SavedWorkspace,right:SavedWorkspace,fr:boolean) {
  let original:Comparison;
  try { original = compareWorkspaces(left,right); } catch { return null; }
  const a = extractInstrumentFacts(left,fr), b = extractInstrumentFacts(right,fr);
  const keys = new Set([...a.facts.keys(),...b.facts.keys()]);
  const rows: Row[] = [];
  let placed = 0, samePoints = true;
  for (const key of keys) {
    const l = a.facts.get(key), r = b.facts.get(key);
    const label = l?.label && r?.label && l.label!==r.label ? l.label + " → " + r.label : l?.label || r?.label;
    if (!label) continue;
    const differs = l?.value !== r?.value || l?.label !== r?.label;
    rows.push({ label,left:l?.value ?? "—",right:r?.value ?? "—",differs });
    if (l?.point || r?.point) { placed++; if (differs) samePoints = false; }
  }
  const lines: string[] = [];
  if (a.money.size === 1 && b.money.size === 1) {
    const first = [...a.money.entries()][0];
    const other = first && b.money.get(first[0]);
    if (first && other && first[1].currency === other.currency) {
      const amount = other.amount - first[1].amount;
      const value = formatCentsValue(Math.abs(amount),other.currency);
      if (amount) lines.push(fr ? (amount > 0 ? "+" : "−") + value + " de marge" :
        (amount > 0 ? "+" : "−") + value + " remaining");
    }
  }
  if (placed && samePoints && lines.length) lines.push(fr ? "positions inchangées" : "positions unchanged");
  for (const row of original.rows) {
    if (row.label !== "Decision note" && (/^\s*(?:\{|\[)/.test(row.left) || /^\s*(?:\{|\[)/.test(row.right))) continue;
    if (keys.size && /^(Layout|Days|Trip length|Envelope moves|Milestones|Deck state|Outcome)$/i.test(row.label)) continue;
    if (keys.size && row.left === "" && row.right === "") continue;
    rows.push(normalize(row,fr));
  }
  const first = rows.find(row=> row.differs && row.left !== "—" && row.right !== "—" && row.left !== row.right);
  if (!lines.length && keys.size && first && first.left.length + first.right.length < 72) {
    lines.push(first.label + " : " + first.left + " → " + first.right);
  }
  return { ...original, rows, summary:lines.join(" · "), tools:keys.size > 0 };
}
