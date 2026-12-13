import { parseExpression, split, tokenize } from "@openuidev/lang-core";
import { type AssignmentSpec, assignmentLabelKey, checkedAssignmentState, nameKey, readSpec, safeJson, validAssignmentLabel, validName } from "./assignments";

const NUMBERS: Record<string, number> = {
  un: 1, une: 1, one: 1, deux: 2, two: 2, trois: 3, three: 3, quatre: 4, four: 4, cinq: 5, five: 5,
  six: 6, seven: 7, sept: 7, huit: 8, eight: 8, neuf: 9, nine: 9, dix: 10, ten: 10,
};
const numberOf = (word: string | undefined) => word ? NUMBERS[word.toLowerCase()] ?? (/^\d{1,2}$/.test(word) ? Number(word) : 0) : 0;

type Clarification = { issue: string };

/** A negative reverses the requested relation, not the identity of the second person. */
const PAIR = /^(.+?)\s+(?:et|and)\s+(.+?)\s+((?:ne|veulent|doivent|must|should|want|have|need|can|cannot|can['’]t|mustn['’]t|shouldn['’]t|don['’]t)\s+.+?)\s+(ensemble|s[ée]par[ée]e?s?|together|apart|separated?)$/iu;
const FR_VERB = /^(?:ne\s+)?(?:veulent|doivent)\s+(?:(?:pas|jamais)\s+)?(?:[êe]tre|rester)$/iu;
const EN_VERB = /^(?:(?:must|should|want to|have to|need to)\s+(?:(?:not|never)\s+)?|(?:cannot|can not|can['’]t|mustn['’]t|shouldn['’]t|don['’]t want to)\s+)(?:be|stay|sit|remain)(?:\s+kept)?$/iu;
const RELATION = /\b(?:ensemble|together|apart|separat\w*|same (?:table|team|group)|different (?:tables|teams|groups))\b|s[ée]par[ée]|m[êe]me (?:table|[ée]quipe|groupe)/iu;

const RULE_SIGNAL = /\b(?:pas|jamais|sans|interdit|doit|doivent|obligatoire|never|not|without|avoid|cannot|must|should|keep|beside|next to|apart|different|alone|avec|with)\b|[ée]vite|s[ée]par|[àa] c[oô]t[ée]|n['’]t\b/iu;
// Only request scaffolding may be discarded. Anything beyond the count,
// grouping, roster and understood rules is a reason to ask, not to guess.
const SETUP = /^(?:aide moi a placer les gens|(?:repartis|place|divise|distribue|organise)(?: nous| les gens| les personnes| les participants)?(?: en| sur| dans)?|(?:seat|split|divide|assign|place|distribute)(?: me| us| [\w]+ people| the participants)?(?: into| at| on| in)?)$/u;

/** On-device composition for explicit distribution: no inferred participants or constraints. */
function readAssignment(prompt: string): AssignmentSpec | Clarification | null {
  if (prompt.length > 2000) return null;
  const grouping = /\b([\p{L}\d]+)\s+(tables?|(?:é|e)quipes?|groupes?|groups?|teams?|bacs?|bins?)\s+(?:de|of|à)\s+([\p{L}\d]+)\b/iu.exec(prompt);
  if (!grouping?.[2]) return null;
  const explicitTask = /r[ée]part|placer|ensemble|s[ée]par|organis|plan de table|distribu|assign|seat|split|divide|separate|together|allocat/i.test(prompt);
  if (!explicitTask) return null;
  const n = numberOf(grouping[1]), cap = numberOf(grouping[3]);
  if (n < 2 || n > 8 || cap < 1 || cap > 16 || n * cap > 24) return null;
  const fr = /(?:\bde\b|équipe|groupe|bac|répart|placer|sépar|ensemble|on est)/i.test(prompt);
  const title = fr ? "Répartition" : "Assignments";
  const groupingWord = grouping[2].toLowerCase().replace(/s$/, "");
  const groups = Array.from({ length: n }, (_v, i) => ({
    id: 'group-' + (i + 1), name: groupingWord[0]!.toUpperCase() + groupingWord.slice(1) + ' ' + (i + 1), cap,
  }));
  const declared = /\b(?:on est|nous sommes|we are|we're)\s+([\p{L}\d]+)\b/iu.exec(prompt);
  const limit = numberOf(declared?.[1]);
  if (limit > 24) return null;
  const people: AssignmentSpec["people"] = [];
  const rules: AssignmentSpec["rules"] = [];
  const addPerson = (raw: string) => {
    const name = raw.trim();
    if (!validAssignmentLabel(name)) return null;
    if (people.length >= 24) return null;
    const id = "person-" + (people.length + 1);
    people.push({ id, name });
    return id;
  };
  const names = /(?:^|[.!?;\r\n]\s*)(?:participants?|personnes?|people|names|noms)\s*:\s*([^.!?;\r\n]+)/iu.exec(prompt);
  const clarify = (): Clarification => ({
    issue: fr ? "Précise les deux noms et la règle : ensemble ou séparés." : "Name the two people and say whether to seat them together or apart.",
  });
  if (names?.[1] && (RELATION.test(names[1]) || RULE_SIGNAL.test(names[1]))) return clarify();
  if (names?.[1]) for (const raw of names[1].split(/\s*(?:,|\bet\b|\band\b)\s*/iu)) {
    if (raw.trim() && !addPerson(raw)) return clarify();
  }
  if (names && limit > 0 && people.length > limit) return clarify();
  const participant = (name: string) => {
    const exact = people.filter(p => assignmentLabelKey(p.name) === assignmentLabelKey(name));
    if (exact.length) return exact.length === 1 ? exact[0]?.id : null;
    if (!names) return addPerson(name);
    // Old requests tolerate approximate accents only when they still point to one entry.
    const similar = people.filter(p => nameKey(p.name) === nameKey(name));
    return similar.length === 1 ? similar[0]?.id : null;
  };
  let rosterRead = false;
  for (const part of prompt.split(/[.;!?\r\n]+/u)) {
    const clause = part.trim();
    if (!clause) continue;
    if (/^(?:participants?|personnes?|people|names|noms)\s*:/iu.test(clause)) {
      if (!names || rosterRead) return clarify();
      rosterRead = true;
      continue;
    }
    const match = PAIR.exec(clause);
    if (!match?.[1] || !match[2] || !match[3] || !match[4]) {
      const residue = nameKey(clause.replace(grouping[0], "").replace(declared?.[0] ?? "", ""))
        .replace(/[^\p{L}\d]+/gu, " ").trim();
      if (residue && !SETUP.test(residue)) return clarify();
      continue;
    }
    const a = participant(match[1]), b = participant(match[2]);
    if (!a || !b || a === b || rules.length >= 32) return clarify();
    const verb = match[3];
    if (!FR_VERB.test(verb) && !EN_VERB.test(verb)) return clarify();
    const negative = /\b(?:pas|jamais|not|never|cannot)\b|n['’]t\b/iu.test(verb);
    if (/^ne\s/iu.test(verb) && !negative) return clarify();
    const together = /^(ensemble|together)$/i.test(match[4]) !== negative;
    rules.push({ a, b, relation: together ? "together" : "apart" });
  }
  return { lang: fr ? "fr" : "en", groups, people, limit, title, rules, fields: [] };
}

const makeLine = (spec: AssignmentSpec) => "assignments = AssignmentBoard(" + JSON.stringify(JSON.stringify(spec)) + ", $assignments)";
export function parseAssignmentIntent(prompt: string): AssignmentSpec | null {
  const result = readAssignment(prompt);
  return result && "issue" in result ? null : result;
}

export function assignmentRequest(prompt: string) {
  const spec = readAssignment(prompt);
  if (spec && "issue" in spec) return spec;
  return spec ? { id: "assignment", title: spec.title, code: 'root = Surface([assignments])\n$assignments = ""\n' + makeLine(spec) } : null;
}
export function assignmentProgram(prompt: string) {
  const result = assignmentRequest(prompt);
  if (result && "issue" in result) {
    return { id: "assignment", title: result.issue, code: 'root = Surface([header])\nheader = SurfaceHeader(' + JSON.stringify(result.issue) + ')\n' };
  }
  return result;
}
// The double- or single-quoted literal is the only text we replace. Boundaries
// and ownership are established by the OpenUI parser, not by scanning labels.
const assignmentStatement = /^([A-Za-z_]\w*[ \t]*=[ \t]*AssignmentBoard[ \t]*\(\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*,\s*(\$[A-Za-z_]\w*)\s*,?\s*\)[ \t]*(?:(?:\/\/|#)[^\r\n]*)?\r?$/u;
const assignmentInitializer = /^\$[A-Za-z_]\w*[ \t]*=[ \t]*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')[ \t]*(?:(?:\/\/|#)[^\r\n]*)?\r?$/u;

function assignmentWriteTarget(code: string) {
  if (code.length > 180_000 || !code.includes("AssignmentBoard")) return null;
  try {
    const tokens = tokenize(code), statements = split(tokens);
    const uses = (name: string) => tokens.filter(token => token.start !== undefined && token.v === name);
    // Offsets distinguish actual names from identical words in strings or comments.
    const occurrences = uses("AssignmentBoard"), at = occurrences[0]?.start;
    if (occurrences.length !== 1 || at === undefined || new Set(statements.map(({id}) => id)).size !== statements.length) return null;
    const owner = statements.find(({start,end}) => start !== undefined && end !== undefined && start <= at && at < end);
    const root = statements.find(({id}) => id === "root");
    if (!owner || !root || uses(owner.id).length !== 2 || owner.start === undefined || owner.end === undefined) return null;
    const ownerNode = parseExpression(owner.tokens), rootNode = parseExpression(root.tokens);
    if (rootNode.k !== "Comp" || rootNode.fn || rootNode.name !== "Surface" || rootNode.args.length !== 1 ||
        ownerNode.k !== "Comp" || ownerNode.fn || ownerNode.name !== "AssignmentBoard" || ownerNode.args.length !== 2) return null;
    const children = rootNode.args[0], schema = ownerNode.args[0], binding = ownerNode.args[1];
    if (children?.k !== "Arr" || children.els.filter(item => item.k === "Ref" && item.n === owner.id).length !== 1 ||
        schema?.k !== "Str" || binding?.k !== "StateRef" || uses(binding.n).length !== 2 ||
        /^\$(?:__openui_.*|__proto__|constructor|prototype)$/u.test(binding.n)) return null;
    const initializer = statements.find(({id}) => id === binding.n);
    if (!initializer || initializer.start === undefined || initializer.end === undefined || initializer.tokens.length !== 1 ||
        !assignmentInitializer.test(code.slice(initializer.start, initializer.end))) return null;
    const base = parseExpression(initializer.tokens);
    const matched = assignmentStatement.exec(code.slice(owner.start, owner.end));
    const prefix = matched?.[1], literal = matched?.[2];
    if (base.k !== "Str" || !prefix || !literal || matched?.[3] !== binding.n) return null;
    return { field: binding.n, declared: base.v, schema: schema.v, start: owner.start + prefix.length, length: literal.length };
  } catch {
    return null;
  }
}

export function assignmentRefine(code: string, instruction: string, liveState?: Readonly<Record<string, unknown>>): string | null {
  const name = /^(?:ajoute(?:r)? (?:le choix du |la colonne |un champ (?:pour )?|le champ )|add (?:the |a )?(?:field |column |choice of )?)(.+?)(?:\s+(?:pour chaque personne|for each person|par personne))?[.!]?$/iu.exec(instruction.trim())?.[1]?.replace(/["«»]/g, "").trim();
  if (!name || !validName(name)) return null;
  const target = assignmentWriteTarget(code);
  if (!target) return null;
  const spec = readSpec(target.schema);
  if (!spec || spec.fields.length >= 5 || spec.fields.some(f => nameKey(f.name) === nameKey(name))) return null;
  const original = safeJson(target.schema);
  if (original === null || typeof original !== "object" || !("fields" in original) || !Array.isArray(original.fields)) return null;
  const originalFields: readonly unknown[] = original.fields;
  const {declared, field} = target;
  const current = liveState && Object.hasOwn(liveState, field) ? liveState[field] : declared;
  const reserved = new Set(spec.fields.map(({ id }) => id));
  // A removed column's answers may still be present in the archive or in this open workspace.
  for (const raw of new Set([declared, current])) {
    const state = typeof raw === "string" ? checkedAssignmentState(raw) : null;
    if (!state) return null;
    for (const answers of Object.values(state.values)) for (const id of Object.keys(answers)) reserved.add(id);
  }
  let index = spec.fields.length + 1;
  while (reserved.has("field-" + index)) index++;
  const named = name[0]!.toUpperCase() + name.slice(1);
  const next = { ...original, fields: [...originalFields, { id: "field-" + index, name: named }] };
  const literal = JSON.stringify(JSON.stringify(next));
  return code.slice(0, target.start) + literal + code.slice(target.start + target.length);
}
