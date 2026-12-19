/**
 * Compositor ignition sparks parked inside the desktop host so striking never inserts DOM nodes mid-frame.
 */
const SPARK_BG =
  "radial-gradient(circle, #fff8e6 0 9%, #ffd27a 16%, rgba(255,120,30,.55) 34%, rgba(255,70,10,0) 68%)";

const elStrikes = new WeakMap<HTMLElement, number>();
let sparkEl: HTMLElement | null = null;
let sparkElTwin: HTMLElement | null = null;

function createSpark(host: HTMLElement): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.dataset.burnSpark = "true";
  Object.assign(el.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: "80px",
    height: "80px",
    zIndex: "71",
    display: "none",
    pointerEvents: "none",
    borderRadius: "50%",
    background: SPARK_BG,
  });
  host.appendChild(el);
  return el;
}

export function warmSparkNodes(getHost: () => HTMLElement): void {
  if (!sparkEl?.isConnected) sparkEl = createSpark(getHost());
  if (!sparkElTwin?.isConnected) sparkElTwin = createSpark(getHost());
}

export function strikeSpark(getHost: () => HTMLElement, x: number, y: number, twin = false): () => void {
  warmSparkNodes(getHost);
  const el = twin ? sparkElTwin! : sparkEl!;
  const id = (elStrikes.get(el) ?? 0) + 1;
  elStrikes.set(el, id);
  el.style.left = `${x - 40}px`;
  el.style.top = `${y - 40}px`;
  el.style.mixBlendMode = document.documentElement.dataset.theme === "dark" ? "screen" : "normal";
  el.style.display = "block";
  const flicker = el.animate(
    [
      { transform: "scale(.35)", opacity: 0 },
      { transform: "scale(1.15)", opacity: 1, offset: 0.18 },
      { transform: "scale(.86)", opacity: 0.82, offset: 0.36 },
      { transform: "scale(1.06)", opacity: 1, offset: 0.58 },
      { transform: "scale(.92)", opacity: 0.88, offset: 0.8 },
      { transform: "scale(1)", opacity: 0.96 },
    ],
    { duration: 420, iterations: Infinity, direction: "alternate", easing: "ease-in-out" },
  );
  let out = false;
  return () => {
    if (out) return;
    out = true;
    flicker.cancel();
    const fade = el.animate(
      [{ opacity: 0.9, transform: "scale(1)" }, { opacity: 0, transform: "scale(1.6)" }],
      { duration: 260, easing: "ease-out" },
    );
    const hide = () => {
      if (elStrikes.get(el) === id) el.style.display = "none";
    };
    fade.finished.then(hide, hide);
  };
}
