/* Forma · Cadre commun des outils dessinés : horloge, formats FR, micro-animations GPU. */

export const EASE = {
  morph: "cubic-bezier(.45,0,.15,1)",
  tactile: "cubic-bezier(.22,.61,.36,1)",
  settle: "cubic-bezier(.22,1,.36,1)",
  spring: "cubic-bezier(0.22, 1, 0.36, 1)",
  fall: "cubic-bezier(.55,0,1,.45)",
  snap: "cubic-bezier(0.22, 0.61, 0.36, 1)",
} as const;

export const DAYS = ["L", "M", "M", "J", "V", "S", "D"] as const;
export const DAYS_SHORT = ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."] as const;
export const DAYS_EN = ["M", "T", "W", "T", "F", "S", "S"] as const;
export const DAYS_SHORT_EN = ["Mon.", "Tue.", "Wed.", "Thu.", "Fri.", "Sat.", "Sun."] as const;
export const daysFor = (lang: "fr" | "en"): readonly string[] => (lang === "en" ? DAYS_EN : DAYS);
export const daysShortFor = (lang: "fr" | "en"): readonly string[] => (lang === "en" ? DAYS_SHORT_EN : DAYS_SHORT);

export type CurrencyCode = "EUR" | "USD" | "GBP";
export const CURRENCY_SYMBOL: Record<CurrencyCode, string> = { EUR: "€", USD: "$", GBP: "£" };

/** Detects currency from prompt/props text, falling back to USD in EN and EUR in FR. */
export function detectCurrency(text: string, lang: "fr" | "en" = "en"): CurrencyCode {
  if (/\$|\b(?:usd|dollars?)\b/i.test(text)) return "USD";
  if (/£|\b(?:gbp|pounds?)\b/i.test(text)) return "GBP";
  if (/€|\b(?:eur|euros?)\b/i.test(text)) return "EUR";
  return lang === "en" ? "USD" : "EUR";
}

export const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const pad = (n: number): string => String(Math.trunc(n)).padStart(2, "0");

/** Formats numbers in French or English locale with optional fixed decimals for non-integers. */
export function num(n: number, decimals = 2, lang: "fr" | "en" = "fr"): string {
  const factor = 10 ** Math.max(0, Math.min(6, Math.trunc(decimals)));
  const r = Math.round(n * factor) / factor;
  const clean = r === 0 ? 0 : r;
  const raw = Number.isInteger(clean) ? String(clean) : clean.toFixed(decimals);
  return lang === "en" ? raw : raw.replace(".", ",");
}

/** Formats money amounts matching the active currency and locale. */
export function formatMoney(n: number, currency: CurrencyCode = "EUR", lang: "fr" | "en" = "fr"): string {
  const sign = n < -0.004 ? "−" : "";
  const body = num(Math.abs(n), 2, lang);
  if (currency === "USD") return `${sign}$${body}`;
  if (currency === "GBP") return `${sign}£${body}`;
  return lang === "en" ? `${sign}€${body}` : `${sign}${body}\u202f€`;
}

/** Formats Euro amounts in French locale with a narrow non-breaking space. */
export function eur(n: number): string {
  return formatMoney(n, "EUR", "fr");
}

/** Formats milliliters as clean liters without trailing zeros (1500 -> "1,5 L" FR / "1.5 L" EN). */
export function formatLiters(ml: number, lang: "fr" | "en" = "fr"): string {
  const liters = Math.round((ml / 1000) * 100) / 100;
  const clean = liters === 0 ? 0 : liters;
  const raw = clean.toFixed(2).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
  return `${lang === "en" ? raw : raw.replace(".", ",")} L`;
}

export function hm(minutes: number): string {
  const x = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
}

export function mmss(seconds: number): string {
  const x = Math.max(0, Math.ceil(seconds));
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
}

export function dur(minutes: number, lang: "fr" | "en" = "fr"): string {
  const x = Math.round(Math.abs(minutes));
  if (x < 60) return `${x} min`;
  const h = Math.floor(x / 60), rem = x % 60;
  return lang === "en" ? `${h}h${rem ? ` ${pad(rem)}m` : ""}` : `${h} h${rem ? ` ${pad(rem)}` : ""}`;
}

export function parseNum(input: string | number): number {
  const v = parseFloat(String(input).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(v) ? v : NaN;
}

/* ── Clock: real time by default, overridable via setOutilClock(date | null) ── */
let clockOverride: { baseMs: number; perfStart: number; freeze: boolean } | null = null;

export function setOutilClock(date: Date | null, freeze = false): void {
  if (!date) { clockOverride = null; return; }
  const perfNow = typeof performance !== "undefined" ? performance.now() : 0;
  clockOverride = { baseMs: date.getTime(), perfStart: perfNow, freeze };
}

export function now(): Date {
  if (!clockOverride) return new Date();
  if (clockOverride.freeze) return new Date(clockOverride.baseMs);
  const perfNow = typeof performance !== "undefined" ? performance.now() : clockOverride.perfStart;
  return new Date(clockOverride.baseMs + Math.max(0, perfNow - clockOverride.perfStart));
}

export function nowMin(): number {
  const d = now();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

export function today(): Date { const d = now(); d.setHours(0, 0, 0, 0); return d; }
export function dayIdx(d: Date = now()): number { return (d.getDay() + 6) % 7; }
export function addDays(d: Date, n: number): Date { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

export function daysBetween(a: Date | number | string, b: Date | number | string): number {
  const da = new Date(a); da.setHours(12, 0, 0, 0);
  const db = new Date(b); db.setHours(12, 0, 0, 0);
  return Math.round((db.getTime() - da.getTime()) / 864e5);
}

export function fmtDate(
  d: Date,
  options: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" },
  lang: "fr" | "en" = "fr",
): string {
  return d.toLocaleDateString(lang === "en" ? "en-US" : "fr-FR", options);
}

export function isoWeek(d0: Date = now()): number {
  const d = new Date(Date.UTC(d0.getFullYear(), d0.getMonth(), d0.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - y0.getTime()) / 864e5 + 1) / 7);
}

/* ── GPU-only micro-animations (transform, opacity, clip-path) ── */
export function prefersReduced(): boolean {
  if (typeof document !== "undefined" && document.documentElement?.dataset.motion === "off") return true;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function anim(
  el: Element | null,
  kf: Keyframe[] | PropertyIndexedKeyframes,
  options: KeyframeAnimationOptions,
): Animation | null {
  return prefersReduced() || !el || typeof el.animate !== "function" ? null : el.animate(kf, options);
}

const blockify = (el: HTMLElement): void => {
  if (typeof getComputedStyle === "function" && getComputedStyle(el).display === "inline") el.style.display = "inline-block";
};

export function roll(el: HTMLElement | null, text: string, dir?: boolean): void {
  if (!el || el.textContent === text) return;
  if (!prefersReduced()) blockify(el);
  const before = parseFloat((el.textContent ?? "").replace(/[^\d,.-]/g, "").replace(",", "."));
  const after = parseFloat(String(text).replace(/[^\d,.-]/g, "").replace(",", "."));
  const up = dir ?? (Number.isFinite(before) && Number.isFinite(after) ? after >= before : true);
  el.textContent = text;
  anim(el, [{ transform: `translateY(${up ? 42 : -42}%)`, opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], { duration: 240, easing: EASE.settle });
}

export function pop(el: HTMLElement | null, from = 0.86): Animation | null {
  if (!el || prefersReduced()) return null;
  blockify(el);
  return anim(el, [{ transform: `scale(${from})` }, { transform: "scale(1)" }], { duration: 220, easing: EASE.spring });
}

export function shake(el: HTMLElement | null): Animation | null {
  return anim(el, [0, -4, 4, -3, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 320, easing: EASE.tactile });
}

export function inkWrite(el: HTMLElement | null, delay = 0): Animation | null {
  return anim(el, [{ clipPath: "inset(0 100% 0 0)", opacity: 0.6 }, { clipPath: "inset(0 0% 0 0)", opacity: 1 }], { duration: 340, delay, easing: EASE.morph, fill: "backwards" });
}

export function flip(getEls: () => HTMLElement[], mutate: () => void, duration = 260): void {
  const first = new Map<HTMLElement, DOMRect>(getEls().map((e) => [e, e.getBoundingClientRect()]));
  mutate();
  if (prefersReduced()) return;
  getEls().forEach((e) => {
    const f = first.get(e);
    if (!f) { anim(e, [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE.settle }); return; }
    const l = e.getBoundingClientRect();
    const dx = f.left - l.left;
    const dy = f.top - l.top;
    if (Math.abs(dx) + Math.abs(dy) > 0.5 && typeof e.animate === "function") {
      e.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration, easing: EASE.morph });
    }
  });
}

export function countUp(el: HTMLElement | null, to: number, fmt: (v: number) => string, ms = 520): () => void {
  if (!el) return () => undefined;
  if (prefersReduced() || typeof requestAnimationFrame !== "function") { el.textContent = fmt(to); return () => undefined; }
  const t1 = performance.now();
  let raf = 0;
  let cancelled = false;
  const step = (t: number) => {
    if (cancelled) return;
    const p = clamp((t - t1) / ms, 0, 1);
    el.textContent = fmt(to * (1 - Math.pow(1 - p, 3)));
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => { cancelled = true; cancelAnimationFrame(raf); };
}

export function fly(fromEl: HTMLElement | null, toEl: HTMLElement | null, labels: readonly string[], done: () => void): void {
  if (prefersReduced() || typeof document === "undefined" || !fromEl || !toEl) { done(); return; }
  const b = toEl.getBoundingClientRect();
  if (b.bottom <= 0 || b.top >= window.innerHeight || b.right <= 0 || b.left >= window.innerWidth) { done(); return; }
  const a = fromEl.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  const dx = b.left + b.width / 2 - ax;
  const dy = b.top + Math.min(60, b.height / 2) - ay;
  const lift = -Math.max(70, Math.abs(dx) * 0.22);
  const list = labels.slice(0, 8);
  list.forEach((lab, i) => {
    const chip = document.createElement("span");
    chip.className = "fly-chip"; chip.textContent = lab;
    chip.style.left = `${ax}px`; chip.style.top = `${ay}px`;
    document.body.append(chip);
    const kf: Keyframe[] = Array.from({ length: 9 }, (_, k) => {
      const t = k / 8;
      const x = 2 * (1 - t) * t * (dx * 0.5) + t * t * dx;
      const y = 2 * (1 - t) * t * (dy * 0.5 + lift) + t * t * dy;
      return {
        transform: `translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(-6 * Math.sin(t * Math.PI)).toFixed(1)}deg) scale(${(1 - 0.35 * t * t).toFixed(3)})`,
        opacity: t < 0.1 ? t * 10 : t > 0.85 ? (1 - t) / 0.15 : 1,
      };
    });
    const aChip = chip.animate?.(kf, { duration: 760, delay: i * 55, easing: EASE.morph, fill: "both" });
    if (aChip) aChip.onfinish = () => chip.remove(); else chip.remove();
  });
  window.setTimeout(done, 760 + list.length * 55);
}

let toastEl: HTMLDivElement | null = null;
let toastTimer = 0;
let toastRaf1 = 0;
let toastRaf2 = 0;

function cancelToastRafs(): void {
  if (typeof cancelAnimationFrame === "function") {
    if (toastRaf1) cancelAnimationFrame(toastRaf1);
    if (toastRaf2) cancelAnimationFrame(toastRaf2);
  }
  toastRaf1 = 0;
  toastRaf2 = 0;
}

/** Displays a single-line Forma tool toast without occluding controls or docks. */
export function emitOutilToast(message: string, targetToolId?: string): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (!toastEl || !toastEl.isConnected) {
    toastEl = document.createElement("div");
    toastEl.className = "outil-toast";
    toastEl.setAttribute("role", "status");
    toastEl.setAttribute("aria-live", "polite");
    document.body.append(toastEl);
  }
  toastEl.replaceChildren();
  const msg = document.createElement("span"); msg.textContent = message; toastEl.append(msg);
  if (targetToolId) {
    const btn = document.createElement("button");
    const en = document.documentElement.lang.toLowerCase().startsWith("en");
    btn.type = "button"; btn.className = "outil-toast-action"; btn.textContent = en ? "View" : "Voir";
    btn.addEventListener("click", () => {
      window.dispatchEvent(new CustomEvent("forma:outil-focus", { detail: { toolId: targetToolId } }));
      document.querySelector<HTMLElement>(`[data-outil-id="${CSS.escape(targetToolId)}"]`)?.scrollIntoView({ behavior: prefersReduced() ? "auto" : "smooth", block: "nearest" });
      cancelToastRafs();
      toastEl?.classList.remove("is-on");
    });
    toastEl.append(btn);
  }
  cancelToastRafs();
  toastEl.classList.remove("is-on");
  if (prefersReduced() || typeof requestAnimationFrame !== "function") {
    toastEl.classList.add("is-on");
  } else {
    toastRaf1 = requestAnimationFrame(() => {
      toastRaf1 = 0;
      toastRaf2 = requestAnimationFrame(() => {
        toastRaf2 = 0;
        toastEl?.classList.add("is-on");
      });
    });
  }
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { cancelToastRafs(); toastEl?.classList.remove("is-on"); }, 3400);
}
