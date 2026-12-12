/** The empty atelier shows materials, not sample data or a suggested action. */
export function WorkshopMark() {
  return <svg className="fs-workshop-mark" viewBox="0 0 258 174" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="workshop-edge" x1="25" y1="17" x2="224" y2="137" gradientUnits="userSpaceOnUse">
        <stop stopColor="var(--fg)" stopOpacity=".33"/><stop offset="1" stopColor="var(--fg)" stopOpacity=".075"/>
      </linearGradient>
    </defs>
    <path d="M25 121 150 156M25 133 150 168M41 113 166 148M213 72 234 78"
      stroke="var(--fg-muted)" strokeOpacity=".24" strokeDasharray="2 5"/>
    <g className="fs-workshop-base">
      <path d="M38 104 113 62Q122 56 135 59l84 23q18 5 1 17l-74 43q-10 6-24 2l-77-22q-23-6-7-18Z"
        fill="var(--surface-alt)" stroke="url(#workshop-edge)" strokeWidth="1.3"/>
      <path d="m50 119 73 21q11 4 22-2l75-43" stroke="var(--fg)" opacity=".15" strokeWidth="2"/>
    </g>
    <g className="fs-workshop-sheet">
      <path d="M34 79 111 36q11-6 24-2l83 23q13 4 0 12l-76 44q-10 6-24 2L38 92q-15-5-4-13Z"
        fill="var(--surface-hover)" stroke="url(#workshop-edge)" strokeWidth="1.2"/>
      <path d="M41 90l76 21q16 5 26-1l72-42" stroke="var(--fg)" opacity=".11" strokeWidth="2"/>
      <path d="m61 82 56 16 75-42M72 75l55 15M87 67l55 15M103 58l55 15M118 50l54 15"
        stroke="var(--fg-muted)" opacity=".37" strokeWidth="1" strokeLinecap="round"/>
      <g data-ink="amber" stroke="var(--ink-data)" strokeLinecap="round">
        <path d="m92 88v-24m6 22V72m6 12V75" strokeWidth="3.5"/>
        <path d="m84 63 8-4 8 2-8 5-8-3Z" fill="var(--ink-data)" strokeWidth="1"/>
      </g>
      <g data-ink="steel" stroke="var(--ink-data)" strokeLinecap="round">
        <path d="m107 71 20-11m-14 16 15-8m-7 12 20-11" strokeWidth="2.8"/>
        <circle cx="128" cy="59.5" r="2" fill="var(--ink-data)"/>
      </g>
      <path d="m129 61 19-11 20 5-19 11-20-5Z" data-ink="iris"
        fill="color-mix(in srgb,var(--ink-data) 26%,var(--surface-alt))" stroke="var(--ink-data)" strokeWidth="1.6" strokeLinejoin="round"/>
      <path d="M167 77c-8-12-3-18 3-17 8 2 6 10-3 17Z" data-ink="teal"
        stroke="var(--ink-data)" fill="color-mix(in srgb,var(--ink-data) 22%,var(--surface-alt))" strokeWidth="2" strokeLinejoin="round"/>
      <circle cx="169" cy="65" r="2" data-ink="teal" fill="var(--ink-data)"/>
    </g>
    <g className="fs-workshop-handle">
      <path d="m130 54 19-11 20 5-19 11-20-5Z" fill="var(--surface-alt)" stroke="var(--fg)" strokeOpacity=".22" strokeLinejoin="round"/>
      <path d="m141 53 12-7" stroke="var(--fg-muted)" strokeWidth="2" strokeLinecap="round"/>
      <path d="M151 41V24m-4 5 4-5 4 5" stroke="var(--fg-muted)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
  </svg>;
}
