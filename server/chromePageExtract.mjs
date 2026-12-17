/**
 * Browser-side page reader for the real Chrome link bridge: a clean text summary plus up to
 * 24 visible semantic blocks normalized to viewport ratios, with prominent visual/media cards
 * prioritized over scattered text. Extracted generically from DOM semantics and geometry —
 * never keyed to any site. Secrets and private fields are redacted.
 */
const CORE = `
  const vw = window.innerWidth || document.documentElement.clientWidth || 1;
  const vh = window.innerHeight || document.documentElement.clientHeight || 1;
  const SECRET = /\\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}|\\bBearer\\s+[A-Za-z0-9._~+\\/-]{16,}\\b|\\bgh[pousr]_[A-Za-z0-9]{20,}|\\bgithub_pat_[A-Za-z0-9_]{20,}|\\bmonid_(?:live|test)_[A-Za-z0-9_-]{12,}|\\bAKIA[0-9A-Z]{16}\\b|\\bxox[abpr]-[A-Za-z0-9-]{10,}|\\beyJ[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}|\\b[A-Fa-f0-9]{40,}\\b/gi;
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim().replace(SECRET, '[secret masqué]');
  const PRIVATE = 'input[type="password"], input[type="hidden"], [data-private], [autocomplete*="password"], [autocomplete^="cc-"], [autocomplete="cc-number"]';
  const SKIP = 'script, style, noscript, template, svg, iframe, [aria-hidden="true"], [hidden]';
  const CHROME_SKIP = 'header, nav, [role="banner"], [role="navigation"]';
  const srcStemLabel = (el) => {
    const img = el.tagName === 'IMG' ? el : (el.querySelector ? el.querySelector('img[src]') : null);
    const raw = img ? (img.getAttribute('src') || '') : '';
    if (!raw || raw.startsWith('data:')) return '';
    let base = raw.split(/[?#]/)[0].split('/').pop() || '';
    try { base = decodeURIComponent(base); } catch {}
    base = base.replace(/^\\d+px-/i, '').replace(/\\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').replace(/\\b[0-9a-f]{8,}\\b/gi, '').replace(/\\s+/g, ' ').trim();
    if (base.length < 4 || !/[a-zA-Z\\u00C0-\\u024F]{3}/.test(base)) return '';
    if (/^(?:image|img|photo|picture|thumb|thumbnail|default|unnamed|asset|media|icon|banner|cover|avatar|logo|file)\\d*$/i.test(base)) return '';
    return clean(base).slice(0, 80);
  };
  const visualLabel = (el) => {
    const own = clean(el.getAttribute('alt') || el.getAttribute('aria-label') || el.getAttribute('title') || '');
    if (own) return own;
    const inner = el.tagName === 'VIDEO' ? el : (el.querySelector ? el.querySelector('img[alt], video[aria-label], video[title]') : null);
    const innerLabel = inner ? clean(inner.getAttribute('alt') || inner.getAttribute('aria-label') || inner.getAttribute('title') || '') : '';
    if (innerLabel) return innerLabel;
    const fig = el.closest ? el.closest('figure') : null;
    const cap = (el.querySelector && el.querySelector('figcaption')) || (fig && fig.querySelector('figcaption'));
    const capText = cap ? clean(cap.innerText || cap.textContent || '') : '';
    if (capText) return capText.slice(0, 140);
    const link = el.closest ? el.closest('a') : null;
    if (link && link !== el) {
      const lt = clean(link.getAttribute('aria-label') || link.getAttribute('title') || link.innerText || link.textContent || '');
      if (lt && lt.length <= 140) return lt;
    }
    let node = el;
    for (let depth = 0; depth < 5 && node && node.parentElement && node.parentElement !== document.body; depth++) {
      node = node.parentElement;
      const heads = node.querySelectorAll ? Array.from(node.querySelectorAll('h1, h2, h3, h4, [role="heading"], figcaption, a[title], a[aria-label], a')) : [];
      for (const h of heads) {
        if (h === el) continue;
        const ht = clean(h.getAttribute('title') || h.getAttribute('aria-label') || h.innerText || h.textContent || '');
        if (ht) return ht.slice(0, 140);
      }
      const ownText = clean(node.innerText || node.textContent || '');
      if (ownText && ownText.length <= 220) return ownText.slice(0, 140);
    }
    const fallback = clean(el.innerText || el.textContent || '');
    if (fallback) return fallback.slice(0, 140);
    if (el.tagName === 'VIDEO') return clean(document.title || 'Vidéo').slice(0, 80);
    const stem = srcStemLabel(el);
    if (stem) return stem;
    const rr = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (rr && rr.width >= 120 && rr.height >= 72) return clean(document.title || 'Image').slice(0, 80);
    return '';
  };
  const extractBlocks = () => {
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const round = (v) => Math.round(v * 10000) / 10000;
    const visible = (el) => {
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
    };
    const inViewport = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    const BLOCK_SELECTOR = 'h2, h3, h4, button, input:not([type="password"]):not([type="hidden"]), textarea, a, p, li, td, [role="alert"], [role="status"], [data-price], summary, blockquote';
    const raw = [];
    for (const el of Array.from(document.querySelectorAll(BLOCK_SELECTOR))) {
      if (el.closest(SKIP) || el.closest(PRIVATE) || el.closest(CHROME_SKIP) || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 12 || !inViewport(r)) continue;
      const tag = el.tagName, isField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON';
      let value = '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (tag === 'INPUT' && (type === 'checkbox' || type === 'radio')) {
          value = (el.checked ? '☑ ' : '☐ ') + clean(el.getAttribute('aria-label') || el.getAttribute('name') || (type === 'radio' ? 'choix' : 'case'));
        } else if (tag === 'INPUT' && (type === 'submit' || type === 'button')) {
          value = clean(el.value || el.getAttribute('aria-label') || 'bouton');
        } else {
          value = clean(el.value || el.getAttribute('placeholder') || el.getAttribute('aria-label') || '');
        }
      } else {
        value = clean(el.innerText || el.textContent || '');
      }
      if (!value) continue;
      if (value.length > 220 && el.querySelector && el.querySelector(BLOCK_SELECTOR)) continue;
      raw.push({ el, text: value, r, isField, isMedia: false });
    }
    raw.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
    const byText = new Map();
    for (const item of raw.slice(0, 160)) {
      const key = item.text.toLowerCase(), area = item.r.width * item.r.height;
      const prev = byText.get(key);
      if (!prev || area < prev.area) byText.set(key, { item, area });
    }
    let picked = Array.from(byText.values()).map((entry) => entry.item);
    picked = picked.filter((item) => {
      const kids = picked.filter((other) => other !== item && item.el.contains(other.el));
      if (!kids.length) return true;
      const own = item.text.toLowerCase(), joined = kids.map((k) => k.text).join(' ').toLowerCase();
      return !(joined.includes(own) || own.length <= joined.length * 1.15);
    });
    const VISUAL_SELECTOR = 'video, picture, figure, canvas, img[src], a:has(img), a:has(video), [role="img"]';
    const iou = (a, b) => {
      const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      const inter = ix * iy, areaA = Math.max(1, a.width * a.height), areaB = Math.max(1, b.width * b.height);
      return inter / (areaA + areaB - inter);
    };
    const media = [];
    for (const el of Array.from(document.querySelectorAll(VISUAL_SELECTOR))) {
      if (el.closest(SKIP) || el.closest(PRIVATE) || el.closest(CHROME_SKIP) || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 84 || r.height < 56 || !inViewport(r)) continue;
      const label = visualLabel(el);
      if (!label) continue;
      if (media.some((m) => m.el.contains(el) && iou(m.r, r) >= 0.55)) continue;
      for (let k = media.length - 1; k >= 0; k--) if (el.contains(media[k].el) && iou(media[k].r, r) >= 0.55) media.splice(k, 1);
      media.push({ el, text: label, r, isField: false, isMedia: true });
    }
    const textBlocks = picked.filter((item) => {
      if (media.some((m) => m.el === item.el)) return false;
      return !media.some((m) => m.el.contains(item.el) && (m.text.toLowerCase().includes(item.text.toLowerCase()) || item.text.toLowerCase().includes(m.text.toLowerCase())));
    });
    const areaScore = (item) => Math.min(1, (item.r.width * item.r.height) / (vw * vh));
    const reading = (a, b) => a.r.top - b.r.top || a.r.left - b.r.left;
    const mediaTop = media.slice().sort((a, b) => areaScore(b) - areaScore(a) || reading(a, b)).slice(0, 12);
    const weightOf = (item) => {
      const tag = item.el.tagName, role = item.el.getAttribute ? item.el.getAttribute('role') || '' : '';
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SUMMARY' || role === 'alert' || role === 'status' || (item.el.matches && item.el.matches('[data-price]'))) return 3.2;
      if (tag === 'TD' || tag === 'BLOCKQUOTE') return 2.4;
      if (/^H[2-4]$/.test(tag)) return 2.0;
      return 1;
    };
    const slots = Math.max(0, 24 - mediaTop.length);
    const textTop = textBlocks.slice().sort((a, b) => {
      const sa = weightOf(a) * (1 + areaScore(a) * 3), sb = weightOf(b) * (1 + areaScore(b) * 3);
      return sb - sa || reading(a, b);
    }).slice(0, slots);
    const chosen = mediaTop.concat(textTop).sort(reading);
    return chosen.map((item, i) => {
      const x = round(clamp(item.r.left / vw, 0, 1)), y = round(clamp(item.r.top / vh, 0, 1));
      const w = round(clamp(item.r.width / vw, 0.01, 1 - x)), h = round(clamp(item.r.height / vh, 0.01, 1 - y));
      const kind = item.isMedia ? 'media' : item.isField ? 'field' : item.r.height <= 36 ? 'line' : 'zone';
      return { id: 'cb' + (i + 1), text: item.text.slice(0, 140), x, y, w, h, kind };
    });
  };
`;

/** Lightweight viewport blocks + scroll position only (no full-page text clone). */
export const PAGE_BLOCKS_EXPR = `(() => {
  try {
    ${CORE}
    return { blocks: extractBlocks(), scrollX: Math.round(window.scrollX || 0), scrollY: Math.round(window.scrollY || 0) };
  } catch (error) {
    return { blocks: [], scrollX: 0, scrollY: 0 };
  }
})()`;

/** Full reader: clean page text summary plus viewport blocks and scroll position. */
export const PAGE_EXTRACT_EXPR = `(() => {
  try {
    ${CORE}
    const meta = document.querySelector('meta[name="description"]');
    const desc = clean(meta ? meta.getAttribute('content') || '' : '');
    const readNode = (node) => {
      const clone = node.cloneNode(true);
      clone.querySelectorAll('script,style,noscript,template,svg,iframe,' + PRIVATE).forEach((n) => n.remove());
      const headings = Array.from(clone.querySelectorAll('h1,h2,h3,[role="heading"]')).map((h) => clean(h.textContent)).filter(Boolean).slice(0, 14);
      const bodyText = clean(clone.innerText || clone.textContent || '');
      return { headings, bodyText };
    };
    const root = document.querySelector('main, article, [role="main"]') || document.body;
    const dialogs = Array.from(document.querySelectorAll('dialog[open], [role="dialog"], [aria-modal="true"]')).filter((d) => {
      const cs = getComputedStyle(d); const r = d.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05 && r.width >= 120 && r.height >= 60;
    });
    let text = desc.slice(0, 4600);
    if (root || dialogs.length) {
      let info = root ? readNode(root) : { headings: [], bodyText: '' };
      if (root && root !== document.body && info.bodyText.length < 120 && document.body) info = readNode(document.body);
      const dialogTexts = dialogs.filter((d) => !root || !root.contains(d)).map((d) => readNode(d).bodyText).filter(Boolean);
      const parts = [];
      if (dialogTexts.length) parts.push('Dialogue actif: ' + dialogTexts.join(' | ').slice(0, 1200));
      if (desc) parts.push('Description: ' + desc);
      if (info.headings.length) parts.push('Titres: ' + info.headings.join(' | '));
      if (info.bodyText) parts.push(info.bodyText);
      text = parts.join('\\n\\n').slice(0, 4600);
    }
    return { text, blocks: extractBlocks(), scrollX: Math.round(window.scrollX || 0), scrollY: Math.round(window.scrollY || 0) };
  } catch (error) {
    return { text: '', blocks: [], scrollX: 0, scrollY: 0 };
  }
})()`;
