import { memo } from "react";

// A single orthographic camera. Every moving part remains in the same local coordinates.
const plane="matrix(.9 .315 -.555 .594 240 201)";
const form="M2 22V8.5A6.5 6.5 0 0 1 8.5 2H22V4A3 3 0 0 1 19 7H8.8A1.8 1.8 0 0 0 7 8.8V22H2Z M9.2 14.5V12.6A3.1 3.1 0 0 1 12.3 9.5H19.5V11.4A3.1 3.1 0 0 1 16.4 14.5H9.2Z";
const paper="var(--bg-canvas)",fg="var(--fg)";
const coat=(tone:number) => "color-mix(in srgb,var(--fg) "+tone+"%,var(--bg-canvas))";

function radialTicks(n:number,from:number,size:number,skip=0):string {
  return Array.from({length:n},(_,i)=>{
    if (skip && !(i%skip)) return "";
    const t=i*2*Math.PI/n;
    const at=(r:number)=> (Math.sin(t)*r).toFixed(2)+" "+(-Math.cos(t)*r).toFixed(2);
    return "M"+at(from)+"L"+at(from+size);
  }).join("");
}

const grid=Array.from({length:15},(_,i)=>{
  const p=i*25-175;
  return "M-175 "+p+"h350 M"+p+" -175v350";
}).join("");
// Twelve major lines, with a mark for each 6-degree detent.
const major=radialTicks(12,128,17);
const minor=radialTicks(60,128,8,5);
const teeth=radialTicks(100,101,10);
const axle="matrix(.9 .315 -.555 .594 240 163)";

// Keep the lettering and the ticks sharp at any resolution; no texture, timer or WebGL loop.
export const Plinth = memo(function Plinth() {
  return <g aria-hidden="true">
    <g className="fk-registration">
      <g transform={plane}>
        <path d={grid} stroke={coat(30)} strokeWidth={.75}/>
        <path d="M-180 -165h30M-165 -180v30M150 -165h30M165 -180v30M-180 165h30M-165 150v30M150 165h30M165 150v30"
          stroke={coat(62)} strokeWidth={1.6}/>
      </g>
    </g>
    <g className="fk-plate">
      <g transform="translate(0 10)">
        <g transform={plane}>
          <rect x="-162" y="-162" width="324" height="324" rx="33" fill={coat(11)} stroke={coat(46)} strokeWidth={1}/>
        </g>
      </g>
      <g transform={plane}>
        <rect x="-162" y="-162" width="324" height="324" rx="33" fill={coat(15)} stroke={coat(53)} strokeWidth={1.25}/>
        <circle r="151" fill={paper} stroke={coat(43)} strokeWidth={1.4}/>
        <path d={major} stroke={fg} strokeWidth={2.6}/>
        <path d={minor} stroke={coat(78)} strokeWidth={1.3}/>
        <circle r="116" fill={coat(12)} stroke={coat(36)}/>
        <circle r="90" fill={coat(5)} stroke={coat(45)}/>
      </g>
    </g>
  </g>;
});

export const Wheel = memo(function Wheel() {
  return <g>
    {Array.from({length:14},(_,i)=><g key={i} transform={"translate(0 "+(38-i*2.8)+")"}>
      <circle transform={axle} r="114" fill={coat(23+i)} stroke={coat(72)} strokeWidth={.84}/>
    </g>)}
    <g className="fk-axle" transform={axle}>
    <circle r="114" fill={coat(95)} stroke={fg} strokeWidth={1.55}/>
    <circle r="97" stroke={coat(49)}/>
    <circle r="91" stroke={coat(71)}/>
    <path className="fk-teeth" d={teeth} stroke={coat(45)} strokeWidth={1.25}/>
    <g className="fk-stylus">
      <rect x="-6" y="-122" width="12" height="47" rx="6" stroke={fg} strokeWidth={1.5} fill={paper}/>
      <circle className="fk-point" cx="0" cy="-131" r="8.5" fill="var(--mark-ink)" stroke={paper} strokeWidth={2}/>
    </g>
    <g transform="translate(-46 -46) scale(3.83)">
      <path className="fk-imprint" d={form} fill={paper}/>
    </g>
    </g>
  </g>;
});

export function DialFace({label}:{label?:string}) {
  const text=label?.trim() ?? "";
  return <svg viewBox="-26 14 532 346" overflow="visible" fill="none" aria-hidden="true" focusable="false">
    <Plinth/>
    <g className="fk-ring">
      <Wheel/>
      {text && <text textAnchor="middle" x="240" y="165" dominantBaseline="central" fill={paper}
        fontSize={Math.min(38, Math.max(14,225/text.length))} fontWeight={650} letterSpacing="-.035em">{text}</text>}
    </g>
  </svg>;
}
