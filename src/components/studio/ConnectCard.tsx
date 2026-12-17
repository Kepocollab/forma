import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check, Unplug, X } from "lucide-react";
import { DEMO_CONNECTORS } from "@/connectors/demo/registry";
import { isLinked, link, unlink, type ConnectorId } from "@/connectors/demo/links";
import "@/styles/connectCard.css";

type Step = "pick" | "busy" | "linked" | "unlinked";
interface Props {
  id: ConnectorId;
  Icon: ComponentType<{ size?: number }>;
  lang: "fr" | "en";
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
}

const OUT_MS = 180;
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Simulated connector link: a small card that grows out of its pill. Not linked:
 * tap the account to link it read-only. Linked: disconnect. Each ends on a short
 * confirmation, then the card folds back. Nothing behind it is blocked.
 */
export function ConnectCard({ id, Icon, lang, anchor, onClose }: Props) {
  const fr = lang === "fr";
  const c = DEMO_CONNECTORS[id];
  const [wasLinked] = useState(() => isLinked(id));
  const [step, setStep] = useState<Step>("pick");
  const [leaving, setLeaving] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  const card = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const leaving$ = useRef(false);
  const leave = useRef(() => {
    if (leaving$.current) return;
    leaving$.current = true;
    setLeaving(true);
    setTimeout(() => close.current(), reduced() ? 0 : OUT_MS);
  }).current;

  useLayoutEffect(() => {
    const r = anchor.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 10, right: Math.max(12, window.innerWidth - r.right) });
  }, [anchor]);
  // The height follows the content, so each step morphs instead of jumping.
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [pos]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") leave(); };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!card.current?.contains(t) && !anchor.current?.contains(t)) leave();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown, true);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown, true); };
  }, [anchor, leave]);
  useEffect(() => { card.current?.querySelector<HTMLElement>("[data-primary]")?.focus({ preventScroll: true }); }, [step, pos]);
  useEffect(() => {
    if (step === "busy") {
      const t = setTimeout(() => {
        if (wasLinked) { unlink(id); setStep("unlinked"); } else { link(id); setStep("linked"); }
      }, wasLinked ? 520 : 900);
      return () => clearTimeout(t);
    }
    if (step === "linked" || step === "unlinked") {
      const t = setTimeout(leave, 1300);
      return () => clearTimeout(t);
    }
  }, [step, id, wasLinked, leave]);

  if (!pos) return null;
  const busy = step === "busy";
  const ended = step === "linked" || step === "unlinked";

  return createPortal(
    <div ref={card} role="dialog" aria-label={c.label} data-testid={`connect-${id}`}
      data-leaving={leaving ? "" : undefined} className="forma-glass-modal cc-card"
      style={{ top: pos.top, right: pos.right, height }}>
      <div ref={inner} className="cc-inner">
        <header className="cc-head">
          <span className="cc-logo"><Icon size={18} /></span>
          <p className="cc-title">{c.label}</p>
          <span className="cc-tag">{fr ? "Lecture seule" : "Read-only"}</span>
          <button type="button" className="cc-x forma-focus-glow" aria-label={fr ? "Fermer" : "Close"} onClick={leave}><X size={15} aria-hidden /></button>
        </header>
        {ended ? (
          <div className="cc-step cc-end" key={step} data-kind={step} aria-live="polite">
            <span className="cc-badge" aria-hidden>{step === "linked" ? <Check size={16} strokeWidth={2.6} /> : <Unplug size={15} strokeWidth={2.2} />}</span>
            <span>{step === "linked" ? (fr ? "Connecté" : "Connected") : (fr ? "Déconnecté" : "Disconnected")}</span>
          </div>
        ) : (
          <div className="cc-step" key="pick" data-unlinking={wasLinked && busy ? "" : undefined}>
            <button type="button" data-primary={wasLinked ? undefined : ""} className="cc-account forma-press forma-focus-glow"
              data-busy={busy && !wasLinked ? "" : undefined} data-static={wasLinked ? "" : undefined}
              disabled={busy || wasLinked} onClick={() => setStep("busy")}>
              <span className="cc-avatar" aria-hidden data-img={c.account.avatar ? "" : undefined}>{c.account.avatar ? <img src={c.account.avatar} alt="" draggable={false} /> : c.account.initials}</span>
              <span className="cc-who"><strong>{c.account.name}</strong><small>{c.account.detail}</small></span>
              {wasLinked ? <span className="cc-on" aria-hidden /> : <span className="cc-go" aria-hidden />}
            </button>
            {wasLinked && (
              <button type="button" data-primary className="cc-unlink forma-press forma-focus-glow" disabled={busy} onClick={() => setStep("busy")}>
                {busy ? <span className="cc-spin" aria-hidden /> : <Unplug size={14} aria-hidden />}
                {fr ? "Déconnecter" : "Disconnect"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
