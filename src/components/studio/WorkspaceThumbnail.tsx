import { isFitting } from "@/openui/components/instruments/spatialModel";
import type { ToolPlot } from "@/engine/homePreviewInstruments";

// An unconfirmed position is only a working suggestion. Never draw it as a footprint at home.
export function RoomThumbnail({ room }: { room: Extract<ToolPlot, {type:"spatial"}> }) {
  const size = 172, w = size * room.aspect / (room.aspect + 1), h = size - w;
  const gap = room.door?.slice(5);
  const x = gap === "west" ? 0 : gap === "east" ? w : w/2;
  const y = gap === "north" ? 0 : gap === "south" ? h : h/2;
  const ink = "var(--ink-data, currentColor)", line = "var(--fg-muted)";
  const placed = room.marks.filter(m=>m.placed).sort((a,b)=>
    Number(a.active)-Number(b.active) || (a.x-b.x)*w+(a.y-b.y)*h);
  const stock = room.marks.filter(m=>!m.placed).sort((a,b)=>Number(isFitting(a.kind))-Number(isFitting(b.kind)));
  const perRow = Math.min(24,stock.length), pitch = Math.min(16,190/Math.max(1,perRow));
  function symbol(kind:string, tone:string) {
    if (kind==="wall") return <path d="M-5 -2H5V2H-5Z" fill={tone}/>;
    if (kind==="fixture") return <rect x="-4" y="-3" width="8" height="6" rx="1" stroke={tone} fill="none" strokeWidth="1.5"/>;
    if (kind==="zone") return <circle r="4" strokeDasharray="2 1" stroke={tone} fill="none" strokeWidth="1.5"/>;
    return <path d="M-3.5 -5H1L3.5 -2.5V5H-3.5Z" fill={tone}/>;
  }
  return <svg viewBox="0 0 210 130" className="fs-mini fs-mini-room" aria-hidden="true">
    <g transform={"translate("+(h+19)+" 14)"} strokeLinejoin="round">
      <path d={"M"+(-h)+" "+(h*.48)+"L"+(w-h)+" "+size*.48+"L"+w+" "+(w*.48)+"v4l-"+h+" "+(h*.48)+"l-"+w+" -"+(w*.48)+"Z"}
        fill={line} opacity=".7"/>
      <g transform="matrix(1 .48 -1 .48 0 0)">
        <rect width={w} height={h} fill="var(--surface-alt)" stroke={line} strokeWidth=".9"/>
        {[.25,.5,.75].map(part=><path key={part} d={"M"+(part*w)+" 0v"+h+"M0 "+part*h+"h"+w}
          stroke={line} opacity=".34" strokeDasharray="1 2"/>)}
        {gap && <rect x={x-(gap==="north" || gap==="south" ? 6 : 1)} y={y-(gap==="east" || gap==="west" ? 6 : 1)}
          width={gap==="east" || gap==="west"?2:12} height={gap==="north" || gap==="south"?2:12} fill="var(--fg)"/>}
      </g>
      {placed.map((m,i)=>{
        const measured=m.w>0 && m.h>0 && m.w<=1 && m.h<=1;
        const dx=m.w*w/2, dy=m.h*h/2;
        const tone=m.active ? ink : line;
        const rise=m.kind==="wall" ? 6 : m.kind==="zone" ? 0 : 3;
        return <g key={i} transform={"translate("+(m.x*w-m.y*h)+" "+((m.x*w+m.y*h)*.48)+")"}>
          {measured ? <>
            <path d={"M"+(-dx-dy)+" "+(.48*(-dx+dy))+"l"+(2*dx)+" "+(.96*dx)+"l"+(2*dy)+" -"+(.96*dy)+
              "v-"+rise+"l-"+(2*dy)+" "+(.96*dy)+"l-"+(2*dx)+" -"+(.96*dx)+"Z"} fill={tone} opacity=".72"/>
            <g transform={"matrix(1 .48 -1 .48 0 -"+rise+")"}>
              <rect x={-dx} y={-dy} width={2*dx} height={2*dy} fill={m.kind==="zone"?"none":tone}
                stroke={tone} strokeWidth="1" strokeDasharray={m.kind==="zone"?"2 1":undefined}/>
              {m.active && <rect x={-dx-2} y={-dy-2} width={2*dx+4} height={2*dy+4} fill="none" stroke="var(--fg)" strokeWidth="1.2"/>}
            </g>
          </> : <>
            <path d="M0 0V-4" stroke={tone} strokeWidth="1.5"/>
            <g transform="translate(0 -7) scale(.8)">{symbol(m.kind,tone)}</g>
            {m.active && <circle cy="-7" r="6" fill="none" stroke="var(--fg)"/>}
          </>}
        </g>;
      })}
    </g>
    {stock.map((m,i)=>{
      const count = Math.min(perRow,stock.length-Math.floor(i/perRow)*perRow);
      const left = 105+(i%perRow-(count-1)/2)*pitch;
      const top = stock.length>24 ? 109+Math.floor(i/perRow)*13 : 114;
      return <g key={i} transform={"translate("+left+" "+top+") scale("+Math.min(1,pitch/15)+")"}>
        {symbol(m.kind,m.active?ink:line)}
        {m.active && <path d="M-5 8H5" stroke="var(--fg)" strokeWidth="2"/>}
      </g>;
    })}
  </svg>;
}

export function AmountThumbnail({ values }: { values:(number|null)[] }) {
  const shown=values.slice(0,12);
  const stride=88/Math.max(1,shown.length), bar=Math.min(13,stride*.7);
  const largest=Math.max(1,...shown.map(v=>Math.abs(v??0)));
  const hasMinus=shown.some(v=>v!==null && v<0);
  const baseline=hasMinus ? 24 : 43;
  return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    <path d={"M4 "+baseline+"h92"} stroke="var(--fg-muted)" strokeWidth=".6"/>
    {shown.map((v,i)=>{
      const height=v===null?4:Math.abs(v)/largest*(baseline-5);
      const left = 6+stride*(i+.5)-bar/2;
      if (v===null) return <circle key={i} cx={left+bar/2} cy={baseline-4} r={1.8}
        stroke="var(--fg-muted)" strokeDasharray="1 1" fill="none"/>;
      return <rect key={i} x={left} y={baseline-(v>=0?height:0)} width={bar}
        height={Math.max(.5,height)} rx={1.1} fill="currentColor"/>;
    })}
  </svg>;
}
