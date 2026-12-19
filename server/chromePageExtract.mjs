/**
 * Browser-side page reader for the real Chrome link bridge: a clean text summary plus up to
 * 24 visible semantic blocks normalized to visual-viewport ratios. Extracted generically from
 * DOM semantics and geometry — never keyed to any site. Secrets/private fields are redacted.
 */
const INVIS_RE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const PRIVATE_SELECTOR =
  'input[type="password"], input[type="hidden"], [data-private], [autocomplete*="password"], [autocomplete*="cc-"], [autocomplete~="one-time-code"]';
const PRIVATE_AC_RE = /^(?:cc-|current-password|new-password|one-time-code)/i;
const PRIVATE_NAME_RE =
  /\b(?:cvv|cvc|cid|iban|bic|swift|routing[_-]?number|ssn|nir|otp|2fa|totp|pin[_-]?code|api[_-]?key|secret[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|passphrase|recovery[_-]?phrase|seed[_-]?phrase)\b/i;
const PRIVATE_PWD_RE = /(?:^|[\s_-])(?:mot\s*de\s*passe|password|passwd|pwd)(?:$|[\s_-])/i;

// Kept in strict parity with src/desktop/link/windowPrivacy.ts (no cross-runtime TS import).
const SECRET_SRC = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)/,
  /\bBearer\s+(?!\[(?:secret|champ))[A-Za-z0-9._~+/=-]{16,}/, /\bBasic\s+(?!\[(?:secret|champ))[A-Za-z0-9+/=]{12,}/,
  /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/[^:\s/@]+:[^@\s]+@[^\s"'<>]+/,
  /([?&#](?:access_token|id_token|refresh_token|api[_-]?key|apikey|token|secret|client_secret|sig|signature|x-amz-signature|x-amz-security-token|x-goog-signature|code|auth)=)(?!\[(?:secret|champ))[^&#\s"'<>]+/,
  /(\b(?:THESYS_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY|OPENCODE_API_KEY|MONID_API_KEY|GITHUB_TOKEN|GITLAB_TOKEN|SLACK_TOKEN|AWS_SECRET_ACCESS_KEY|STRIPE_SECRET_KEY|api[_-]?key|apikey|client[_-]?secret|access[_-]?token|refresh[_-]?token|secret[_-]?key|private[_-]?key|password|passwd|mot[\s_-]de[\s_-]passe)\s*[:=]\s*)(?!\[(?:secret|champ))(?:"[^"\r\n]{4,}"|'[^'\r\n]{4,}'|[^\s"',;}{]{4,})/,
  /\beyJ[A-Za-z0-9_-]{10,}\.(?:[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]*){1,3}|[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,})/,
  /\boc_sk_[A-Za-z0-9_-]{12,}/, /\bAIza[0-9A-Za-z_-]{35}\b/, /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_[A-Za-z0-9_]{20,}/, /\bmonid_(?:live|test)_[A-Za-z0-9_-]{12,}/,
  /\b(?:AKIA|ASIA|AROA|AIDA|ABIA|ACCA)[0-9A-Z]{16}\b/, /\bxox[abpres]-[A-Za-z0-9-]{10,}/, /\bxapp-[A-Za-z0-9-]{10,}/,
  /\bglpat-[A-Za-z0-9_-]{20,}/, /\bhf_[A-Za-z0-9]{20,}/, /\bnpm_[A-Za-z0-9]{20,}/, /\bpypi-[A-Za-z0-9_-]{20,}/,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/, /\bwhsec_[A-Za-z0-9_-]{16,}/, /\b[A-Fa-f0-9]{40,}\b/,
].map((r) => r.source).join("|");
const IBAN_RE = /\b(?:FR|DE|ES|IT|BE|NL|CH|GB|IE|PT|AT|LU|SE|NO|DK|FI|PL|CZ|GR|HU|RO|BG|HR|SK|SI|EE|LV|LT|CY|MT|IS|LI|MC|AD|SM|VA|GI|MA|TN|TR|AE|SA|IL|BR)\d{2}(?: ?[A-Z0-9]){11,30}\b/;
const CARD_RE = /(?<![\dA-Za-z_])(?:\d{13,19}|\d{4}(?:[ -]\d{4}){2}[ -]\d{1,7}|\d{4}[ -]\d{6}[ -]\d{5})(?![\dA-Za-z_])/;

const SHARED_PRIVACY = `
    const INVIS = new RegExp(${JSON.stringify(INVIS_RE.source)}, 'g');
    const SECRET = new RegExp(${JSON.stringify(SECRET_SRC)}, 'gi');
    const IBAN = new RegExp(${JSON.stringify(IBAN_RE.source)}, 'g');
    const CARD_NUM = new RegExp(${JSON.stringify(CARD_RE.source)}, 'g');
    const PRIVATE = ${JSON.stringify(PRIVATE_SELECTOR)};
    const PRIVATE_AC = new RegExp(${JSON.stringify(PRIVATE_AC_RE.source)}, 'i');
    const PRIVATE_NAME = new RegExp(${JSON.stringify(PRIVATE_NAME_RE.source)}, 'i');
    const PRIVATE_PWD = new RegExp(${JSON.stringify(PRIVATE_PWD_RE.source)}, 'i');
    const SKIP = 'script, style, noscript, template, svg, iframe, [aria-hidden="true"], [hidden]';
    const isLuhn = (d) => {
      if (!/^\\d{13,19}$/.test(d) || /^(\\d)\\1+$/.test(d)) return false;
      let sum = 0, dbl = false;
      for (let i = d.length - 1; i >= 0; i--) { let n = d.charCodeAt(i) - 48; if (dbl) { n *= 2; if (n > 9) n -= 9; } sum += n; dbl = !dbl; }
      return sum % 10 === 0;
    };
    const redact = (raw) => String(raw || '').replace(INVIS, '')
      .replace(SECRET, (m, u, kv) => (typeof u === 'string' && m.startsWith(u) ? u + '[secret masqué]' : typeof kv === 'string' && m.startsWith(kv) ? kv + '[secret masqué]' : '[secret masqué]'))
      .replace(IBAN, (m) => { const c = m.replace(/ /g, ''); return c.length >= 15 && c.length <= 34 && (c.match(/\\d/g) || []).length >= 8 ? '[secret masqué]' : m; })
      .replace(CARD_NUM, (m) => (isLuhn(m.replace(/[ -]/g, '')) ? '[secret masqué]' : m));
    const clean = (s) => redact(s).replace(/\\s+/g, ' ').trim();
    const isPrivateEl = (el) => {
      if (!el || !el.matches) return false;
      if (el.matches(PRIVATE) || el.closest(PRIVATE)) return true;
      const ac = el.getAttribute('autocomplete');
      if (ac && ac.split(/\\s+/).some((tok) => PRIVATE_AC.test(tok))) return true;
      const tag = (el.tagName || '').toUpperCase();
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (tag === 'INPUT' && type && type !== 'text' && type !== 'search' && type !== 'tel' && type !== 'number') return false;
      return PRIVATE_NAME.test([el.getAttribute('name'), el.getAttribute('id'), el.getAttribute('aria-label')].filter(Boolean).join(' ')) || PRIVATE_PWD.test([el.getAttribute('name'), el.getAttribute('id'), el.getAttribute('aria-label')].filter(Boolean).join(' '));
    };
    const isVisibleStyle = (cs) => cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
`;

const BLOCK_SCAN = `
    const vv = window.visualViewport;
    const ox = vv && vv.offsetLeft ? vv.offsetLeft : 0, oy = vv && vv.offsetTop ? vv.offsetTop : 0;
    const vw = vv && vv.width > 0 ? vv.width : (window.innerWidth || document.documentElement.clientWidth || 1);
    const vh = vv && vv.height > 0 ? vv.height : (window.innerHeight || document.documentElement.clientHeight || 1);
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), round = (v) => Math.round(v * 10000) / 10000;
    const CHROME_STOP = 'header, nav, main, body, [role="main"], [role="banner"], [role="navigation"]';
    const inSiteChrome = (el) => {
      if (el.closest('nav, [role="navigation"]')) return true;
      const hdr = el.closest('header, [role="banner"]');
      if (!hdr) return false;
      const mainEl = el.closest('main, article, [role="main"]');
      return !mainEl || !mainEl.contains(hdr);
    };
    const mapRect = (raw) => ({ left: raw.left - ox, top: raw.top - oy, right: raw.right - ox, bottom: raw.bottom - oy, width: raw.width, height: raw.height });
    const clipRect = (el, raw) => {
      const r = mapRect(raw);
      let l = Math.max(0, r.left), t = Math.max(0, r.top), ri = Math.min(vw, r.right), bo = Math.min(vh, r.bottom);
      if (l >= ri || t >= bo) return null;
      if (getComputedStyle(el).position !== 'fixed') {
        for (let p = el.parentElement, d = 0; p && d < 8; d++, p = p.parentElement) {
          const pcs = getComputedStyle(p);
          const cx = /(hidden|clip|scroll|auto)/.test(pcs.overflowX || pcs.overflow || '');
          const cy = /(hidden|clip|scroll|auto)/.test(pcs.overflowY || pcs.overflow || '');
          if (cx || cy) {
            const pr = mapRect(p.getBoundingClientRect());
            if (pr.width > 0 && pr.height > 0) { if (cx) { l = Math.max(l, pr.left); ri = Math.min(ri, pr.right); } if (cy) { t = Math.max(t, pr.top); bo = Math.min(bo, pr.bottom); } }
          }
          if (l >= ri || t >= bo) return null;
          if (pcs.position === 'fixed') break;
        }
      }
      return ri > l && bo > t ? { left: l, top: t, right: ri, bottom: bo, width: ri - l, height: bo - t } : null;
    };
    const shown = (el) => !el.closest(SKIP) && !isPrivateEl(el) && !inSiteChrome(el) && isVisibleStyle(getComputedStyle(el));
    const clipped = (r) => r.width * r.height;
    const VISUAL = 'video, picture, figure, canvas, img[src], a:has(img), a:has(video), [role="img"]';
    const CARD_SEL = 'article, li, [role="listitem"], section, a, div';
    const srcStem = (el) => {
      const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
      if (!src || /^data:/i.test(src)) return '';
      let file = src.split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
      try { file = decodeURIComponent(file); } catch {}
      file = file.replace(/\\.[a-z0-9]{2,5}$/i, '').replace(/^\\d+px[-_]/i, '').replace(/[_+]+/g, ' ').replace(/-+/g, ' ').replace(/\\s+/g, ' ').trim();
      if (!file || /^(?:image|img|photo|picture|thumbnail|thumb|untitled|blank|spacer|pixel|logo|icon|avatar)$/i.test(file)) return '';
      return file.charAt(0).toUpperCase() + file.slice(1);
    };
    const visualLabel = (el) => {
      const own = clean(el.getAttribute('alt') || el.getAttribute('aria-label') || el.getAttribute('title') || '');
      if (own) return own;
      const inner = el.querySelector ? el.querySelector('img[alt], video[aria-label], video[title], canvas[aria-label], [role="img"][aria-label]') : null;
      const innerLabel = inner ? clean(inner.getAttribute('alt') || inner.getAttribute('aria-label') || inner.getAttribute('title') || '') : '';
      if (innerLabel) return innerLabel;
      const fig = el.closest('figure'), cap = fig && fig.querySelector('figcaption'), capText = cap ? clean(cap.textContent) : '';
      if (capText) return capText;
      if (el.tagName === 'A') { const link = clean(el.innerText || el.textContent || ''); if (link && link.length <= 140) return link; }
      for (let node = el.parentElement, depth = 0; depth < 3 && node; depth++, node = node.parentElement) {
        if (node.matches(CHROME_STOP) || !node.matches(CARD_SEL)) break;
        for (const kid of Array.from(node.querySelectorAll('h2, h3, h4, h5, h6, [role="heading"], a, figcaption'))) {
          if (kid === el || el.contains(kid) || kid.contains(el)) continue;
          const t = clean(kid.getAttribute('aria-label') || kid.textContent || '');
          if (t && t.length >= 2 && t.length <= 140) return t;
        }
        const ownText = node.querySelectorAll('article, li, img, video').length <= 1 ? clean(node.textContent || '') : '';
        if (ownText && ownText.length >= 2 && ownText.length <= 140) return ownText;
      }
      return srcStem(el);
    };
    const visuals = [], visualEls = new Set();
    for (const el of Array.from(document.querySelectorAll(VISUAL))) {
      if (!shown(el)) continue;
      if (el.tagName === 'A') {
        const media = el.querySelector('img, video'), mr = media ? clipRect(media, media.getBoundingClientRect()) : null;
        if (!mr || mr.width < 64 || mr.height < 48) continue;
      }
      const r = clipRect(el, el.getBoundingClientRect());
      if (!r || r.width < 84 || r.height < 56 || visuals.some((v) => v.el.contains(el))) continue;
      const label = visualLabel(el);
      if (label) { visuals.push({ el, text: label, r, isField: false, isMedia: true }); visualEls.add(el); }
    }
    const BLOCK_SELECTOR = 'h2, h3, h4, [role="heading"], article, p, li, a, button, input:not([type="password"]):not([type="hidden"]), textarea, [role="alert"], [role="status"], tr, td, [data-price], strong, b, summary, blockquote';
    const BLOCK_CONTAINER = 'article, section, p, li, tr, blockquote, h2, h3, h4';
    const raw = [];
    for (const el of Array.from(document.querySelectorAll(BLOCK_SELECTOR))) {
      const tag = el.tagName;
      if (tag === 'H1' || visualEls.has(el) || el.closest(SKIP) || isPrivateEl(el) || inSiteChrome(el) || !isVisibleStyle(getComputedStyle(el))) continue;
      const r = clipRect(el, el.getBoundingClientRect());
      if (!r || r.width < 24 || r.height < 12) continue;
      const isField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON';
      let value = '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (tag === 'INPUT' && (type === 'checkbox' || type === 'radio')) value = (el.checked ? '☑ ' : '☐ ') + clean(el.getAttribute('aria-label') || el.getAttribute('name') || (type === 'radio' ? 'choix' : 'case'));
        else if (tag === 'INPUT' && (type === 'submit' || type === 'button')) value = clean(el.value || el.getAttribute('aria-label') || 'bouton');
        else value = clean(el.value || el.getAttribute('placeholder') || el.getAttribute('aria-label') || '');
      } else value = clean(el.innerText || el.textContent || '');
      if (!value || (value.length > 220 && el.querySelector(BLOCK_CONTAINER))) continue;
      raw.push({ el, text: value, r, isField });
      if (raw.length >= 400) break;
    }
    const byText = new Map();
    for (const item of raw) {
      const key = item.text.toLowerCase(), area = clipped(item.r), prev = byText.get(key);
      if (!prev || area < prev.area) byText.set(key, { item, area });
    }
    let picked = Array.from(byText.values()).map((entry) => entry.item);
    picked = picked.filter((item) => {
      const kids = picked.filter((other) => other !== item && item.el.contains(other.el));
      if (!kids.length) return true;
      const own = item.text.toLowerCase(), joined = kids.map((k) => k.text).join(' ').toLowerCase();
      return !(joined.includes(own) || own.length <= joined.length * 1.15);
    });
    const reading = (a, b) => a.r.top - b.r.top || a.r.left - b.r.left;
    const mediaPicked = visuals.slice().sort((a, b) => clipped(b.r) - clipped(a.r) || reading(a, b)).slice(0, picked.length >= 6 ? 8 : 12).sort(reading);
    const seen = new Set(mediaPicked.map((item) => item.text.toLowerCase()));
    picked = picked.filter((item) => !seen.has(item.text.toLowerCase()));
    const textBudget = Math.max(0, 24 - mediaPicked.length);
    const score = (item) => {
      const el = item.el, tag = el.tagName, role = (el.getAttribute('role') || '').toLowerCase();
      const heading = /^H[2-6]$/.test(tag) || role === 'heading';
      const key = item.isField || tag === 'SUMMARY' || tag === 'INPUT' || tag === 'TEXTAREA' || role === 'alert' || role === 'status' || el.getAttribute('data-price') !== null;
      return (heading ? 3.2 : key ? 2.4 : tag === 'P' || tag === 'BLOCKQUOTE' ? 1.4 : 1) + Math.sqrt(clipped(item.r) / (vw * vh)) * 2.2;
    };
    const textPicked = picked.length > textBudget
      ? picked.map((item) => ({ item, s: score(item) })).sort((a, b) => b.s - a.s || reading(a.item, b.item)).slice(0, textBudget).map((entry) => entry.item).sort(reading)
      : picked.sort(reading);
    const blocks = [...mediaPicked, ...textPicked].sort(reading).slice(0, 24).map((item, i) => {
      const l = clamp(item.r.left, 0, vw), t = clamp(item.r.top, 0, vh), ri = clamp(item.r.right, 0, vw), bo = clamp(item.r.bottom, 0, vh);
      const x = round(l / vw), y = round(t / vh);
      const w = round(clamp((ri - l) / vw, 0.01, Math.max(0.01, 1 - x))), h = round(clamp((bo - t) / vh, 0.01, Math.max(0.01, 1 - y)));
      return { id: 'cb' + (i + 1), text: item.text.slice(0, 140), x, y, w, h, kind: item.isMedia ? 'media' : item.isField ? 'field' : item.r.height <= 34 ? 'line' : 'zone' };
    });
    return { blocks, scrollX: Math.round(vv && vv.scale > 1 ? vv.pageLeft : (window.scrollX || 0)), scrollY: Math.round(vv && vv.scale > 1 ? vv.pageTop : (window.scrollY || 0)) };
`;

/** Fast block + scroll snapshot used on scroll, resize, and tab activation. */
export const PAGE_BLOCKS_EXPR = `(() => {
  try {${SHARED_PRIVACY}${BLOCK_SCAN}  } catch (error) { return { blocks: [], scrollX: 0, scrollY: 0 }; }
})()`;

export const PAGE_EXTRACT_EXPR = `(() => {
  try {${SHARED_PRIVACY}
    const BLOCK_TAG = /^(?:ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BR|DD|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|TABLE|TD|TH|TR|UL)$/;
    const isOpenDlg = (el) => { const cs = getComputedStyle(el), r = el.getBoundingClientRect(); return isVisibleStyle(cs) && r.width >= 120 && r.height >= 60; };
    const walkText = (node, skipDlg, out) => {
      if (!node) return;
      if (node.nodeType === 3) { if (node.nodeValue) out.push(node.nodeValue); return; }
      if (node.matches && (node.matches(SKIP) || isPrivateEl(node))) return;
      if (!isVisibleStyle(getComputedStyle(node))) return;
      if (skipDlg && node.matches && node.matches('[role="dialog"], dialog[open]') && !isOpenDlg(node)) return;
      const isBlock = BLOCK_TAG.test(node.tagName || '');
      if (isBlock) out.push(' ');
      if (node.childNodes && node.childNodes.length) for (const ch of Array.from(node.childNodes)) walkText(ch, skipDlg, out);
      else { if (node.text) out.push(node.text, ' '); if (node.children) for (const ch of Array.from(node.children)) walkText(ch, skipDlg, out); }
      if (isBlock) out.push(' ');
    };
    const readVisible = (node, skipDlg) => { const out = []; walkText(node, skipDlg, out); return clean(out.join('')); };
    const readHeadings = (node) => {
      const list = [];
      for (const h of Array.from(node.querySelectorAll('h1,h2,h3,[role="heading"]'))) {
        if (h.closest(SKIP) || isPrivateEl(h) || !isVisibleStyle(getComputedStyle(h))) continue;
        const dlg = h.closest('[role="dialog"], dialog[open]');
        if (dlg && !isOpenDlg(dlg)) continue;
        const txt = readVisible(h, true);
        if (txt) list.push(txt);
        if (list.length >= 14) break;
      }
      return list;
    };
    const meta = document.querySelector('meta[name="description"]'), desc = clean(meta ? meta.getAttribute('content') || '' : '');
    const root = document.querySelector('main, article, [role="main"]') || document.body;
    let text = desc.slice(0, 4600);
    if (root) {
      let scope = root, bodyText = readVisible(root, true);
      if (root !== document.body && bodyText.length < 120 && document.body) { scope = document.body; bodyText = readVisible(document.body, true); }
      const headings = readHeadings(scope), parts = [], extras = [];
      if (desc) parts.push('Description: ' + desc);
      if (headings.length) parts.push('Titres: ' + headings.join(' | '));
      if (bodyText) parts.push(bodyText);
      for (const dlg of Array.from(document.querySelectorAll('[role="dialog"], dialog[open]'))) {
        if (scope.contains(dlg) || dlg.closest(SKIP) || isPrivateEl(dlg) || !isOpenDlg(dlg)) continue;
        const dt = readVisible(dlg, false);
        if (dt && !extras.includes(dt)) extras.push(dt);
      }
      if (extras.length) parts.push(extras.join('\\n'));
      text = parts.join('\\n\\n').slice(0, 4600);
    }
    const page = (() => {${BLOCK_SCAN}    })();
    return { text, blocks: page.blocks, scrollX: page.scrollX, scrollY: page.scrollY };
  } catch (error) { return { text: '', blocks: [], scrollX: 0, scrollY: 0 }; }
})()`;
