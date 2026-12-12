import type { EverydayTool } from "@/engine/homePreview";

const ink = "currentColor";
const paper = "var(--surface)";
const slip = "M18 5h31v35l-5-3-5 3-5-3-5 3-5-3-6 3z";

export function ToolMark({ kind }: { kind: EverydayTool }) {
  return <svg className="fs-tool-mark" viewBox="0 0 74 46" fill="none" stroke={ink}
    strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "day" && <>
      <circle cx="23" cy="23" r="20" strokeOpacity=".25"/>
      <path d="M23 3a20 20 0 0 1 17.32 30L23 23Z" stroke="none" fill={ink} opacity=".13"/>
      <path d="M23 3a20 20 0 0 1 17.32 30M23 6v2M23 38v2M6 23h2M38 23h2"/>
      <g className="fs-hand"><path d="M15 17l8 6 11-11" strokeWidth="1.9"/><circle cx="23" cy="23" r="1.5" fill={ink}/></g>
    </>}
    {kind === "ledger" && <>
      <g transform="translate(-8 0) rotate(-13 33 23)" opacity=".37"><path d={slip}/><path d="M23 12h17M23 17h18"/></g>
      <g className="fs-slip"><path d={slip} fill={paper}/><path d="M24 13h8M24 18h6M24 23h7M38 13h5M39 18h4M38 23h5" opacity=".6"/>
        <path d="M24 30h19" strokeWidth="2.1"/></g>
    </>}
    {kind === "project" && <>
      <g opacity=".24" strokeDasharray="1 3"><path d="M6 4v38M28 4v38M49 4v38M68 4v38"/></g>
      <rect x="3" y="6" width="25" height="7" rx="3.5" fill={ink} stroke="none"/>
      <rect x="25" y="20" width="25" height="7" rx="3.5" fill={ink} stroke="none" fillOpacity=".42"/>
      <rect x="47" y="34" width="19" height="7" rx="3.5" className="fs-step"/>
    </>}
    {kind === "quotes" && <>
      <g opacity=".55"><rect x="3" y="9" width="32" height="29" rx="5"/><path d="M10 16h12M10 21h7M10 30h10"/></g>
      <g className="fs-offer">
        <rect x="26" y="5" width="35" height="36" rx="6" fill={paper}/>
        <path d="M33 13h15M33 18h10M33 32h7"/>
        <circle cx="54" cy="33" r="8" fill={ink}/><path d="m50.8 33 2.2 2.2 4.2-4.4" stroke={paper}/>
      </g>
    </>}
  </svg>;
}
