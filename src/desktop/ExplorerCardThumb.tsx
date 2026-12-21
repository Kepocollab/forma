import { useEffect, useId, useRef, useState, type JSX } from "react";
import { Globe } from "lucide-react";
import type { DesktopFileNode } from "./desktopTypes";

export type MdBlock =
  | { kind: "h1" | "h2"; text: string }
  | { kind: "task"; done: boolean; text: string }
  | { kind: "bullet" | "rule" | "p"; text: string };

export function parseMarkdown(source: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  const flush = (): void => {
    if (para.length > 0) {
      blocks.push({ kind: "p", text: para.join("\n") });
      para = [];
    }
  };
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (line.startsWith("## ")) { flush(); blocks.push({ kind: "h2", text: line.slice(3) }); }
    else if (line.startsWith("# ")) { flush(); blocks.push({ kind: "h1", text: line.slice(2) }); }
    else if (/^[-*] \[[ xX]\]/.test(line)) { flush(); blocks.push({ kind: "task", done: /\[[xX]\]/.test(line.slice(0, 6)), text: line.slice(6).trim() }); }
    else if (/^[-*] /.test(line)) { flush(); blocks.push({ kind: "bullet", text: line.slice(2) }); }
    else if (/^-{3,}$/.test(line)) { flush(); blocks.push({ kind: "rule", text: "" }); }
    else para.push(line);
  }
  flush();
  return blocks;
}

export interface CsvTable { headers: string[]; rows: string[][]; }

export function parseCsv(source: string): CsvTable {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const cells = (line: string): string[] => line.match(/"[^"]*"|[^,;\t]+/g)?.map((cell) => cell.trim().replace(/^"|"$/g, "")) ?? [];
  const [first, ...rest] = lines;
  return { headers: first ? cells(first) : [], rows: rest.map(cells) };
}

export interface PdfSection { heading: string; lines: string[]; }
export interface PdfDoc { title: string; subtitle: string; sections: PdfSection[]; }

export function parsePdf(source: string | undefined): PdfDoc {
  const lines = (source ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const title = lines[0] ?? "Document";
  const hasSub = Boolean(lines[1] && !/^\d+[.)]\s/.test(lines[1]));
  const subtitle = hasSub ? lines[1] ?? "" : "";
  const sections: PdfSection[] = [];
  for (const line of lines.slice(hasSub ? 2 : 1)) {
    if (/^\d+[.)]\s/.test(line)) sections.push({ heading: line, lines: [] });
    else {
      const last = sections[sections.length - 1];
      if (last) last.lines.push(line);
      else sections.push({ heading: "", lines: [line] });
    }
  }
  return { title, subtitle, sections };
}

export function urlPreviewParts(url: string | undefined, name: string): { host: string; path: string; title: string } {
  const title = name.replace(/\.url$/i, "").replace(/_/g, " ");
  try {
    const parsed = new URL(url ?? "");
    return { host: parsed.host.replace(/^www\./, ""), path: parsed.pathname === "/" ? "" : parsed.pathname, title };
  } catch {
    return { host: url ?? "", path: "", title };
  }
}

export function BloomArtwork({ variant }: { variant: "light" | "dark" }): JSX.Element {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const light = variant === "light";
  const p = light
    ? ["#fffdf9", "#d8c7ad", "var(--ink-steel, #1e5a78)", "#153a4d"]
    : ["#f5e4c3", "var(--ink-amber, #e9a84c)", "var(--ink-iris, #e2825e)", "#2a1e16"];
  return (
    <svg className="wd-ex-art" viewBox="0 0 600 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`bg${uid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={light ? "var(--bg-canvas, #faf7f2)" : "var(--bg-canvas, #12110f)"} /><stop offset=".58" stopColor={light ? "var(--surface-alt, #f3eee5)" : "#211c16"} /><stop offset="1" stopColor={light ? "#e6dccd" : "#0c0b09"} /></linearGradient>
        <radialGradient id={`pet${uid}`} cx=".32" cy=".26" r=".9"><stop offset="0" stopColor={p[0]} /><stop offset=".36" stopColor={p[1]} /><stop offset=".74" stopColor={p[2]} /><stop offset="1" stopColor={p[3]} /></radialGradient>
        <radialGradient id={`halo${uid}`} cx=".5" cy=".5" r=".5"><stop offset="0" stopColor={light ? "#fffdf9" : "var(--ink-amber, #e9a84c)"} stopOpacity=".88" /><stop offset=".48" stopColor={p[1]} stopOpacity=".28" /><stop offset="1" stopColor={p[2]} stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="600" height="450" fill={`url(#bg${uid})`} />
      <g stroke={light ? "#b7aa98" : "var(--fg-muted, #a9a094)"} strokeWidth="1" opacity={light ? ".42" : ".26"}>
        {[90, 180, 270, 360].map((y) => <line key={y} x1="0" y1={y} x2="600" y2={y} opacity=".4" />)}
        {[120, 240, 360, 480].map((x) => <line key={x} x1={x} y1="0" x2={x} y2="450" opacity=".3" />)}
      </g>
      <circle cx="300" cy="222" r="196" fill={`url(#halo${uid})`} />
      <circle cx="300" cy="222" r="148" fill="none" stroke={light ? "#fffdf9" : "var(--ink-amber, #e9a84c)"} strokeOpacity=".58" strokeWidth="1.4" />
      <circle cx="300" cy="222" r="172" fill="none" stroke={light ? "var(--ink-steel, #1e5a78)" : "var(--ink-steel, #6cb4d9)"} strokeOpacity=".42" strokeWidth="1" strokeDasharray="2 8" />
      <g transform="translate(300 222)">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, index) => (
          <ellipse key={deg} rx="44" ry="108" fill={`url(#pet${uid})`} opacity={light ? (index % 2 ? 0.62 : 0.82) : (index % 2 ? 0.55 : 0.78)} transform={`rotate(${deg}) translate(0 -66)`} />
        ))}
        <circle r="37" fill={light ? "#fffdf9" : "var(--fg, #f5f1e9)"} /><circle r="21" fill={p[1]} opacity=".72" /><circle r="8" fill={p[3]} />
      </g>
      <g fill={light ? "var(--ink-steel, #1e5a78)" : "var(--ink-amber, #e9a84c)"} opacity=".8"><circle cx="104" cy="96" r="3" /><circle cx="498" cy="122" r="2.4" /><circle cx="128" cy="358" r="2.2" /><circle cx="476" cy="344" r="3.2" /><circle cx="432" cy="64" r="1.8" /></g>
      <g stroke={light ? "#fffdf9" : "var(--ink-amber, #e9a84c)"} strokeOpacity=".55" strokeWidth="1.2" fill="none"><path d="M40 54h22M40 54v22M560 396h-22M560 396v-22" /></g>
    </svg>
  );
}

export function WireframeArtwork(): JSX.Element {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg className="wd-ex-art" viewBox="0 0 600 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs><pattern id={`dots${uid}`} width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1.1" fill="var(--line-strong, #c6bcb0)" /></pattern></defs>
      <rect width="600" height="450" fill="var(--surface-alt, #f3eee5)" /><rect width="600" height="450" fill={`url(#dots${uid})`} opacity=".7" />
      <g transform="translate(64 56)">
        <rect x="6" y="8" width="470" height="336" rx="16" fill="var(--fg, #181613)" opacity=".14" />
        <rect width="470" height="340" rx="14" fill="var(--surface, #fffdf9)" stroke="var(--line-strong, #b8ad9f)" strokeWidth="2" />
        <path d="M14 0h442a14 14 0 0 1 14 14v24H0V14A14 14 0 0 1 14 0Z" fill="var(--surface-alt, #eae3d7)" stroke="var(--line-strong, #b8ad9f)" strokeWidth="2" />
        <circle cx="22" cy="19" r="4.5" fill="var(--ink-amber, #b45309)" /><circle cx="37" cy="19" r="4.5" fill="var(--line-strong, #cbc1b4)" /><circle cx="52" cy="19" r="4.5" fill="var(--line-strong, #cbc1b4)" />
        <rect x="78" y="11" width="150" height="16" rx="8" fill="var(--surface, #fffdf9)" stroke="var(--line-strong, #cbc1b4)" strokeWidth="1.5" />
        <rect x="16" y="54" width="96" height="270" rx="9" fill="var(--bg-canvas, #faf7f2)" stroke="var(--line-strong, #d2c8ba)" strokeWidth="1.5" />
        {[0, 1, 2, 3, 4].map((row) => <g key={row}><rect x="28" y={70 + row * 30} width="10" height="10" rx="3" fill={row === 1 ? "var(--ink-steel, #1e5a78)" : "var(--line-strong, #d2c8ba)"} /><rect x="46" y={72 + row * 30} width={row === 1 ? 48 : 38} height="6" rx="3" fill={row === 1 ? "var(--ink-steel, #1e5a78)" : "var(--line-strong, #d2c8ba)"} opacity={row === 1 ? 0.85 : 1} /></g>)}
        <rect x="128" y="54" width="326" height="270" rx="10" fill="var(--surface, #fffdf9)" stroke="var(--line-strong, #d2c8ba)" strokeWidth="1.5" />
        <rect x="146" y="72" width="116" height="10" rx="5" fill="var(--fg, #181613)" opacity=".85" /><rect x="146" y="90" width="168" height="6" rx="3" fill="var(--line-strong, #cbc1b4)" />
        <rect x="146" y="112" width="290" height="92" rx="8" fill="var(--surface-alt, #eee8de)" stroke="var(--line-strong, #c6bcb0)" strokeWidth="1.5" />
        <path d="M154 196l76-58 58 42 44-32 96 66" fill="none" stroke="var(--ink-steel, #1e5a78)" strokeWidth="2" strokeLinejoin="round" opacity=".72" />
        <rect x="146" y="220" width="132" height="84" rx="8" fill="var(--surface, #fffdf9)" stroke="var(--ink-steel, #1e5a78)" strokeWidth="2" />
        <rect x="160" y="234" width="36" height="6" rx="3" fill="var(--ink-steel, #1e5a78)" /><rect x="160" y="248" width="94" height="5" rx="2.5" fill="var(--line-strong, #d2c8ba)" /><rect x="160" y="260" width="72" height="5" rx="2.5" fill="var(--line-strong, #d2c8ba)" /><rect x="160" y="278" width="42" height="12" rx="6" fill="var(--ink-steel, #1e5a78)" opacity=".85" />
        <rect x="292" y="220" width="144" height="84" rx="8" fill="var(--surface, #fffdf9)" stroke="var(--line-strong, #d2c8ba)" strokeWidth="1.5" strokeDasharray="5 4" />
        <rect x="308" y="236" width="28" height="6" rx="3" fill="var(--fg-muted, #5c554c)" opacity=".55" /><rect x="308" y="250" width="104" height="5" rx="2.5" fill="var(--line-strong, #d2c8ba)" opacity=".7" /><rect x="308" y="262" width="80" height="5" rx="2.5" fill="var(--line-strong, #d2c8ba)" opacity=".7" />
        <rect x="446" y="146" width="58" height="44" rx="7" fill="var(--warning-soft, rgba(180, 83, 9, 0.14))" stroke="var(--ink-amber, #b45309)" strokeWidth="2" /><path d="M458 160h34M458 170h24" stroke="var(--ink-amber, #b45309)" strokeWidth="2.5" strokeLinecap="round" />
        <g stroke="var(--fg-muted, #5c554c)" strokeWidth="1.5" fill="none"><path d="M0 -18h470M0 -24v12M470 -24v12" /><path d="M492 0v340M486 0h12M486 340h12" /></g>
        <g fill="var(--fg-muted, #5c554c)" fontFamily="var(--font-sans)" fontSize="12" fontWeight="600" style={{ fontVariantNumeric: "tabular-nums" }}><text x="222" y="-26">1440</text><text x="504" y="174" transform="rotate(90 504 174)">960</text></g>
      </g>
      <path d="M412 306l22 44 9-17 18-4-27-17z" fill="var(--fg, #181613)" stroke="var(--surface, #fffdf9)" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

export function PngArtwork({ node }: { node: DesktopFileNode }): JSX.Element {
  const art = node.art ?? (node.id === "pic-wireframe" ? "wireframe" : node.id === "pic-bloom-dark" ? "bloom-dark" : "bloom-light");
  return art === "wireframe" ? <WireframeArtwork /> : <BloomArtwork variant={art === "bloom-dark" ? "dark" : "light"} />;
}

function HtmlThumb({ html, name }: { html: string; name: string }): JSX.Element {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(160);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (): void => {
      const next = Math.round((el.clientWidth || 160) * 2) / 2;
      setWidth((prev) => (Math.abs(prev - next) > 0.4 ? next : prev));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="wd-ex-thumb-html" ref={boxRef}>
      <iframe title={`${name} — aperçu`} tabIndex={-1} aria-hidden="true" sandbox="allow-scripts" srcDoc={html} style={{ transform: `scale(${width / 600})` }} />
    </div>
  );
}

function MiniMd({ source }: { source: string }): JSX.Element {
  const blocks = parseMarkdown(source);
  const title = blocks.find((block) => block.kind === "h1")?.text ?? "Nouvelle note";
  const rows = blocks.filter((block) => block.kind !== "h1" && block.kind !== "rule").slice(0, 7);
  return (
    <div className="wd-ex-mini-sheet">
      <span className="wd-ex-mini-title">{title}</span>
      {rows.map((block, index) => block.kind === "h2" ? <span key={index} className="wd-ex-mini-h">{block.text}</span>
        : block.kind === "task" ? <span key={index} className="wd-ex-mini-line" data-done={block.done}><i className="wd-ex-mini-check" />{block.text}</span>
        : block.kind === "bullet" ? <span key={index} className="wd-ex-mini-line"><i className="wd-ex-mini-dot" />{block.text}</span>
        : <span key={index} className="wd-ex-mini-p">{block.text}</span>)}
      {rows.length === 0 && <><span className="wd-ex-mini-skeleton" /><span className="wd-ex-mini-skeleton is-short" /></>}
    </div>
  );
}

function MiniTxt({ source }: { source: string }): JSX.Element {
  const lines = source.split(/\r?\n/).map((line) => line.trimEnd()).filter((line) => line.trim().length > 0).slice(0, 9);
  return (
    <div className="wd-ex-mini-sheet wd-ex-mini-mono">
      {lines.length > 0 ? lines.map((line, index) => <span key={index} className={index === 0 ? "wd-ex-mini-title" : "wd-ex-mini-line-text"}>{line}</span>)
        : <><span className="wd-ex-mini-skeleton" /><span className="wd-ex-mini-skeleton is-short" /></>}
    </div>
  );
}

function MiniCsv({ source }: { source: string }): JSX.Element {
  const table = parseCsv(source);
  return (
    <div className="wd-ex-mini-sheet wd-ex-mini-sheet-table">
      <table className="wd-ex-mini-table">
        <thead><tr>{table.headers.slice(0, 5).map((cell, index) => <th key={index}>{cell}</th>)}</tr></thead>
        <tbody>{table.rows.slice(0, 5).map((row, rowIndex) => <tr key={rowIndex}>{row.slice(0, 5).map((cell, cellIndex) => <td key={cellIndex} className={/^[+-]?[\d\s.,]+(?:€|%)?$/.test(cell) ? "is-num" : undefined}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function MiniPdf({ source }: { source: string }): JSX.Element {
  const doc = parsePdf(source);
  return (
    <div className="wd-ex-mini-sheet">
      <span className="wd-ex-mini-kicker">PDF</span>
      <span className="wd-ex-mini-title">{doc.title}</span>
      {doc.subtitle && <span className="wd-ex-mini-p">{doc.subtitle}</span>}
      <i className="wd-ex-mini-rule" />
      {doc.sections.slice(0, 3).map((section, index) => (
        <span key={index} className="wd-ex-mini-pdf-sec">
          <b>{section.heading}</b>
          {section.lines.slice(0, 1).map((line, lineIndex) => <em key={lineIndex}>{line}</em>)}
        </span>
      ))}
    </div>
  );
}

function MiniUrl({ node }: { node: DesktopFileNode }): JSX.Element {
  const { host, title } = urlPreviewParts(node.url, node.name);
  return (
    <div className="wd-ex-mini-sheet wd-ex-mini-url">
      <span className="wd-ex-mini-browser" aria-hidden="true"><i /><i /><i /></span>
      <span className="wd-ex-mini-url-ico"><Globe size={15} strokeWidth={1.8} /></span>
      <span className="wd-ex-mini-title">{title}</span>
      <span className="wd-ex-mini-p">{host}</span>
    </div>
  );
}

export function ExplorerCardThumb({ node }: { node: DesktopFileNode }): JSX.Element {
  const ext = node.ext ?? "txt";
  switch (ext) {
    case "html": return <div className="wd-ex-thumb" data-ext="html"><HtmlThumb html={node.content ?? ""} name={node.name} /></div>;
    case "png": return <div className="wd-ex-thumb" data-ext="png"><PngArtwork node={node} /></div>;
    case "md": return <div className="wd-ex-thumb" data-ext="md"><MiniMd source={node.content ?? ""} /></div>;
    case "csv": return <div className="wd-ex-thumb" data-ext="csv"><MiniCsv source={node.content ?? ""} /></div>;
    case "pdf": return <div className="wd-ex-thumb" data-ext="pdf"><MiniPdf source={node.content ?? ""} /></div>;
    case "url": return <div className="wd-ex-thumb" data-ext="url"><MiniUrl node={node} /></div>;
    default: return <div className="wd-ex-thumb" data-ext="txt"><MiniTxt source={node.content ?? ""} /></div>;
  }
}
