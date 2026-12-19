import { memo, type CSSProperties, type JSX } from "react";
import type { OutilId } from "@/engine/outilsCatalog";

interface HomeOutilThumbProps {
  toolId: OutilId;
  title: string;
  lang: "fr" | "en";
}

const INK = { amber: "#B45309", prussian: "#1E5A78", terra: "#B84A27", forest: "#1D6B52" } as const;
const SOFT = { amber: "rgba(180,83,9,0.13)", prussian: "rgba(30,90,120,0.13)", terra: "rgba(184,74,39,0.13)", forest: "rgba(29,107,82,0.13)" } as const;

const FAMILY: Record<OutilId, keyof typeof INK> = {
  minuteur: "amber", routine: "amber", partir: "amber", sommeil: "amber", rebours: "amber",
  enveloppes: "prussian", addition: "prussian", abonnements: "prussian", tirelire: "prussian", kilo: "prussian",
  courses: "terra", menu: "terra", recette: "terra", corvees: "terra", prets: "terra",
  pilulier: "forest", eau: "forest", habitudes: "forest", arrosage: "forest", frigo: "forest",
};

const CARD_STYLE: CSSProperties = {
  width: "100%", height: "100%", background: "#FFFDF9", borderRadius: 12, padding: "10px 10px 9px",
  display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative", overflow: "hidden",
};

function renderArt(id: OutilId, ink: string, soft: string, fr: boolean): JSX.Element {
  switch (id) {
    case "minuteur":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <circle cx="60" cy="48" r="36" fill="none" stroke="#181613" strokeWidth="1.6" />
          <path d="M60 48 L60 12 A36 36 0 0 1 94 59 Z" fill={soft} />
          <line x1="60" y1="48" x2="84" y2="56" stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="60" cy="48" r="14" fill="#FFFDF9" stroke="rgba(24,22,19,0.16)" strokeWidth="1" />
          <text x="60" y="51.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={ink}>12:00</text>
        </svg>
      );
    case "routine":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <text x="8" y="16" fontSize="9.5" fontWeight="700" fill={ink}>06:45</text>
          <text x="112" y="16" textAnchor="end" fontSize="9.5" fontWeight="700" fill={ink}>08:00</text>
          <line x1="8" y1="24" x2="112" y2="24" stroke="rgba(24,22,19,0.12)" strokeWidth="1" />
          <rect x="8" y="31" width="44" height="11" rx="4" fill={soft} stroke={ink} strokeWidth="1" />
          <rect x="34" y="47" width="38" height="11" rx="4" fill={soft} stroke={ink} strokeWidth="1" />
          <rect x="64" y="63" width="28" height="11" rx="4" fill={soft} stroke={ink} strokeWidth="1" />
          <rect x="88" y="79" width="22" height="11" rx="4" fill="rgba(24,22,19,0.06)" />
        </svg>
      );
    case "partir":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <rect x="6" y="10" width="108" height="76" rx="8" fill="#FAF7F2" stroke="#181613" strokeWidth="1.2" />
          <line x1="78" y1="12" x2="78" y2="84" stroke="rgba(24,22,19,0.2)" strokeDasharray="3 3" />
          <text x="14" y="30" fontSize="7" fontWeight="700" fill="#6B655D">{fr ? "DÉPART" : "LEAVE"}</text>
          <text x="14" y="52" fontSize="18" fontWeight="750" fill={ink}>13:55</text>
          <rect x="14" y="62" width="26" height="13" rx="4" fill={ink} />
          <rect x="44" y="62" width="26" height="13" rx="4" fill={soft} />
          <text x="96" y="45" textAnchor="middle" fontSize="11" fontWeight="700" fill="#181613">14:30</text>
          <text x="96" y="59" textAnchor="middle" fontSize="7" fill="#6B655D">+10 m</text>
        </svg>
      );
    case "sommeil":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <text x="8" y="18" fontSize="13" fontWeight="750" fill={ink}>22:45</text>
          <text x="58" y="18" fontSize="11" fontWeight="600" fill="#6B655D">00:15</text>
          <path d="M6 60 Q20 34 34 60 T62 60 T90 60 T114 60" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M6 60 Q20 34 34 60 T62 60 T90 60 T114 60 L114 84 L6 84 Z" fill={soft} />
          <circle cx="34" cy="60" r="3" fill={ink} /><circle cx="62" cy="60" r="3" fill={ink} /><circle cx="90" cy="60" r="3" fill={ink} />
        </svg>
      );
    case "rebours":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <rect x="22" y="16" width="76" height="72" rx="8" fill="#FAF7F2" stroke="#181613" strokeWidth="1.3" />
          <rect x="22" y="16" width="76" height="14" rx="6" fill={ink} opacity="0.82" />
          <path d="M40 20 C38 8 48 8 46 20 M74 20 C72 8 82 8 80 20" fill="none" stroke="#181613" strokeWidth="2" strokeLinecap="round" />
          <text x="60" y="61" textAnchor="middle" fontSize="24" fontWeight="750" fill={ink}>14</text>
          <text x="60" y="76" textAnchor="middle" fontSize="8" fill="#6B655D">{fr ? "jours" : "days"}</text>
        </svg>
      );
    case "enveloppes":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          {[10, 44, 78].map((x, i) => (
            <g key={x} transform={`translate(${x}, ${i === 1 ? 14 : 24})`}>
              <rect x="0" y="0" width="32" height="58" rx="5" fill={i === 1 ? soft : "#FAF7F2"} stroke={i === 1 ? ink : "#181613"} strokeWidth="1.2" />
              <path d="M1 3 L16 18 L31 3" fill="none" stroke={i === 1 ? ink : "rgba(24,22,19,0.35)"} strokeWidth="1.1" />
              <text x="16" y="42" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={ink}>{fr ? `${[46, 30, 20][i]}€` : `$${[46, 30, 20][i]}`}</text>
            </g>
          ))}
        </svg>
      );
    case "addition":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <path d="M18 8 H102 V86 L96 81 L90 86 L84 81 L78 86 L72 81 L66 86 L60 81 L54 86 L48 81 L42 86 L36 81 L30 86 L24 81 L18 86 Z" fill="#FAF7F2" stroke="rgba(24,22,19,0.22)" strokeWidth="1.2" />
          <line x1="26" y1="24" x2="72" y2="24" stroke="#181613" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="26" y1="36" x2="66" y2="36" stroke="rgba(24,22,19,0.45)" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="26" y1="48" x2="70" y2="48" stroke="rgba(24,22,19,0.45)" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="88" cy="24" r="5" fill={ink} /><circle cx="88" cy="36" r="5" fill={soft} />
          <text x="94" y="72" textAnchor="end" fontSize="13" fontWeight="750" fill={ink}>{fr ? "78,10€" : "$78.10"}</text>
        </svg>
      );
    case "abonnements":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <circle cx="38" cy="48" r="28" fill="none" stroke="#181613" strokeWidth="1.4" />
          <circle cx="38" cy="20" r="3.5" fill={ink} /><circle cx="64" cy="38" r="3.5" fill={ink} />
          <circle cx="52" cy="72" r="3.5" fill={ink} /><circle cx="14" cy="56" r="3.5" fill="#FFFDF9" stroke={ink} strokeWidth="1.4" />
          <text x="38" y="51" textAnchor="middle" fontSize="10" fontWeight="750" fill={ink}>{fr ? "65 €" : "$65"}</text>
          {[26, 44, 62].map((y, i) => (
            <g key={y}>
              <rect x="76" y={y} width="20" height="10" rx="5" fill={i < 2 ? ink : "rgba(24,22,19,0.16)"} />
              <circle cx={i < 2 ? 91 : 81} cy={y + 5} r="3.6" fill="#FFFDF9" />
            </g>
          ))}
        </svg>
      );
    case "tirelire":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <rect x="44" y="10" width="32" height="8" rx="3" fill="#E3DFD7" stroke="#181613" strokeWidth="1.2" />
          <path d="M48 18 V24 C48 28 34 30 32 38 V78 Q32 88 42 88 H78 Q88 88 88 78 V38 C86 30 72 28 72 24 V18" fill="#FFFDF9" stroke="#181613" strokeWidth="1.4" />
          {[76, 67, 58].map((y, r) => [44, 60, 76].map((x) => (
            <ellipse key={`${r}-${x}`} cx={x + (r % 2 ? 3 : 0)} cy={y} rx="7.5" ry="2.8" fill="#DFAB3E" stroke="#9A6712" strokeWidth="0.8" />
          )))}
          <ellipse cx="60" cy="40" rx="7" ry="2.6" fill="#F4CE6A" stroke="#9A6712" strokeWidth="0.8" />
        </svg>
      );
    case "kilo":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <line x1="60" y1="18" x2="60" y2="78" stroke="#181613" strokeWidth="1.8" />
          <line x1="42" y1="78" x2="78" y2="78" stroke="#181613" strokeWidth="2" strokeLinecap="round" />
          <line x1="20" y1="30" x2="100" y2="22" stroke="#181613" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M20 30 L12 52 H28 Z" fill={soft} stroke={ink} strokeWidth="1.1" />
          <path d="M100 22 L92 44 H108 Z" fill="rgba(24,22,19,0.06)" stroke="#181613" strokeWidth="1.1" />
          <circle cx="60" cy="26" r="3" fill={ink} />
        </svg>
      );
    case "courses":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <rect x="46" y="4" width="28" height="9" rx="4.5" fill={ink} />
          <line x1="22" y1="14" x2="22" y2="90" stroke={ink} strokeOpacity="0.28" strokeWidth="1" />
          {[28, 44, 60, 76].map((y, i) => (
            <g key={y}>
              <line x1="10" y1={y + 6} x2="110" y2={y + 6} stroke="rgba(24,22,19,0.08)" />
              <line x1="28" y1={y} x2={i === 1 ? 68 : 80} y2={y} stroke={i === 0 ? "#8A8277" : "#181613"} strokeWidth="2" strokeLinecap="round" />
              {i === 0 && <line x1="26" y1={y} x2="82" y2={y} stroke={ink} strokeWidth="1.4" />}
              <text x="106" y={y + 3} textAnchor="end" fontSize="8" fontWeight="700" fill={ink}>×{[2, 6, 4, 1][i]}</text>
            </g>
          ))}
        </svg>
      );
    case "menu":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          {[14, 30, 46, 62, 78].map((y, i) => (
            <g key={y}>
              <rect x="26" y={y} width="40" height="11" rx="3" fill={i === 1 ? soft : "rgba(24,22,19,0.05)"} stroke={i === 1 ? ink : "none"} strokeWidth="0.8" />
              <rect x="70" y={y} width="40" height="11" rx="3" fill={i === 2 ? soft : "rgba(24,22,19,0.05)"} />
              <text x="10" y={y + 8} fontSize="7" fontWeight="600" fill="#6B655D">{(fr ? ["L", "M", "M", "J", "V"] : ["M", "T", "W", "T", "F"])[i]}</text>
            </g>
          ))}
        </svg>
      );
    case "recette":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <rect x="8" y="10" width="38" height="14" rx="7" fill={soft} />
          <text x="27" y="20" textAnchor="middle" fontSize="8" fontWeight="700" fill={ink}>4 {fr ? "pers." : "serv."}</text>
          <line x1="54" y1="14" x2="54" y2="86" stroke="rgba(24,22,19,0.12)" />
          {[36, 48, 60, 72].map((y) => <line key={y} x1="10" y1={y} x2="46" y2={y} stroke="rgba(24,22,19,0.35)" strokeWidth="1.8" strokeLinecap="round" />)}
          {[24, 44, 64].map((y, i) => (
            <g key={y}>
              <circle cx="64" cy={y} r="5" fill={i === 0 ? ink : soft} />
              <line x1="74" y1={y} x2="108" y2={y} stroke="#181613" strokeWidth="1.8" strokeLinecap="round" />
            </g>
          ))}
        </svg>
      );
    case "corvees":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <polygon points="60,8 55,17 65,17" fill={ink} />
          <circle cx="60" cy="52" r="34" fill="#FAF7F2" stroke="#181613" strokeWidth="1.5" />
          <path d="M60 52 L60 18 A34 34 0 0 1 94 52 Z" fill={soft} />
          <line x1="60" y1="18" x2="60" y2="86" stroke="rgba(24,22,19,0.22)" strokeWidth="1.1" />
          <line x1="26" y1="52" x2="94" y2="52" stroke="rgba(24,22,19,0.22)" strokeWidth="1.1" />
          <circle cx="60" cy="52" r="7" fill={ink} />
        </svg>
      );
    case "prets":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          {[14, 64].map((x, i) => (
            <g key={x} transform={`translate(${x}, ${i === 0 ? 14 : 22}) rotate(${i === 0 ? -3 : 4})`}>
              <rect x="0" y="0" width="42" height="58" rx="6" fill={i === 0 ? soft : "#FAF7F2"} stroke={ink} strokeWidth="1.2" />
              <circle cx="21" cy="9" r="3" fill="#FFFDF9" stroke={ink} strokeWidth="1.2" />
              <line x1="8" y1="28" x2="34" y2="28" stroke="#181613" strokeWidth="2" strokeLinecap="round" />
              <line x1="8" y1="38" x2="28" y2="38" stroke="rgba(24,22,19,0.4)" strokeWidth="1.6" strokeLinecap="round" />
            </g>
          ))}
        </svg>
      );
    case "pilulier":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          {[0, 1, 2].map((r) => [0, 1, 2, 3, 4, 5, 6].map((c) => {
            const open = r * 7 + c < 9;
            return <rect key={`${r}-${c}`} x={10 + c * 14.5} y={18 + r * 22} width="11.5" height="16" rx="3" fill={open ? ink : soft} opacity={open ? 0.85 : 1} />;
          }))}
        </svg>
      );
    case "eau":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <path d="M20 14 L26 82 Q27 86 31 86 H57 Q61 86 62 82 L68 14" fill="none" stroke="#181613" strokeWidth="1.6" />
          <path d="M24 44 Q35 39 44 44 T64 44 L61 82 Q60 85 57 85 H31 Q28 85 27 82 Z" fill={soft} />
          <text x="96" y="44" textAnchor="middle" fontSize="14" fontWeight="750" fill={ink}>{fr ? "1,75 L" : "1.75 L"}</text>
          <rect x="78" y="56" width="34" height="14" rx="5" fill={ink} />
        </svg>
      );
    case "habitudes":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          {[22, 46, 70].map((y, r) => [0, 1, 2, 3, 4, 5].map((c) => {
            const on = (r + c) % 3 !== 2;
            return <circle key={`${r}-${c}`} cx={18 + c * 16.5} cy={y} r="5.5" fill={on ? ink : "none"} stroke={ink} strokeWidth="1.3" opacity={on ? 0.85 : 0.35} />;
          }))}
        </svg>
      );
    case "arrosage":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          {[26, 60, 94].map((x, i) => (
            <g key={x}>
              <path d={`M${x} 54 V${32 - i * 3} M${x} 42 Q${x - 10} 32 ${x - 12} 40 M${x} 38 Q${x + 10} 28 ${x + 12} 36`} fill="none" stroke={ink} strokeWidth="1.8" strokeLinecap="round" />
              <path d={`M${x - 10} 54 H${x + 10} L${x + 7} 74 H${x - 7} Z`} fill={i === 1 ? soft : "#EFE7DB"} stroke="#181613" strokeWidth="1.2" />
            </g>
          ))}
          <line x1="10" y1="76" x2="110" y2="76" stroke="rgba(24,22,19,0.25)" strokeWidth="1.2" />
        </svg>
      );
    case "frigo":
      return (
        <svg viewBox="0 0 120 96" width="100%" height="100%" aria-hidden="true">
          <rect x="10" y="14" width="46" height="22" rx="11" fill={soft} stroke={ink} strokeWidth="1.1" />
          <rect x="62" y="18" width="48" height="22" rx="11" fill="rgba(180,83,9,0.14)" stroke="#B45309" strokeWidth="1.1" />
          <rect x="16" y="44" width="54" height="22" rx="11" fill="#FAF7F2" stroke="#181613" strokeWidth="1.1" />
          <rect x="74" y="48" width="36" height="22" rx="11" fill={soft} stroke={ink} strokeWidth="1.1" />
          <rect x="28" y="72" width="60" height="16" rx="8" fill="rgba(24,22,19,0.06)" />
        </svg>
      );
  }
}

/** Ultra-lightweight pure-SVG miniature preview for each of the 20 Trait-drawn Outils in the Home background gallery. */
export const HomeOutilThumb = memo(function HomeOutilThumb({ toolId, title, lang }: HomeOutilThumbProps): JSX.Element {
  const family = FAMILY[toolId];
  const ink = INK[family];
  const soft = SOFT[family];
  return (
    <div className="fm-bg-page" inert style={CARD_STYLE}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
        <span style={{ fontSize: 12, fontWeight: 650, color: "#181613", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {title}
        </span>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "grid", placeItems: "center" }}>
        {renderArt(toolId, ink, soft, lang === "fr")}
      </div>
    </div>
  );
});
