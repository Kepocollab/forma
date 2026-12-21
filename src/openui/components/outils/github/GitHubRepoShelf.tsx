/* G10 · GitHubRepoShelf — Fiche de dépôt GitHub réelle (lecture seule, langages, PR/issues, lien ↗). */
import { useCallback, useRef, useState, type CSSProperties } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import "@/styles/outils-github.css";
import { OutilFrame, anim, clamp, EASE } from "../cadre";
import { LiquidTime } from "../temps/LiquidTime";
import { GitErrorNotice, PresenceBlock, PresenceSlotX, rovingHostProps } from "../git/gitMotionParts";
import { useGitToolState } from "../git/gitShared";
import {
  buildDefaultRepos,
  extractOwnerRepoHint,
  langColor,
  safeGhUrl,
  useLiveGitHubOverview,
  type RepoEntry,
} from "./githubShared";

const schema = z.object({
  repo: z.string().default("portfolio-site"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

interface RepoShelfState {
  readonly activeIdx: number;
  readonly repos: readonly RepoEntry[];
}

const isRepoState = (v: unknown): v is RepoShelfState =>
  Boolean(v && typeof v === "object" && Array.isArray((v as RepoShelfState).repos) && (v as RepoShelfState).repos.length > 0);

const fmtVer = (v: readonly [number, number, number]) => `v${v[0]}.${v[1]}.${v[2]}`;

export const GitHubRepoShelf = defineComponent({
  name: "GitHubRepoShelf",
  description:
    'Read-only GitHub repository overview (live stars, forks, release tag, open PRs/issues, languages, and direct GitHub link). Pass repo, reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const wanted = props.repo.trim().toLowerCase();
    const seedKey = `${wanted}|${lang}`;

    const repoHint = extractOwnerRepoHint(props.repo) ?? props.repo.trim();
    const { data, repo: liveRepo, connectedRepos, activeRepo, selectRepo, loading, error, refresh } = useLiveGitHubOverview(repoHint);

    const fallback = useCallback((): RepoShelfState => {
      const repos = buildDefaultRepos(lang);
      const match = repos.findIndex((r) => r.name.toLowerCase().includes(wanted) || r.id === wanted);
      return { activeIdx: match >= 0 ? match : 0, repos };
    }, [wanted, lang]);

    const [model, commit] = useGitToolState("gh-depot", seedKey, field, readOnly, isRepoState, fallback, !wanted || wanted === "portfolio-site");
    const [notesOpen, setNotesOpen] = useState(false);
    const [hoveredLang, setHoveredLang] = useState<string | null>(null);
    const lastRepoUrlRef = useRef<string | null>(null);
    const lastDescRef = useRef("");
    const lastDemoRef = useRef("");
    const lastConnRef = useRef(connectedRepos);
    const lastSegsRef = useRef<readonly { readonly n: string; readonly pct: number; readonly col: string; readonly offset: number; readonly scaleX: number }[]>([]);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const repoRoving = useRovingHighlight(".gt-tab");
    const switchRoving = useRovingHighlight(".grp-switch");

    const isLive = Boolean(data);
    const idx = clamp(model.activeIdx, 0, model.repos.length - 1);
    const demoRepo = model.repos[idx]!;

    const displayName = isLive ? (data?.repo || liveRepo || demoRepo.name) : demoRepo.name;
    const versionTxt = isLive ? (data?.latestVersion || "—") : fmtVer(demoRepo.version);
    const starsTxt = isLive ? `★ ${data?.stars ?? 0}` : `★ ${demoRepo.stars}`;
    const forksCount = isLive ? (data?.forks ?? 0) : null;
    const workTxt = isLive
      ? `${data?.pulls.length ?? 0} PR · ${data?.openIssues ?? 0} ${fr ? "tickets" : "iss."}`
      : `${demoRepo.prs} PR · ${demoRepo.issues} ${fr ? "bugs" : "iss."}`;

    const langs = isLive
      ? (data?.languages ?? []).slice(0, 5).map((l, i) => ({ n: l.name, pct: l.pct, col: langColor(l.name, i) }))
      : demoRepo.langs;
    const activeLang = hoveredLang && langs.some((l) => l.n === hoveredLang) ? hoveredLang : null;
    const langDenom = Math.max(100, langs.reduce((sum, l) => sum + Math.max(0, l.pct), 0));
    const langGap = langs.length > 1 ? 0.5 : 0;
    let langCursor = 0;
    const langSegs = langs.map((l, i) => {
      const rawPct = (Math.max(0, l.pct) / langDenom) * 100;
      const offset = langCursor;
      langCursor += rawPct;
      const spanPct = Math.max(0.8, rawPct - (i === langs.length - 1 ? 0 : langGap));
      return { ...l, offset, scaleX: spanPct / 100 };
    });

    const checks = data?.checks ?? [];
    const failN = checks.filter((c) => c.conclusion === "failure" || c.conclusion === "timed_out").length;
    const healthLabel = isLive
      ? data?.defaultBranch || "main"
      : demoRepo.health;
    const healthOk = isLive ? failN === 0 : demoRepo.healthOk;

    const repoUrl = safeGhUrl(data?.htmlUrl);
    const demoLabel = loading ? (fr ? "Chargement GitHub…" : "Loading GitHub…") : (fr ? "Démo" : "Demo");
    const showSwitch = isLive && connectedRepos.length > 1;
    if (repoUrl) lastRepoUrlRef.current = repoUrl;
    if (data?.description) lastDescRef.current = data.description;
    if (!isLive) lastDemoRef.current = demoLabel;
    if (showSwitch) lastConnRef.current = connectedRepos;
    if (langSegs.length > 0) lastSegsRef.current = langSegs;
    const shownSegs = langSegs.length > 0 ? langSegs : lastSegsRef.current;

    const onSignature = useCallback(() => {
      rootRef.current?.querySelectorAll<HTMLElement>(".grp-tile").forEach((t, i) => {
        anim(t, [{ transform: "translateY(5px)", opacity: 0.6 }, { transform: "none", opacity: 1 }], { duration: 240, delay: i * 45, easing: EASE.settle });
      });
    }, []);

    return (
      <OutilFrame
        toolId="gh-depot"
        title={fr ? "Fiche de Dépôt" : "Repository Shelf"}
        ink="terra"
        collapsedLabel={`${displayName} · ${versionTxt}`}
        selectedText={`${displayName} · ${versionTxt} · ${starsTxt} · ${workTxt}`}
        onSignature={onSignature}
      >
        <div ref={rootRef} {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-gh-depot">
          <div>
            <PresenceBlock open={showSwitch} innerClassName="pb-3">
              <div className="gt-tabs forma-roving-host" {...rovingHostProps(switchRoving)}>
                <RovingPill style={switchRoving.pillStyle} />
                {(showSwitch ? connectedRepos : lastConnRef.current).map((r) => (
                  <button key={r.fullName} type="button" className="gt-tab grp-switch" aria-pressed={activeRepo === r.fullName} onClick={() => selectRepo(r.fullName)}>{r.name}</button>
                ))}
              </div>
            </PresenceBlock>
            <div className="gt-top">
            {isLive ? (
              <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                <h3 className="ttl truncate" data-ink="">{displayName}</h3>
                <PresenceBlock open={Boolean(data?.description)}>
                  <p className="m-0 text-[12px] text-[var(--fg-muted)] line-clamp-2">{data?.description || lastDescRef.current}</p>
                </PresenceBlock>
              </div>
            ) : (
              <div className="flex flex-col gap-1 min-w-0 flex-1">
                <div className="gt-tabs forma-roving-host" {...rovingHostProps(repoRoving)}>
                  <RovingPill style={repoRoving.pillStyle} />
                  {model.repos.map((r, i) => (
                    <button key={r.id} type="button" className="gt-tab" aria-pressed={i === idx} onClick={() => commit({ ...model, activeIdx: i })}>
                      {r.name}
                    </button>
                  ))}
                </div>
                <span className="gtm-sub">{demoLabel || lastDemoRef.current}</span>
              </div>
            )}
            <span className={`gt-badge ${healthOk ? "is-ok" : "is-err"}`}>{healthLabel}</span>
          </div>
          </div>

          <div className="flex flex-col">
          <div className="grp-tiles">
            <div className="grp-tile" data-sk="struct">
              <span className="sec">{fr ? "Version" : "Release"}</span>
              <span className="grp-val is-ink num truncate" data-role="verVal">
                <LiquidTime text={versionTxt} running={false} done={false} />
              </span>
            </div>
            <div className="grp-tile" data-sk="struct">
              <span className="sec">{fr ? "Étoiles" : "Stars"}</span>
              <span className="grp-val num truncate" data-role="starVal">
                <LiquidTime text={starsTxt} running={false} done={false} />
              </span>
              <PresenceBlock open={forksCount !== null}>
                <span className="text-[12px] text-[var(--fg-muted)] num">{forksCount ?? 0} forks</span>
              </PresenceBlock>
            </div>
            <div className="grp-tile" data-sk="struct">
              <span className="sec">{fr ? "En cours" : "Open"}</span>
              <span className="grp-val num truncate" data-role="workVal">
                <LiquidTime text={workTxt} running={false} done={false} />
              </span>
            </div>
          </div>

          <PresenceBlock open={langSegs.length > 0} innerClassName="pt-3">
            <div className="grp-lang" data-ink="" onPointerLeave={() => setHoveredLang(null)}>
              <div className="grp-bar">
                {shownSegs.map((l) => (
                  <span key={l.n} className="grp-seg" data-active={activeLang === l.n ? "true" : undefined} data-muted={activeLang !== null && activeLang !== l.n ? "true" : undefined}
                    style={{ background: l.col, "--seg-x": `${l.offset.toFixed(3)}%`, "--seg-sx": l.scaleX.toFixed(4) } as CSSProperties}
                    onPointerEnter={() => setHoveredLang(l.n)} onPointerLeave={() => setHoveredLang((cur) => (cur === l.n ? null : cur))} />
                ))}
              </div>
              <div className="grp-leg">
                {shownSegs.map((l) => (
                  <button key={l.n} type="button" className="grp-lkey num" data-active={activeLang === l.n ? "true" : undefined} data-muted={activeLang !== null && activeLang !== l.n ? "true" : undefined}
                    onPointerEnter={() => setHoveredLang(l.n)} onPointerLeave={() => setHoveredLang((cur) => (cur === l.n ? null : cur))}
                    onFocus={() => setHoveredLang(l.n)} onBlur={() => setHoveredLang((cur) => (cur === l.n ? null : cur))}
                    onClick={() => setHoveredLang((cur) => (cur === l.n ? null : l.n))}>
                    <i className="grp-ldash" style={{ background: l.col }} />
                    {l.n} {fr ? `${l.pct}\u00A0%` : `${l.pct}%`}
                  </button>
                ))}
              </div>
            </div>
          </PresenceBlock>
          </div>

          <div className="grp-tail">
            <PresenceBlock open={!isLive}>
              <div className={`grp-drawer${notesOpen ? " is-open" : ""}`} aria-hidden={!notesOpen} inert={!notesOpen}>
                <div>
                  <div className="grp-dbox">
                    <span className="sec">{fr ? "Aperçu démo" : "Demo notes"}</span>
                    <ul className="grp-notes">
                      {demoRepo.notes.map((n) => <li key={n}>{n}</li>)}
                    </ul>
                  </div>
                </div>
              </div>
            </PresenceBlock>
            <GitErrorNotice error={error} />

            <div className="grp-foot">
              <button type="button" className="chip" disabled={loading} aria-busy={loading} onClick={refresh}>
                {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
              </button>
              <div className="flex items-center gap-2">
                <PresenceSlotX open={Boolean(repoUrl)}>
                  <a href={repoUrl ?? lastRepoUrlRef.current ?? "#"} target="_blank" rel="noopener noreferrer" className="btn-primary no-underline">
                    {fr ? "Voir sur GitHub ↗" : "Open on GitHub ↗"}
                  </a>
                </PresenceSlotX>
                <PresenceSlotX open={!repoUrl}>
                  <button type="button" className="chip" aria-expanded={notesOpen} onClick={() => setNotesOpen((o) => !o)}>
                    {notesOpen ? (fr ? "Masquer notes" : "Hide notes") : (fr ? "Notes démo" : "Demo notes")}
                  </button>
                </PresenceSlotX>
              </div>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
