/**
 * Browser-side page reader for the real Chrome link bridge: a clean text summary plus up to
 * 24 visible semantic blocks normalized to viewport ratios. Extracted generically from DOM
 * semantics and geometry — never keyed to any site. Secrets and private fields are redacted.
 */
const BLOCK_SCAN = `
    const vw = window.innerWidth || document.documentElement.clientWidth || 1;
    const vh = window.innerHeight || document.documentElement.clientHeight || 1;
    const SECRET = /\\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}|\\bBearer\\s+[A-Za-z0-9._~+\\/-]{16,}\\b|\\bgh[pousr]_[A-Za-z0-9]{20,}|\\bgithub_pat_[A-Za-z0-9_]{20,}|\\bmonid_(?:live|test)_[A-Za-z0-9_-]{12,}|\\bAKIA[0-9A-Z]{16}\\b|\\bxox[abpr]-[A-Za-z0-9-]{10,}|\\beyJ[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}|\\b[A-Fa-f0-9]{40,}\\b/gi;
    const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim().replace(SECRET, '[secret masqué]');
    const PRIVATE = 'input[type="password"], input[type="hidden"], [data-private], [autocomplete*="password"], [autocomplete^="cc-"], [autocomplete="cc-number"]';
    const SKIP = 'script, style, noscript, template, svg, iframe, [aria-hidden="true"], [hidden]';
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const round = (v) => Math.round(v * 10000) / 10000;
    const shown = (el) => {
      if (el.closest(SKIP) || el.closest(PRIVATE)) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
    };
    const clipped = (r) => Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    const inView = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    const VISUAL = 'video, picture, figure, canvas, img[src], a:has(img), a:has(video), [role="img"]';
    const CARD = 'article, li, [role="listitem"], section, a, div';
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
      const fig = el.closest('figure');
      const cap = fig && fig.querySelector('figcaption');
      const capText = cap ? clean(cap.textContent) : '';
      if (capText) return capText;
      if (el.tagName === 'A') {
        const link = clean(el.innerText || el.textContent || '');
        if (link && link.length <= 140) return link;
      }
      let node = el.parentElement;
      for (let depth = 0; depth < 3 && node; depth++, node = node.parentElement) {
        if (!node.matches(CARD)) continue;
        const kids = Array.from(node.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"], a, figcaption'));
        for (const kid of kids) {
          if (kid === el || el.contains(kid) || kid.contains(el)) continue;
          const t = clean(kid.getAttribute('aria-label') || kid.textContent || '');
          if (t && t.length >= 2 && t.length <= 140) return t;
        }
        const ownText = clean(node.textContent || '');
        if (ownText && ownText.length >= 2 && ownText.length <= 140) return ownText;
      }
      return srcStem(el);
    };
    const visuals = [], visualEls = new Set();
    for (const el of Array.from(document.querySelectorAll(VISUAL))) {
      if (!shown(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 84 || r.height < 56 || !inView(r)) continue;
      if (visuals.some((v) => v.el.contains(el))) continue;
      const label = visualLabel(el);
      if (!label) continue;
      visuals.push({ el, text: label, r, isField: false, isMedia: true });
      visualEls.add(el);
    }
    const BLOCK_SELECTOR = 'h1, h2, h3, h4, [role="heading"], article, p, li, a, button, input:not([type="password"]):not([type="hidden"]), textarea, [role="alert"], [role="status"], tr, td, [data-price], strong, b, summary, blockquote';
    const raw = [];
    for (const el of Array.from(document.querySelectorAll(BLOCK_SELECTOR))) {
      if (visualEls.has(el) || el.closest(SKIP) || el.closest(PRIVATE)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 12 || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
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
      if (value.length > 220 && el.querySelector(BLOCK_SELECTOR)) continue;
      raw.push({ el, text: value, r, isField });
    }
    raw.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
    const candidates = raw.slice(0, 160);
    const byText = new Map();
    for (const item of candidates) {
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
    const reading = (a, b) => a.r.top - b.r.top || a.r.left - b.r.left;
    picked.sort(reading);
    const mediaPicked = visuals.slice().sort((a, b) => clipped(b.r) - clipped(a.r) || reading(a, b)).slice(0, 12).sort(reading);
    const seen = new Set(mediaPicked.map((item) => item.text.toLowerCase()));
    picked = picked.filter((item) => !seen.has(item.text.toLowerCase()));
    const textBudget = Math.max(0, 24 - mediaPicked.length);
    let textPicked = picked;
    if (picked.length > textBudget) {
      const score = (item) => {
        const el = item.el, tag = el.tagName, role = (el.getAttribute('role') || '').toLowerCase();
        const title = tag === 'H1' && role !== 'alert' && role !== 'status';
        const heading = /^H[2-6]$/.test(tag) || role === 'heading';
        const key = item.isField || tag === 'SUMMARY' || tag === 'INPUT' || tag === 'TEXTAREA' || role === 'alert' || role === 'status' || el.getAttribute('data-price') !== null;
        const weight = title ? 0.4 : heading ? 3.2 : key ? 2.4 : tag === 'P' || tag === 'BLOCKQUOTE' ? 1.4 : 1;
        return weight + Math.sqrt(clipped(item.r) / (vw * vh)) * 2.2;
      };
      textPicked = picked.map((item) => ({ item, s: score(item) })).sort((a, b) => b.s - a.s || reading(a.item, b.item)).slice(0, textBudget).map((entry) => entry.item).sort(reading);
    }
    const combined = [...mediaPicked, ...textPicked].sort(reading);
    const blocks = combined.slice(0, 24).map((item, i) => {
      const x = round(clamp(item.r.left / vw, 0, 1)), y = round(clamp(item.r.top / vh, 0, 1));
      const w = round(clamp(item.r.width / vw, 0.01, Math.max(0.01, 1 - x))), h = round(clamp(item.r.height / vh, 0.01, Math.max(0.01, 1 - y)));
      const kind = item.isMedia ? 'media' : item.isField ? 'field' : item.r.height <= 36 ? 'line' : 'zone';
      return { id: 'cb' + (i + 1), text: item.text.slice(0, 140), x, y, w, h, kind };
    });
    return { blocks, scrollX: Math.round(window.scrollX || 0), scrollY: Math.round(window.scrollY || 0) };
`;

/** Fast block + scroll snapshot used on scroll; skips the heavy text clone. */
export const PAGE_BLOCKS_EXPR = `(() => {
  try {${BLOCK_SCAN}  } catch (error) {
    return { blocks: [], scrollX: 0, scrollY: 0 };
  }
})()`;

export const PAGE_EXTRACT_EXPR = `(() => {
  try {
    const SECRET = /\\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}|\\bBearer\\s+[A-Za-z0-9._~+\\/-]{16,}\\b|\\bgh[pousr]_[A-Za-z0-9]{20,}|\\bgithub_pat_[A-Za-z0-9_]{20,}|\\bmonid_(?:live|test)_[A-Za-z0-9_-]{12,}|\\bAKIA[0-9A-Z]{16}\\b|\\bxox[abpr]-[A-Za-z0-9-]{10,}|\\beyJ[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}|\\b[A-Fa-f0-9]{40,}\\b/gi;
    const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim().replace(SECRET, '[secret masqué]');
    const PRIVATE = 'input[type="password"], input[type="hidden"], [data-private], [autocomplete*="password"], [autocomplete^="cc-"], [autocomplete="cc-number"]';
    const meta = document.querySelector('meta[name="description"]');
    const desc = clean(meta ? meta.getAttribute('content') || '' : '');
    const root = document.querySelector('main, article, [role="main"]') || document.body;
    let text = desc.slice(0, 4600);
    if (root) {
      const readNode = (node) => {
        const clone = node.cloneNode(true);
        const liveDialogs = Array.from(node.querySelectorAll('[role="dialog"], dialog[open]'));
        const clonedDialogs = Array.from(clone.querySelectorAll('[role="dialog"], dialog[open]'));
        liveDialogs.forEach((dlg, i) => {
          const cloneDlg = clonedDialogs[i], cs = getComputedStyle(dlg), r = dlg.getBoundingClientRect();
          if (!cloneDlg) return;
          if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.05 || r.width < 120 || r.height < 60) cloneDlg.remove();
        });
        clone.querySelectorAll('script,style,noscript,template,svg,iframe,' + PRIVATE).forEach((n) => n.remove());
        const headings = Array.from(clone.querySelectorAll('h1,h2,h3,[role="heading"]')).map((h) => clean(h.textContent)).filter(Boolean).slice(0, 14);
        return { headings, bodyText: clean(clone.innerText || clone.textContent || '') };
      };
      let scope = root, info = readNode(root);
      if (root !== document.body && info.bodyText.length < 120 && document.body) { scope = document.body; info = readNode(document.body); }
      const parts = [];
      if (desc) parts.push('Description: ' + desc);
      if (info.headings.length) parts.push('Titres: ' + info.headings.join(' | '));
      if (info.bodyText) parts.push(info.bodyText);
      const extras = [];
      for (const dlg of Array.from(document.querySelectorAll('[role="dialog"], dialog[open]'))) {
        if (scope.contains(dlg)) continue;
        const cs = getComputedStyle(dlg), dr = dlg.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.05 || dr.width < 120 || dr.height < 60) continue;
        const dt = clean(dlg.innerText || dlg.textContent || '');
        if (dt && !extras.includes(dt)) extras.push(dt);
      }
      if (extras.length) parts.push(extras.join('\\n'));
      text = parts.join('\\n\\n').slice(0, 4600);
    }
    const page = (() => {${BLOCK_SCAN}    })();
    return { text, blocks: page.blocks, scrollX: page.scrollX, scrollY: page.scrollY };
  } catch (error) {
    return { text: '', blocks: [], scrollX: 0, scrollY: 0 };
  }
})()`;
