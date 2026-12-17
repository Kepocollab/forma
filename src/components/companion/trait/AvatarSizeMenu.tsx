import { useEffect, useRef, useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus } from "lucide-react";
import "@/styles/avatarSize.css";

interface Props {
  /** The avatar's moving centre (its `.trait-body`): the pill rides beside it, every frame. */
  body: HTMLElement;
  /** The avatar's width at its biggest size: the pill keeps clear of it. */
  reach: number;
  canGrow: boolean;
  canShrink: boolean;
  onGrow: () => void;
  onShrink: () => void;
  onClose: () => void;
}

const OUT_MS = 160;
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Right-click on the avatar: a small pill to make it bigger or smaller. Stays open for several taps. */
export function AvatarSizeMenu({ body, reach, canGrow, canShrink, onGrow, onShrink, onClose }: Props): JSX.Element {
  const fr = !document.documentElement.lang.startsWith("en");
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const [tap, setTap] = useState<{ which: "grow" | "shrink"; n: number } | null>(null);
  const done = useRef(onClose);
  done.current = onClose;
  const gone = useRef(false);
  const leave = useRef(() => {
    if (gone.current) return;
    gone.current = true;
    setLeaving(true);
    setTimeout(() => done.current(), reduced() ? 0 : OUT_MS);
  }).current;

  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") leave(); };
    // Grabbing the avatar itself keeps the pill: it follows the drag.
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !body.closest(".trait-slot")?.contains(t)) leave();
    };
    const onBlur = () => leave();
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [leave, body]);

  // Beside the avatar, past the room its biggest size takes; the side is picked once, at opening.
  const W = 196, H = 48, gap = reach / 2 + 12;
  const [right] = useState(() => body.getBoundingClientRect().left + gap + W < window.innerWidth - 8);
  useEffect(() => {
    let raf = 0, lastX = -1e9, lastY = -1e9;
    const follow = () => {
      const c = body.getBoundingClientRect();
      const x = Math.min(Math.max(8, right ? c.left + gap : c.left - gap - W), window.innerWidth - W - 8);
      const y = Math.min(Math.max(8, c.top - H / 2), window.innerHeight - H - 8);
      if (anchor.current && (Math.abs(x - lastX) > 0.1 || Math.abs(y - lastY) > 0.1)) {
        anchor.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        lastX = x; lastY = y;
      }
      raf = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(raf);
  }, [body, right, gap]);
  const press = (which: "grow" | "shrink", run: () => void) => { setTap((t) => ({ which, n: (t?.n ?? 0) + 1 })); run(); };

  return createPortal(
    <div ref={anchor} className="av-size-anchor">
    <div ref={box} role="menu" aria-label={fr ? "Taille de Forma" : "Forma size"} data-testid="avatar-size-menu"
      className="av-size" data-leaving={leaving ? "" : undefined}
      style={{ transformOrigin: right ? `-${gap}px 50%` : `${W + gap}px 50%` }}
      // React events bubble out of a portal: keep these taps away from the avatar's own button.
      onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <button type="button" role="menuitem" className="av-size-btn" disabled={!canShrink} data-testid="avatar-shrink"
        onClick={() => press("shrink", onShrink)}>
        <span className="av-size-ic" key={tap?.which === "shrink" ? tap.n : 0} data-tap={tap?.which === "shrink" ? "" : undefined}><Minus size={15} strokeWidth={2.4} aria-hidden /></span>
        {fr ? "Réduire" : "Smaller"}
      </button>
      <span className="av-size-sep" aria-hidden />
      <button type="button" role="menuitem" className="av-size-btn" disabled={!canGrow} data-testid="avatar-grow"
        onClick={() => press("grow", onGrow)}>
        <span className="av-size-ic" key={tap?.which === "grow" ? tap.n : 0} data-tap={tap?.which === "grow" ? "" : undefined}><Plus size={15} strokeWidth={2.4} aria-hidden /></span>
        {fr ? "Grossir" : "Bigger"}
      </button>
    </div>
    </div>,
    document.body,
  );
}
