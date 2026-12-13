import { isFitting } from "@/openui/components/instruments/spatialModel";
import type { ToolPlot } from "@/engine/homePreviewInstruments";

const BLOCK_PALETTE = ["var(--cyan)", "var(--violet)", "var(--positive)", "var(--warning)"] as const;

function blockTone(kind: string, index: number): string {
  if (kind === "wall") return "var(--violet)";
  if (kind === "fixture") return "var(--warning)";
  if (kind === "zone") return "var(--positive)";
  return BLOCK_PALETTE[index % BLOCK_PALETTE.length]!;
}

// An unconfirmed position is only a working suggestion. Never draw it as a footprint at home.
export function RoomThumbnail({ room }: { room: Extract<ToolPlot, { type: "spatial" }> }) {
  const size = 172, w = (size * room.aspect) / (room.aspect + 1), h = size - w;
  const gap = room.door?.slice(5);
  const x = gap === "west" ? 0 : gap === "east" ? w : w / 2;
  const y = gap === "north" ? 0 : gap === "south" ? h : h / 2;
  const placed = room.marks
    .filter((m) => m.placed)
    .sort((a, b) => Number(a.active) - Number(b.active) || (a.x - b.x) * w + (a.y - b.y) * h);
  const stock = room.marks
    .filter((m) => !m.placed)
    .sort((a, b) => Number(isFitting(a.kind)) - Number(isFitting(b.kind)));
  const perRow = Math.min(24, stock.length), pitch = Math.min(16, 190 / Math.max(1, perRow));

  function symbol(kind: string, tone: string) {
    if (kind === "wall") return <path d="M-5 -2H5V2H-5Z" fill={tone} />;
    if (kind === "fixture") return <rect x="-4" y="-3" width="8" height="6" rx="1" stroke={tone} fill="none" strokeWidth="1.5" />;
    if (kind === "zone") return <circle r="4" strokeDasharray="2 1" stroke={tone} fill="none" strokeWidth="1.5" />;
    return <path d="M-3.5 -5H1L3.5 -2.5V5H-3.5Z" fill={tone} />;
  }

  return (
    <svg viewBox="0 0 210 130" className="fs-mini fs-mini-room" aria-hidden="true">
      <defs>
        <linearGradient id="fs-room-floor-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.16" />
          <stop offset="52%" stopColor="var(--surface-alt)" stopOpacity="0.96" />
          <stop offset="100%" stopColor="var(--violet)" stopOpacity="0.16" />
        </linearGradient>
      </defs>
      <g transform={"translate(" + (h + 19) + " 14)"} strokeLinejoin="round">
        <path
          d={"M" + -h + " " + h * 0.48 + "L" + (w - h) + " " + size * 0.48 + "L" + w + " " + w * 0.48 + "v5l-" + h + " " + h * 0.48 + "l-" + w + " -" + w * 0.48 + "Z"}
          fill="var(--surface)"
          stroke="var(--line-strong)"
          strokeWidth=".85"
        />
        <g transform="matrix(1 .48 -1 .48 0 0)">
          <rect width={w} height={h} fill="url(#fs-room-floor-grad)" stroke="var(--signal)" strokeOpacity=".65" strokeWidth="1.1" />
          {[0.25, 0.5, 0.75].map((part) => (
            <path
              key={part}
              d={"M" + part * w + " 0v" + h + "M0 " + part * h + "h" + w}
              stroke="var(--cyan)"
              opacity=".28"
              strokeWidth=".65"
              strokeDasharray="1.5 2"
            />
          ))}
          {gap && (
            <g>
              <rect
                x={x - (gap === "north" || gap === "south" ? 7 : 1.5)}
                y={y - (gap === "east" || gap === "west" ? 7 : 1.5)}
                width={gap === "east" || gap === "west" ? 3 : 14}
                height={gap === "north" || gap === "south" ? 3 : 14}
                rx="1.5"
                fill="none"
                stroke="var(--positive)"
                strokeOpacity=".42"
                strokeWidth="2.8"
              />
              <rect
                x={x - (gap === "north" || gap === "south" ? 6 : 1)}
                y={y - (gap === "east" || gap === "west" ? 6 : 1)}
                width={gap === "east" || gap === "west" ? 2 : 12}
                height={gap === "north" || gap === "south" ? 2 : 12}
                rx="1"
                fill="var(--positive)"
              />
            </g>
          )}
        </g>
        {placed.map((m, i) => {
          const measured = m.w > 0 && m.h > 0 && m.w <= 1 && m.h <= 1;
          const dx = (m.w * w) / 2, dy = (m.h * h) / 2;
          const tone = blockTone(m.kind, i);
          const rise = m.kind === "wall" ? 6.5 : m.kind === "zone" ? 0 : 4.2;
          return (
            <g key={i} transform={"translate(" + (m.x * w - m.y * h) + " " + (m.x * w + m.y * h) * 0.48 + ")"}>
              {measured ? (
                <>
                  <path
                    d={"M" + (-dx - dy) + " " + 0.48 * (-dx + dy) + "l" + 2 * dx + " " + 0.96 * dx + "l" + 2 * dy + " -" + 0.96 * dy + "v-" + rise + "l-" + 2 * dy + " " + 0.96 * dy + "l-" + 2 * dx + " -" + 0.96 * dx + "Z"}
                    fill={tone}
                    opacity={m.active ? 0.62 : 0.42}
                  />
                  <g transform={"matrix(1 .48 -1 .48 0 -" + rise + ")"}>
                    {m.active && (
                      <rect
                        x={-dx - 2.5}
                        y={-dy - 2.5}
                        width={2 * dx + 5}
                        height={2 * dy + 5}
                        rx="1.5"
                        fill="none"
                        stroke="var(--cyan)"
                        strokeOpacity=".44"
                        strokeWidth="2.8"
                      />
                    )}
                    <rect
                      x={-dx}
                      y={-dy}
                      width={2 * dx}
                      height={2 * dy}
                      fill={m.kind === "zone" ? "none" : tone}
                      fillOpacity={m.active ? 0.92 : 0.72}
                      stroke={m.active ? "var(--fg)" : tone}
                      strokeWidth={m.active ? "1.1" : "0.95"}
                      strokeDasharray={m.kind === "zone" ? "2 1" : undefined}
                    />
                  </g>
                </>
              ) : (
                <>
                  {m.active && <circle cy="-7" r="7.5" fill="none" stroke="var(--cyan)" strokeOpacity=".38" strokeWidth="2.6" />}
                  <path d="M0 0V-4.5" stroke={tone} strokeWidth="1.6" />
                  <g transform="translate(0 -7) scale(.82)">{symbol(m.kind, tone)}</g>
                  {m.active && <circle cy="-7" r="6" fill="none" stroke="var(--fg)" strokeWidth="1.1" />}
                </>
              )}
            </g>
          );
        })}
      </g>
      {stock.map((m, i) => {
        const count = Math.min(perRow, stock.length - Math.floor(i / perRow) * perRow);
        const left = 105 + ((i % perRow) - (count - 1) / 2) * pitch;
        const top = stock.length > 24 ? 109 + Math.floor(i / perRow) * 13 : 114;
        const tone = m.active ? "var(--cyan)" : blockTone(m.kind, i);
        return (
          <g key={i} transform={"translate(" + left + " " + top + ") scale(" + Math.min(1, pitch / 15) + ")"} opacity={m.active ? 1 : 0.78}>
            {symbol(m.kind, tone)}
            {m.active && <path d="M-5 8H5" stroke="var(--cyan)" strokeWidth="2" strokeLinecap="round" />}
          </g>
        );
      })}
    </svg>
  );
}

export function AmountThumbnail({ values }: { values: (number | null)[] }) {
  const shown = values.slice(0, 12);
  const stride = 88 / Math.max(1, shown.length), bar = Math.min(13, stride * 0.7);
  const largest = Math.max(1, ...shown.map((v) => Math.abs(v ?? 0)));
  const hasMinus = shown.some((v) => v !== null && v < 0);
  const baseline = hasMinus ? 24 : 43;
  return (
    <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
      <path d={"M4 " + baseline + "h92"} stroke="var(--line-strong)" strokeWidth=".7" />
      {shown.map((v, i) => {
        const height = v === null ? 4 : (Math.abs(v) / largest) * (baseline - 5);
        const left = 6 + stride * (i + 0.5) - bar / 2;
        if (v === null) {
          return <circle key={i} cx={left + bar / 2} cy={baseline - 4} r={1.8} stroke="var(--fg-muted)" strokeDasharray="1 1" fill="none" />;
        }
        return (
          <rect
            key={i}
            x={left}
            y={baseline - (v >= 0 ? height : 0)}
            width={bar}
            height={Math.max(0.5, height)}
            rx={1.5}
            fill={v < 0 ? "var(--prism-warm)" : "currentColor"}
            fillOpacity={0.88}
          />
        );
      })}
    </svg>
  );
}
