/**
 * Canonical privacy, secret-redaction, Unicode-cleaning, path-blocking, and inline-delimiter
 * neutralization helpers for linked windows. Pure module (zero React/Tauri dependencies).
 */
import { stripDangerousUnicode } from "@/engine/openuiSanitize";

export const PRIVATE =
  'input[type="password"], input[type="hidden"], [data-private], [autocomplete*="password"], [autocomplete*="cc-"], [autocomplete~="one-time-code"]';

export const MAX_PLACE_CHARS = 160;
const MASK = "[secret masqué]";

const PRIVATE_AUTOCOMPLETE_RE = /^(?:cc-|current-password|new-password|one-time-code)/i;
const PRIVATE_NAME_RE =
  /\b(?:cvv|cvc|cid|iban|bic|swift|routing[_-]?number|ssn|nir|otp|2fa|totp|pin[_-]?code|api[_-]?key|secret[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|passphrase|recovery[_-]?phrase|seed[_-]?phrase)\b/i;
const PRIVATE_PWD_HINT_RE = /(?:^|[\s_-])(?:mot\s*de\s*passe|password|passwd|pwd)(?:$|[\s_-])/i;
const PRIVATE_FILE_BASE_RE =
  /^(?:\.env(?:\.(?!example$|sample$|template$).+)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|\.npmrc|\.netrc|\.pypirc|\.pgpass|credentials\.json|secrets?\.(?:json|ya?ml|toml|env))$/i;
const SECRET_EXT_RE = /\.(?:pem|key|p12|pfx|jks|keystore)$/i;

/**
 * Single-pass ordered secret pattern:
 * - Preserves prefix on key=value and URL query/hash secrets via capture group 1.
 * - Covers Bearer/Basic (incl. `=` base64 chars), short-header JWTs & 5-part JWEs,
 *   PEM blocks, DSNs, provider keys (AIza, oc_sk_, sk/pk/rk, gh*, monid, AWS, Slack,
 *   GitLab, HF, npm, PyPI, SendGrid, Stripe whsec), and 40+ hex secrets (Decision #6).
 */
export const SECRET = new RegExp(
  [
    "-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\\s\\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)",
    "\\bBearer\\s+(?!\\[(?:secret|champ))[A-Za-z0-9._~+/=-]{16,}",
    "\\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\\+srv)?|redis|rediss|amqps?):\\/\\/[^:\\s/@]+:[^@\\s]+@[^\\s\"'<>]+",
    "([?&#](?:access_token|id_token|refresh_token|api[_-]?key|apikey|token|secret|client_secret|sig|signature|x-amz-signature|x-amz-security-token|x-goog-signature|code|auth)=)(?!\\[(?:secret|champ))[^&#\\s\"'<>]+",
    "(\\b(?:THESYS_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY|OPENCODE_API_KEY|MONID_API_KEY|GITHUB_TOKEN|GITLAB_TOKEN|SLACK_TOKEN|AWS_SECRET_ACCESS_KEY|STRIPE_SECRET_KEY|api[_-]?key|apikey|client[_-]?secret|access[_-]?token|refresh[_-]?token|secret[_-]?key|private[_-]?key|password|passwd|mot[\\s_-]de[\\s_-]passe)\\s*[:=]\\s*)(?!\\[(?:secret|champ))(?:\"[^\"\\r\\n]{4,}\"|'[^'\\r\\n]{4,}'|[^\\s\"',;}{]{4,})",
    "\\beyJ[A-Za-z0-9_-]{10,}\\.(?:[A-Za-z0-9_-]{10,}(?:\\.[A-Za-z0-9_-]*){1,3}|[A-Za-z0-9_-]*\\.[A-Za-z0-9_-]{6,}\\.[A-Za-z0-9_-]{6,}\\.[A-Za-z0-9_-]{6,})",
    "\\boc_sk_[A-Za-z0-9_-]{12,}",
    "\\bAIza[0-9A-Za-z_-]{35}\\b",
    "\\b(?:sk[-_][A-Za-z0-9_-]{12,}|(?:pk|rk)[-_](?:live|test|prod)[-_][A-Za-z0-9_-]{12,})\\b",
    "\\bgh[pousr]_[A-Za-z0-9]{20,}",
    "\\bgithub_pat_[A-Za-z0-9_]{20,}",
    "\\bmonid_(?:live|test)_[A-Za-z0-9_-]{12,}",
    "\\b(?:AKIA|ASIA|AROA|AIDA|ABIA|ACCA)[0-9A-Z]{16}\\b",
    "\\bxox[abpres]-[A-Za-z0-9-]{10,}",
    "\\bxapp-[A-Za-z0-9-]{10,}",
    "\\bglpat-[A-Za-z0-9_-]{20,}",
    "\\bhf_[A-Za-z0-9]{20,}",
    "\\bnpm_[A-Za-z0-9]{20,}",
    "\\bpypi-[A-Za-z0-9_-]{20,}",
    "\\bSG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}",
    "\\bwhsec_[A-Za-z0-9_-]{16,}",
    "\\b[A-Fa-f0-9]{40,}\\b",
  ].join("|"),
  "gi",
);

const BASIC_AUTH_RE =
  /\b[Bb][Aa][Ss][Ii][Cc]\s+(?!\[(?:secret|champ))(?=[A-Za-z0-9+/=]{12,}(?:[^A-Za-z0-9+/=]|$))(?=[A-Za-z0-9+/=]*(?:[0-9+/=]|[a-z][A-Z]))[A-Za-z0-9+/]{12,}={0,2}/g;
const IBAN_RE =
  /\b(?:FR|DE|ES|IT|BE|NL|CH|GB|IE|PT|AT|LU|SE|NO|DK|FI|PL|CZ|GR|HU|RO|BG|HR|SK|SI|EE|LV|LT|CY|MT|IS|LI|MC|AD|SM|VA|GI|MA|TN|TR|AE|SA|IL|BR)\d{2}(?: ?[A-Z0-9]){11,30}\b/g;
const CARD_RE = /(?<![\dA-Za-z_])(?:\d{13,19}|\d{4}(?:[ -]\d{4}){2}[ -]\d{1,7}|\d{4}[ -]\d{6}[ -]\d{5})(?![\dA-Za-z_])/g;
const INLINE_BLOCK_TAG_RE = /\[b(\d{1,3})\]/gi;
const PROTOCOL_HEAD_RE = /\b(VERDICT|MARK|FACT)\s*\|/g;
const PATCH_DELIM_RE = /<<<(?:PATCH|FIND|REPLACE)\b|>>>/gi;
const OPENUI_DELIM_RE = /\]\]>openui:[^\n\s]*|\broot\s*=\s*Surface\s*\(/gi;
const ROLE_DELIM_RE =
  /\[\/?INST\]|<\|(?:im_start|im_end|system|assistant|user|endoftext)\|>|<<\/?SYS>>|(?:^|\s)#{2,}\s*(?:system|instruction|developer)\b/gi;
const COMPACT_HINT_RE = /(?:sk|pk|rk|eyJ|gh|AKIA|ASIA|xox|xapp|monid|oc_sk|AIza|glpat|hf_|npm_|pypi|SG\.|whsec|[-_./=])$/i;
const COMPACT_CONT_RE = /^[A-Za-z0-9._~+/=-]{2,}/;

/** Strips zero-width, soft-hyphen, and Bidi override characters before secret matching. */
export function stripInvisibleChars(text: string): string {
  return stripDangerousUnicode(text).text;
}

/** Validates a 13–19 digit payment card candidate using the Luhn checksum. */
export function isLuhnValid(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (dbl) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

/** Checks whether a string contains at least 8 decimal digits (used for IBAN guard). */
function hasEnoughDigits(value: string, min: number): boolean {
  let digits = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 48 && code <= 57) { digits += 1; if (digits >= min) return true; }
  }
  return false;
}

/** Redacts secrets, credentials, Luhn-valid cards, and IBANs, returning both text and match count. */
export function redactSecretsCount(raw: string): { text: string; count: number } {
  let count = 0;
  const cleaned = stripInvisibleChars(raw);
  let out = cleaned.replace(SECRET, (match, urlPrefix: string | undefined, kvPrefix: string | undefined) => {
    count += 1;
    if (typeof urlPrefix === "string" && match.startsWith(urlPrefix)) return `${urlPrefix}${MASK}`;
    if (typeof kvPrefix === "string" && match.startsWith(kvPrefix)) return `${kvPrefix}${MASK}`;
    return MASK;
  });
  out = out.replace(BASIC_AUTH_RE, () => {
    count += 1;
    return MASK;
  });
  out = out.replace(IBAN_RE, (match) => {
    const compact = match.replace(/ /g, "");
    if (compact.length < 15 || compact.length > 34 || !hasEnoughDigits(compact, 8)) return match;
    count += 1;
    return MASK;
  });
  out = out.replace(CARD_RE, (match) => {
    const digits = match.replace(/[ -]/g, "");
    if (!isLuhnValid(digits)) return match;
    count += 1;
    return MASK;
  });
  return { text: out, count };
}

/** Redacts credential-shaped strings (keys, JWTs, Bearer headers, DSNs, cards, IBANs). */
export function redactSecrets(text: string): string {
  return redactSecretsCount(text).text;
}

/** Joins inline text segments while catching secrets split across adjacent HTML tags (e.g. spans). */
export function redactJoinedSegments(segments: readonly string[]): { text: string; count: number } {
  if (segments.length <= 1) return redactSecretsCount(segments[0] ?? "");
  const clean = segments.map((s) => stripInvisibleChars(s).trim()).filter(Boolean);
  if (!clean.length) return { text: "", count: 0 };
  const merged: string[] = [];
  let extra = 0;
  let i = 0;
  while (i < clean.length) {
    let acc = clean[i]!;
    let j = i;
    // Merge up to 4 adjacent short fragments only if their spaceless join matches a secret.
    if (COMPACT_HINT_RE.test(acc)) {
      let compact = acc;
      let best: { end: number; text: string; count: number } | null = null;
      for (let k = i + 1; k < Math.min(clean.length, i + 4); k += 1) {
        const next = clean[k]!;
        if (!COMPACT_CONT_RE.test(next) && !next.endsWith("=")) break;
        compact += next;
        const probe = redactSecretsCount(compact);
        if (probe.count > 0 && redactSecretsCount(`${acc} ${next}`).count === 0) {
          best = { end: k, text: probe.text, count: probe.count };
        }
      }
      if (best) {
        extra += best.count;
        acc = best.text;
        j = best.end;
      }
    }
    merged.push(acc);
    i = j + 1;
  }
  const final = redactSecretsCount(merged.join(" "));
  return { text: final.text, count: final.count + extra };
}

/** Strips query strings and fragments from iframe src URLs so OAuth/session tokens never leak. */
export function stripIframeUrlSecrets(rawSrc: string): string {
  const cleaned = stripInvisibleChars(rawSrc).trim();
  if (!cleaned) return "";
  const q = cleaned.indexOf("?");
  const h = cleaned.indexOf("#");
  const cut = q >= 0 && h >= 0 ? Math.min(q, h) : q >= 0 ? q : h;
  return cut >= 0 ? cleaned.slice(0, cut) : cleaned;
}

/** Neutralizes inline fake block ids, Forma protocol tokens, patch delimiters, and LLM role tags. */
export function neutralizeInlineDelimiters(text: string): string {
  return text
    .replace(INLINE_BLOCK_TAG_RE, "(b$1)")
    .replace(PROTOCOL_HEAD_RE, "$1¦")
    .replace(PATCH_DELIM_RE, "[delim]")
    .replace(OPENUI_DELIM_RE, "[ui]")
    .replace(ROLE_DELIM_RE, (m) => (m.startsWith(" ") ? " [instruction]" : "[instruction]"));
}

/** Normalizes a window/provider `place` label to one safe, redacted, bounded line. */
export function normalizePlace(raw: string | undefined, maxChars = MAX_PLACE_CHARS): string {
  if (!raw) return "";
  const oneLine = stripInvisibleChars(raw).replace(/\s+/g, " ").trim();
  if (!oneLine) return "";
  const safe = neutralizeInlineDelimiters(redactSecrets(oneLine)).trim();
  return safe.length > maxChars ? `${safe.slice(0, maxChars - 1)}…` : safe;
}

/** Returns true when an element or any ancestor is a password, hidden, payment, OTP, or private field. */
export function isPrivateElement(el: Element): boolean {
  if (el.matches(PRIVATE) || Boolean(el.closest(PRIVATE))) return true;
  const ac = el.getAttribute("autocomplete");
  if (ac && ac.split(/\s+/).some((tok) => PRIVATE_AUTOCOMPLETE_RE.test(tok))) return true;
  const tag = el.tagName.toUpperCase();
  if (tag !== "INPUT" && tag !== "TEXTAREA") return false;
  const type = (el.getAttribute("type") ?? "").toLowerCase();
  if (tag === "INPUT" && type && type !== "text" && type !== "search" && type !== "tel" && type !== "number") return false;
  const hint = [el.getAttribute("name"), el.getAttribute("id"), el.getAttribute("aria-label")].filter(Boolean).join(" ");
  return PRIVATE_NAME_RE.test(hint) || PRIVATE_PWD_HINT_RE.test(hint);
}

function canonicalizePath(raw: string): string | null {
  const clean = stripInvisibleChars(raw).trim();
  if (!clean || /[\x00-\x1f]/.test(clean)) return null;
  let decoded = clean;
  try { decoded = decodeURIComponent(clean); } catch { return null; }
  const normalized = decoded.replace(/\\/g, "/");
  const out: string[] = [];
  for (const seg of normalized.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(seg);
  }
  return out.length ? out.join("/").toLowerCase() : null;
}

/** Checks whether a file path targets a private/secret file or matches any declared private path. */
export function isPrivateLinkPath(targetPath: string, privatePaths: readonly string[] = []): boolean {
  const canon = canonicalizePath(targetPath);
  if (!canon) return true;
  const base = canon.split("/").pop() ?? canon;
  if (PRIVATE_FILE_BASE_RE.test(base) || SECRET_EXT_RE.test(base)) return true;
  for (const entry of privatePaths) {
    const pCanon = canonicalizePath(entry);
    if (!pCanon) continue;
    if (canon === pCanon || canon.endsWith(`/${pCanon}`)) return true;
  }
  return false;
}
