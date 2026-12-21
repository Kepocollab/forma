/* G08 · GitHubIssuesBoard — Porte-fiches tickets GitHub réels (lecture seule, filtre & lien direct ↗). */
import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import "@/styles/outils-github.css";
import { OutilFrame, SmoothHeight, anim, EASE, flip } from "../cadre";
import { GitErrorNotice, PresenceBlock, PresenceSlotX, rovingHostProps } from "../git/gitMotionParts";
import { useGitToolState } from "../git/gitShared";
import {
  buildDefaultIssues,
  extractOwnerRepoHint,
  fmtGhDate,
  safeGhUrl,
  useLiveGitHubOverview,
} from "./githubShared";

const schema = z.object({
  title: z.string().default("Tickets ouverts"),
  items: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

interface IssuesState {
  readonly filter: "all" | "urgent";
}

interface ViewIssue {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
  readonly author: string;
  readonly updatedAt: string;
  readonly url: string | null;
  readonly urgent: boolean;
  readonly note: string;
}

const URGENT_RX = /\b(?:urgent|critical|blocker|bug|high|p0|p1|security)\b/i;
const LEADING_ISSUE_RX = /^\s*#(\d+)(?:\s*[·:—–-]\s*|\s+)(.+)$/;
const isIssuesState = (v: unknown): v is IssuesState =>
  Boolean(v && typeof v === "object" && ((v as IssuesState).filter === "all" || (v as IssuesState).filter === "urgent"));

function parseDemoIssue(rawTitle: string, fallbackNum: number): { readonly num: number; readonly title: string } {
  const m = LEADING_ISSUE_RX.exec(rawTitle);
  if (!m) return { num: fallbackNum, title: rawTitle };
  const num = Number.parseInt(m[1]!, 10);
  const title = m[2]!.trim();
  return Number.isFinite(num) && title ? { num, title } : { num: fallbackNum, title: rawTitle };
}

export const GitHubIssuesBoard = defineComponent({
  name: "GitHubIssuesBoard",
  description:
    'Read-only GitHub issues board with live repo issues, client-side label/urgent filtering, and direct GitHub links. Pass title, optional items[], reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const rawItems = Array.isArray(props.items) ? props.items : [];
    const title = props.title.trim() || (fr ? "Tickets ouverts" : "Open issues");
    const seedKey = `${title}|${rawItems.join("|")}|${lang}`;

    const repoHint = extractOwnerRepoHint(props.title, ...rawItems);
    const { data, repo, loading, error, refresh } = useLiveGitHubOverview(repoHint);

    const fallback = useCallback((): IssuesState => ({ filter: "all" }), []);
    const [model, commit] = useGitToolState("gh-issues", seedKey, field, readOnly, isIssuesState, fallback, rawItems.length === 0);
    const [openId, setOpenId] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [lastDemo, setLastDemo] = useState("");
    const [lastRepoUrl, setLastRepoUrl] = useState<string | null>(null);
    const composingRef = useRef(false);
    const roving = useRovingHighlight(".gt-tab");
    const rowsRoving = useRovingHighlight(".gis-row");

    const isLive = Boolean(data);
    const issues: readonly ViewIssue[] = data
      ? data.issues.map((it) => ({
          id: `gh-${it.number}`,
          number: it.number,
          title: it.title,
          labels: it.labels,
          author: it.author,
          updatedAt: fmtGhDate(it.updatedAt, lang),
          url: safeGhUrl(it.url),
          urgent: it.labels.some((l) => URGENT_RX.test(l)),
          note: `@${it.author}${it.labels.length ? ` · ${it.labels.join(", ")}` : ""}`,
        }))
      : buildDefaultIssues(rawItems, lang).map((it) => {
          const parsed = parseDemoIssue(it.title, it.num);
          return {
            id: it.id,
            number: parsed.num,
            title: parsed.title,
            labels: it.urgent ? ["urgent"] : [it.repo],
            author: "demo",
            updatedAt: "",
            url: null,
            urgent: it.urgent,
            note: it.note,
          };
        });

    const getRows = useCallback(
      () => Array.from(rowsRoving.containerRef.current?.querySelectorAll<HTMLElement>(".gis-row[data-flip-id]") ?? []),
      [rowsRoving.containerRef],
    );

    const setFilter = (f: IssuesState["filter"]) => {
      if (f === model.filter) return;
      flip(getRows, () => flushSync(() => commit({ filter: f })));
    };

    const onSignature = useCallback(() => {
      getRows().forEach((r, i) => {
        anim(r, [{ transform: "translateY(5px)", opacity: 0.6 }, { transform: "none", opacity: 1 }], { duration: 240, delay: i * 40, easing: EASE.settle });
      });
    }, [getRows]);

    const q = search.trim().toLowerCase();
    const visible = issues.filter((it) => {
      if (model.filter === "urgent" && !it.urgent) return false;
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        `#${it.number}`.includes(q) ||
        it.labels.some((l) => l.toLowerCase().includes(q)) ||
        it.author.toLowerCase().includes(q)
      );
    });

    const totalOpen = data ? data.openIssues : issues.length;
    const badgeTxt = fr ? `${totalOpen} ouverts` : `${totalOpen} open`;
    const repoUrl = safeGhUrl(data?.htmlUrl ? `${data.htmlUrl}/issues` : undefined);
    if (repoUrl && repoUrl !== lastRepoUrl) setLastRepoUrl(repoUrl);
    const demoLabel = loading ? (fr ? "Chargement GitHub…" : "Loading GitHub…") : (fr ? "Démo" : "Demo");
    if (!isLive && demoLabel !== lastDemo) setLastDemo(demoLabel);

    const onSearchChange = (next: string) => {
      if (composingRef.current) { setSearch(next); return; }
      flip(getRows, () => flushSync(() => setSearch(next)));
    };

    return (
      <OutilFrame
        toolId="gh-issues"
        title={fr ? "Porte-fiches Issues" : "GitHub Issues"}
        ink="amber"
        collapsedLabel={badgeTxt}
        selectedText={visible.map((i) => `#${i.number} ${i.title}`).join("\n") || badgeTxt}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-gh-issues">
          <div className="gt-top">
            <div className="flex flex-col min-w-0 flex-1">
              <h3 className="ttl truncate" data-ink="">{isLive && repo ? `${title} · ${repo}` : title}</h3>
              <PresenceBlock open={!isLive} innerClassName="pt-0.5">
                <span className="gtm-sub">{!isLive ? demoLabel : lastDemo}</span>
              </PresenceBlock>
            </div>
            <span className="gt-badge is-ink num" data-role="openBadge">
              <LiquidValue text={badgeTxt} />
            </span>
          </div>

          <div className="gdf-bar" data-sk="struct">
            <div className="gt-tabs forma-roving-host" {...rovingHostProps(roving)}>
              <RovingPill style={roving.pillStyle} />
              {(["all", "urgent"] as const).map((f) => (
                <button key={f} type="button" className="gt-tab" aria-pressed={model.filter === f} onClick={() => setFilter(f)}>
                  {f === "all" ? (fr ? "Tous" : "All") : "Urgent"}
                </button>
              ))}
            </div>
            <div className="gt-line-wrap">
              <input
                type="text"
                className="gt-line-in gis-search-in"
                value={search}
                onCompositionStart={() => { composingRef.current = true; }}
                onCompositionEnd={(e) => { composingRef.current = false; onSearchChange(e.currentTarget.value); }}
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
                placeholder={fr ? "Filtrer par label ou mot-clé…" : "Filter by label or keyword…"}
                aria-label={fr ? "Filtrer les issues" : "Filter issues"}
              />
            </div>
          </div>

          <div>
            <SmoothHeight swapKey={`${model.filter}-${visible.length === 0 ? "empty" : "list"}`}>
              <div className="gis-list forma-roving-host max-h-[240px] overflow-y-auto" data-ink="" {...rovingHostProps(rowsRoving)}>
                <RovingPill style={rowsRoving.pillStyle} />
                <PresenceBlock open={visible.length === 0}>
                  <div className="gcm-empty">
                    {isLive && issues.length === 0
                      ? (fr ? `Aucune issue ouverte sur ${repo || "ce dépôt"}.` : `No open issues on ${repo || "this repository"}.`)
                      : (fr ? "Aucun ticket dans cette vue." : "No issues in this view.")}
                  </div>
                </PresenceBlock>
                {visible.slice(0, 12).map((it) => (
                  <div key={it.id} className="gis-row" data-flip-id={it.id} data-open={openId === it.id ? "true" : undefined}>
                    <div className="gis-main">
                      <button type="button" className="gis-btn" aria-expanded={openId === it.id} onClick={() => setOpenId((cur) => (cur === it.id ? null : it.id))}>
                        <span className="num text-[var(--fg-muted)] mr-1.5 shrink-0">#{it.number}</span>
                        <span className="truncate">{it.title}</span>
                      </button>
                      <div className="flex items-center gap-1.5">
                        {it.labels[0] ? (
                          <span className={`gt-badge gis-tag${it.urgent ? " is-err" : ""}`}>{it.labels[0]}</span>
                        ) : null}
                        {it.url ? (
                          <a
                            href={it.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="icon-btn no-underline"
                            aria-label={fr ? `Ouvrir #${it.number} sur GitHub` : `Open #${it.number} on GitHub`}
                            title={fr ? "Ouvrir sur GitHub ↗" : "Open on GitHub ↗"}
                          >
                            ↗
                          </a>
                        ) : null}
                      </div>
                    </div>
                    <div className="gis-det">
                      <div>
                        <div className="gis-det-txt">
                          {it.note}{it.updatedAt ? ` · ${it.updatedAt}` : ""}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </SmoothHeight>
            <GitErrorNotice error={error} />
          </div>

          <div className="gpr-foot">
            <button type="button" className="chip" disabled={loading} aria-busy={loading} onClick={refresh}>
              {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
            </button>
            <PresenceSlotX open={Boolean(repoUrl)}>
              <a href={repoUrl ?? lastRepoUrl ?? "#"} target="_blank" rel="noopener noreferrer" className="chip no-underline">
                {fr ? "Issues sur GitHub ↗" : "Issues on GitHub ↗"}
              </a>
            </PresenceSlotX>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
