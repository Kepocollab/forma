/* Compositor-only bill flight & signature flap helpers for WeeklyEnvelopes. */
import { EASE, anim, prefersReduced } from "../cadre/outilKit";

export function flyEnvelopeBills(rowEl: HTMLDivElement | null, idx: number, dir: "out" | "in"): void {
  const pocket = rowEl?.children[idx]?.querySelector<HTMLElement>(".en-pocket");
  if (!pocket || prefersReduced() || typeof document === "undefined") return;
  for (let k = 0; k < 3; k += 1) {
    const bill = document.createElement("i");
    bill.className = "en-fly";
    bill.dataset.dir = dir;
    pocket.append(bill);
    const spread = (k - 1) * 19;
    const exit: Keyframe[] = [
      { transform: `translate3d(-50%, -20%, 0) rotate(${-spread * 0.3}deg) scale(0.86)`, opacity: 0 },
      { transform: `translate3d(calc(-50% + ${spread * 0.5}px), -44%, 0) rotate(${spread}deg) scale(1)`, opacity: 1, offset: 0.35 },
      { transform: `translate3d(calc(-50% + ${spread}px), -132%, 0) rotate(${spread * 1.4}deg) scale(0.94)`, opacity: 0 },
    ];
    const enter: Keyframe[] = [
      { transform: `translate3d(calc(-50% + ${spread}px), -168%, 0) rotate(${spread}deg) scale(0.94)`, opacity: 0 },
      { transform: `translate3d(calc(-50% + ${spread * 0.6}px), -82%, 0) rotate(${spread * 0.5}deg) scale(1)`, opacity: 1, offset: 0.3 },
      { transform: "translate3d(-50%, -16%, 0) rotate(0deg) scale(0.78)", opacity: 0 },
    ];
    const a = bill.animate?.(dir === "out" ? exit : enter, {
      duration: 560, delay: k * 55, easing: dir === "out" ? EASE.settle : EASE.tactile, fill: "backwards",
    });
    if (a) a.onfinish = () => bill.remove();
    else bill.remove();
  }
}

export function runEnvelopeSignature(rowEl: HTMLDivElement | null): void {
  if (prefersReduced()) return;
  const nodes = rowEl?.querySelectorAll<HTMLElement>(".en-env") ?? [];
  nodes.forEach((b, k) => {
    anim(b.querySelector(".en-bills"),
      [{ transform: "translateY(-24px)", opacity: 0 }, { transform: "translateY(-16px)", opacity: 1, offset: 0.35 }, { transform: "none", opacity: 1 }],
      { duration: 520, delay: k * 70, easing: EASE.settle, fill: "backwards" });
    anim(b.querySelector(".en-flap"),
      [{ transform: "rotateX(180deg)", zIndex: 0 }, { transform: "rotateX(0deg)", zIndex: 3 }],
      { duration: 360, delay: 260 + k * 70, easing: EASE.morph, fill: "backwards" });
  });
}
