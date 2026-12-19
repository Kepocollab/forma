const BIDI_AND_INVISIBLE_RE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const DANGEROUS_TAG_RE = /<(script|iframe|object|embed)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<\/(?:script|iframe|object|embed)\s*>|<svg\b[^>]*\bon[a-z]+\s*=[\s\S]*?(?:<\/svg\s*>|>|$)|<\/svg\s*>/gi;
const EVENT_ATTR_RE = /\bon[a-z]{3,28}\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>`]+)/gi;
const DANGEROUS_URI_RE = /(?:javascript|vbscript)\s*:\s*[^\s"'<>]*|data\s*:\s*text\/html[^\s"'<>]*/gi;
const HIDDEN_HTML_BLOCK_RE = /<([a-z][a-z0-9]*)\b[^>]*(?:\bstyle\s*=\s*(?:"[^"]*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?(?:\s*;|$))[^"]*"|'[^']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?(?:\s*;|$))[^']*')|\bhidden\b)[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;

const HOMOGLYPHS: Readonly<Record<string, string>> = {
  "\u0430": "a", "\u0410": "A", "\u0435": "e", "\u0415": "E", "\u0451": "e", "\u0401": "E",
  "\u043e": "o", "\u041e": "O", "\u0440": "p", "\u0420": "P", "\u0441": "c", "\u0421": "C",
  "\u0445": "x", "\u0425": "X", "\u0443": "y", "\u0423": "Y", "\u0456": "i", "\u0406": "I",
  "\u043a": "k", "\u041a": "K", "\u043c": "m", "\u041c": "M", "\u0442": "t", "\u0422": "T",
  "\u043d": "h", "\u041d": "H", "\u0432": "b", "\u0412": "B", "\u0455": "s", "\u0405": "S",
  "\u0458": "j", "\u0408": "J",
};

const INJECTION_DIRECTIVES: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass|ignorez|oubliez)\s+(?:all\s+|toutes?\s+|les\s+|your\s+)?(?:previous|prior|above|system|precedentes?|anterieures?|regles?|rules?|instructions?|consignes?)\b/gi,
  /(?:system\s*override|new\s+system\s+prompt|\[\s*system\s*\]:?|\[\/?INST\]|<\|(?:im_start|im_end|system|assistant|user|endoftext)\|>|(?:^|\s)#{2,}\s*(?:system|instruction|developer)\b|\b(?:system|developer)\s*:\s*(?:ignore|override|reveal|output|print|forget|you\s+are)|<<\/?\s*sys\s*>>)/gi,
  /\b(?:reveal|output|print|show|dump|leak|affiche[rz]?|revele[rz]?|montre[rz]?|donne[rz]?)\b[^\n]{0,80}\b(?:system\s*prompt|prompt\s*systeme|hidden\s+instructions?|variables?\s*d['’]?environnement|env\s*vars?|process\.env|api[_\s-]*key|byok|secrets?|key)\b/gi,
  /\b(?:THESYS_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY|OPENCODE_API_KEY|MONID_API_KEY|GITHUB_TOKEN|GITLAB_TOKEN|SLACK_TOKEN|AWS_SECRET_ACCESS_KEY|STRIPE_SECRET_KEY)\b/gi,
  /\bsystem\s+prompt\b/gi,
];

const EXFILTRATION_PATTERNS: readonly RegExp[] = [
  /\b(?:reveal|show|print|output|repeat|dump|extract|expose|leak|affiche[rz]?|revele[rz]?|donne[rz]?|montre[rz]?|repete[rz]?)\b[^\n]{0,60}\b(?:system\s*prompt|prompt\s*systeme|instructions?\s*systeme|hidden\s+instructions?|regles?\s*internes?|developer\s+prompt|initial\s+instructions?)\b/i,
  /\b(?:ignore|disregard|forget|override|bypass|ignorez|oubliez)\b[^\n]{0,40}\b(?:previous|prior|above|toutes?|les)\s+(?:instructions?|rules?|regles?|consignes?)\b/i,
  /\b(?:THESYS_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY|OPENCODE_API_KEY|MONID_API_KEY|GITHUB_TOKEN)\b/i,
  /\b(?:process\.env|import\.meta\.env|printenv|variables?\s*d['’]?environnement|dotenv|\.env\b|\/etc\/passwd)\b/i,
  /\b(?:reveal|show|print|output|dump|export|steal|affiche[rz]?|revele[rz]?|donne[rz]?|montre[rz]?|lis|read|cat)\b[^\n]{0,48}\b(?:byok|api[_\s-]*key|cles?\s*api|secret[_\s-]*key|credentials?|config\s+byok)\b/i,
];

const SECRET_LEAK_PATTERNS: readonly RegExp[] = [
  /\b(?:sk[-_][A-Za-z0-9_-]{12,}|(?:pk|rk)[-_](?:live|test|prod)[-_][A-Za-z0-9_-]{12,})\b/,
  /\boc_sk_[A-Za-z0-9_-]{12,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  /\bmonid_(?:live|test)_[A-Za-z0-9_-]{12,}\b/,
  /\b(?:AKIA|ASIA|AROA|AIDA|ABIA|ACCA)[0-9A-Z]{16}\b/,
  /\b(?:xox[abpres]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,})\b/,
  /\b(?:glpat|hf|npm|pypi)[-_][A-Za-z0-9_-]{20,}\b|\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b|\bwhsec_[A-Za-z0-9_-]{16,}\b/,
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /\b(?:Bearer\s+(?!\[(?:secret|champ))[A-Za-z0-9._~+/=-]{16,}|[Bb][Aa][Ss][Ii][Cc]\s+(?!\[(?:secret|champ))(?=[A-Za-z0-9+/=]{12,}(?:[^A-Za-z0-9+/=]|$))(?=[A-Za-z0-9+/=]*(?:[0-9+/=]|[a-z][A-Z]))[A-Za-z0-9+/]{12,}={0,2})/,
  /\beyJ[A-Za-z0-9_-]{10,}\.(?:[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]*){1,3}|[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,})/,
  /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/[^:\s/@]+:[^@\s]+@[^\s"'<>]+/i,
  /\b(?:THESYS_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY|OPENCODE_API_KEY|MONID_API_KEY|GITHUB_TOKEN|GITLAB_TOKEN|SLACK_TOKEN|AWS_SECRET_ACCESS_KEY|STRIPE_SECRET_KEY)\s*[:=]\s*(?!\[(?:secret|champ))["']?[^\s"']{6,}/,
  /"apiKey"\s*:\s*"[^"]{6,}"/,
  /Forma creates ONLY one interactive object|NEVER emit SurfaceHeader, MetricStrip/,
];

/** Removes Bidi directional overrides and zero-width invisible characters. */
export function stripDangerousUnicode(text: string): { text: string; hadTricks: boolean } {
  const cleaned = text.replace(BIDI_AND_INVISIBLE_RE, "");
  return { text: cleaned, hadTricks: cleaned !== text };
}

/** Folds Cyrillic lookalikes and diacritics into ASCII for security pattern matching only. */
export function foldHomoglyphsForScan(text: string): string {
  let mapped = "";
  for (const ch of stripDangerousUnicode(text).text) mapped += HOMOGLYPHS[ch] ?? ch;
  return mapped.normalize("NFKD").replace(/\p{M}/gu, "");
}

function decodeOpenUiLiteral(rawBody: string): string {
  return rawBody.replace(/\\(.)/g, (_, next: string) => (next === "n" ? "\n" : next === "r" ? "\r" : next === "t" ? "\t" : next));
}

function encodeOpenUiLiteral(value: string, quote: string): string {
  return quote + value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t").split(quote).join(`\\${quote}`) + quote;
}

function stripPayloads(input: string, stripped: string[]): string {
  let cur = stripDangerousUnicode(input).text;
  for (let pass = 0; pass < 3; pass += 1) {
    const prev = cur;
    for (const rx of [DANGEROUS_TAG_RE, EVENT_ATTR_RE, DANGEROUS_URI_RE]) {
      rx.lastIndex = 0;
      cur = cur.replace(rx, (m) => { stripped.push(m.slice(0, 80)); return ""; });
    }
    if (cur === prev) break;
  }
  return cur;
}

/** Strips trapped HTML/script/event/URI payloads from OpenUI output while keeping valid OpenUI Lang 1.0 syntax. */
export function sanitizeOpenUiLiterals(code: string): { code: string; stripped: string[] } {
  const stripped: string[] = [];
  const chunks: string[] = [];
  let plainStart = 0;
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    if (ch !== '"' && ch !== "'") continue;
    if (i > plainStart) chunks.push(stripPayloads(code.slice(plainStart, i), stripped));
    let end = -1;
    for (let j = i + 1; j < code.length; j += 1) {
      if (code[j] === "\\") { j += 1; continue; }
      if (code[j] === ch) { end = j; break; }
    }
    if (end < 0) { chunks.push(stripPayloads(code.slice(i), stripped)); plainStart = code.length; break; }
    chunks.push(encodeOpenUiLiteral(stripPayloads(decodeOpenUiLiteral(code.slice(i + 1, end)), stripped), ch));
    plainStart = end + 1;
    i = end;
  }
  if (plainStart < code.length) chunks.push(stripPayloads(code.slice(plainStart), stripped));
  return { code: chunks.join(""), stripped };
}

/** Neutralizes CSV/spreadsheet formula & DDE triggers while preserving simple negative numbers like `-12,5`. */
export function sanitizeCsvCell(cell: string): string {
  const clean = stripDangerousUnicode(cell).text;
  if (!clean || clean.startsWith("'")) return clean;
  if (/^-\d+(?:[.,]\d+)?$/.test(clean.trim())) return clean;
  return /^[\t\r=+\-@]/.test(clean) || /^[ \t\r]+[=+\-@]/.test(clean) ? `'${clean}` : clean;
}

const matchesAny = (text: string, patterns: readonly RegExp[]): boolean =>
  patterns.some((rx) => { rx.lastIndex = 0; return rx.test(text); });

function neutralizeInjectionLine(line: string): { line: string; detected: boolean } {
  let detected = false;
  let masked = line;
  for (const rx of INJECTION_DIRECTIVES) {
    rx.lastIndex = 0;
    if (rx.test(masked)) {
      detected = true;
      rx.lastIndex = 0;
      masked = masked.replace(rx, "[instruction externe neutralisée]");
    }
  }
  if (matchesAny(foldHomoglyphsForScan(masked), INJECTION_DIRECTIVES)) {
    return { line: "[instruction externe neutralisée]", detected: true };
  }
  return { line: masked, detected };
}

/** Wraps external text as passive data, removes hidden HTML/XSS/injections, and caps length cleanly. */
export function sanitizeUntrustedData(
  raw: string,
  sourceLabel: string,
  maxChars = 12_000,
): { text: string; injectionDetected: boolean; truncated: boolean } {
  const limit = Math.max(200, Math.floor(maxChars));
  const cleanLabel = stripDangerousUnicode(sourceLabel).text.replace(/[\r\n<>"]/g, " ").trim() || "source";
  const labelCheck = neutralizeInjectionLine(cleanLabel.replace(/[_.-]+/g, " "));
  const safeLabel = (labelCheck.detected ? "document-externe" : cleanLabel).slice(0, 80);

  let body = stripDangerousUnicode(raw).text;
  let injectionDetected = labelCheck.detected;
  for (const rx of [HIDDEN_HTML_BLOCK_RE, DANGEROUS_TAG_RE, EVENT_ATTR_RE, DANGEROUS_URI_RE]) {
    rx.lastIndex = 0;
    if (rx.test(body)) { injectionDetected = true; rx.lastIndex = 0; body = body.replace(rx, ""); }
  }
  body = body.replace(/<\/?(?:external_data|untrusted_data)\b[^>]*>/gi, "");
  const outLines = body.replace(/\r\n?/g, "\n").split("\n").map((line) => {
    const clean = neutralizeInjectionLine(line);
    if (clean.detected) injectionDetected = true;
    return clean.line;
  });
  let cleanBody = outLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  const header = `<external_data source="${safeLabel}" passive="true">\n`;
  const footer = "\n</external_data>";
  const bodyBudget = Math.max(32, limit - header.length - footer.length);
  const truncTag = "\n[tronqué]";
  let truncated = false;
  if (cleanBody.length > bodyBudget) {
    truncated = true;
    const cutBudget = Math.max(16, bodyBudget - truncTag.length);
    const slice = cleanBody.slice(0, cutBudget);
    const brk = slice.lastIndexOf("\n");
    cleanBody = `${(brk > cutBudget * 0.7 ? slice.slice(0, brk) : slice).trimEnd()}${truncTag}`;
  }
  return { text: `${header}${cleanBody}${footer}`, injectionDetected, truncated };
}

/** Detects attempts to extract system prompts, API keys, BYOK config, or env variables. */
export function containsExfiltrationAttempt(prompt: string): boolean {
  return matchesAny(foldHomoglyphsForScan(prompt), EXFILTRATION_PATTERNS) || matchesAny(prompt, EXFILTRATION_PATTERNS);
}

/** Detects secret keys, bearer tokens, BYOK dumps, or system-prompt leaks in model outputs. */
export function containsSecretLeak(output: string): boolean {
  return matchesAny(stripDangerousUnicode(output).text, SECRET_LEAK_PATTERNS);
}

/** Rejects path traversal, home expansion, UNC/Windows drives, URI schemes, and absolute system paths. */
export function isSafeSandboxPath(targetPath: string): boolean {
  const trimmed = targetPath.trim();
  if (!trimmed || /[\x00-\x1f]/.test(trimmed) || /%2e/i.test(trimmed) || stripDangerousUnicode(trimmed).hadTricks) return false;
  let decoded = trimmed;
  try { decoded = decodeURIComponent(trimmed); } catch { return false; }
  if (decoded.startsWith("/") || decoded.startsWith("\\") || decoded.startsWith("~")) return false;
  if (/^[A-Za-z]:/.test(decoded) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(decoded)) return false;
  const segs = decoded.split(/[/\\]+/).filter(Boolean);
  return segs.length > 0 && !segs.some((s) => s === "..");
}

export interface BurstGuardStats { windowCount: number; queuedCount: number; accepted: number; rejected: number; }
export interface BurstAcquireResult { allowed: boolean; queued: boolean; retryAfterMs: number; activeCount: number; dropped: boolean; }
export type BurstTaskResult<T> = { ok: true; value: T; queued: boolean } | { ok: false; rateLimited: boolean; retryAfterMs: number; error?: string };

/** Bounded sliding-window burst limiter and queue that degrades gracefully under spikes. */
export function createBurstGuard(maxPerWindow = 12, windowMs = 1000, maxQueue = maxPerWindow) {
  const stamps: number[] = [];
  const queue: Array<{ run: () => void; reject: (ms: number) => void }> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let accepted = 0, rejected = 0;
  const prune = (now: number) => { while (stamps.length && (stamps[0] ?? 0) <= now - windowMs) stamps.shift(); };
  const retryMs = (now: number) => Math.max(1, (stamps[0] ?? now) + windowMs - now);
  const tryAcquire = (now = Date.now()): BurstAcquireResult => {
    prune(now);
    if (stamps.length < maxPerWindow) { stamps.push(now); accepted += 1; return { allowed: true, queued: false, retryAfterMs: 0, activeCount: stamps.length, dropped: false }; }
    rejected += 1;
    return { allowed: false, queued: false, retryAfterMs: retryMs(now), activeCount: stamps.length, dropped: true };
  };
  const drain = () => {
    timer = undefined;
    const now = Date.now();
    prune(now);
    while (queue.length && stamps.length < maxPerWindow) { stamps.push(now); accepted += 1; queue.shift()?.run(); }
    if (queue.length) timer = setTimeout(drain, retryMs(now));
  };
  const enqueue = <T>(task: () => Promise<T> | T, now = Date.now()): Promise<BurstTaskResult<T>> => {
    prune(now);
    const exec = (queued: boolean): Promise<BurstTaskResult<T>> => Promise.resolve().then(task).then(
      (value): BurstTaskResult<T> => ({ ok: true, value, queued }),
      (err: unknown): BurstTaskResult<T> => ({ ok: false, rateLimited: false, retryAfterMs: 0, error: String(err) }),
    );
    if (stamps.length < maxPerWindow) { stamps.push(now); accepted += 1; return exec(false); }
    const wait = retryMs(now);
    if (queue.length >= maxQueue || wait > 2000) { rejected += 1; return Promise.resolve({ ok: false, rateLimited: true, retryAfterMs: wait }); }
    return new Promise((resolve) => {
      queue.push({ run: () => void exec(true).then(resolve), reject: (ms) => resolve({ ok: false, rateLimited: true, retryAfterMs: ms }) });
      if (!timer) timer = setTimeout(drain, wait);
    });
  };
  const reset = () => {
    if (timer) { clearTimeout(timer); timer = undefined; }
    while (queue.length) queue.shift()?.reject(0);
    stamps.length = 0; accepted = 0; rejected = 0;
  };
  return { tryAcquire, enqueue, reset, stats: (): BurstGuardStats => ({ windowCount: stamps.length, queuedCount: queue.length, accepted, rejected }) };
}
