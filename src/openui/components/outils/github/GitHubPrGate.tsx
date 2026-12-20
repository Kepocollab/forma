/* G06 · GitHubPrGate — Guichet de Pull Request réel (lecture seule + liste de relecture locale). */
import { useCallback, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import "@/styles/outils-github.css";
import { OutilFrame, anim, clamp, EASE } from "../cadre";
import { GitErrorNotice, PresenceBlock, PresenceSlotX, rovingHostProps } from "../git/gitMotionParts";
import { useGitToolState } from "../git/gitShared";
import {
  buildDefaultPrNotes,
  extractOwnerRepoHint,
  fmtGhDate,
  safeGhUrl,
  useLiveGitHubOverview,
  type PrReviewNote,
} from "./githubShared";

const schema = z.object({
  title: z.string().default("PR #14 · Étude de cas Lumen"),
  route: z.string().default("etude-lumen → main"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

interface PrState {
  readonly selectedIdx?: number;
  readonly notes: readonly PrReviewNote[];
}

const isPrState = (v: unknown): v is PrState =>
  Boolean(v && typeof v === "object" && Array.isArray((v as PrState).notes));

export const GitHubPrGate = defineComponent({
  name: "GitHubPrGate",
  description:
    'Read-only GitHub Pull Request readiness desk (live open PRs, CI status, direct GitHub link, and local review prep notes). Pass title, route ("owner/repo" or "branch -> main"), reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const demoTitle = props.title.trim() || (fr ? "PR #14 · Étude de cas Lumen" : "PR #14 · Lumen case study");
    const demoRoute = props.route.trim() || "etude-lumen → main";
    const seedKey = `${demoTitle}|${demoRoute}|${lang}`;

    const repoHint = extractOwnerRepoHint(props.route, props.title);
    const { data, repo, loading, error, refresh } = useLiveGitHubOverview(repoHint);

    const fallback = useCallback((): PrState => ({ selectedIdx: 0, notes: buildDefaultPrNotes(lang) }), [lang]);
    const [model, commit] = useGitToolState("gh-pr", seedKey, field, readOnly, isPrState, fallback, true);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const prRoving = useRovingHighlight(".gt-tab");
    const notesRoving = useRovingHighlight(".gpr-note");
    const [lastUrl, setLastUrl] = useState<string | null>(null);
    const [lastDemo, setLastDemo] = useState("");

    const isLive = Boolean(data);
    const pulls = data?.pulls ?? [];
    const activeIdx = pulls.length > 0 ? clamp(model.selectedIdx ?? 0, 0, pulls.length - 1) : 0;
    const activePr = pulls[activeIdx] ?? null;

    const checks = data?.checks ?? [];
    const passCount = checks.filter((c) => c.conclusion === "success" || c.conclusion === "neutral").length;
    const failCount = checks.filter((c) => c.conclusion === "failure" || c.conclusion === "timed_out").length;
    const checksText = !isLive
      ? (fr ? "Simulées" : "Sample")
      : checks.length === 0
        ? (fr ? "Aucun check récent" : "No recent checks")
        : failCount > 0
          ? `${failCount} ${fr ? "échec" : "failing"} · ${checks.length}`
          : `${passCount} / ${checks.length} OK`;

    const doneN = model.notes.filter((n) => n.done).length;
    const ready = doneN === model.notes.length;
    const reviewTxt = ready
      ? (fr ? `Prête (${doneN}/${model.notes.length})` : `Ready (${doneN}/${model.notes.length})`)
      : (fr ? `${doneN} / ${model.notes.length} cochées` : `${doneN} / ${model.notes.length} checked`);

    const toggleNote = (id: string) => {
      if (readOnly) return;
      commit({ ...model, notes: model.notes.map((n) => (n.id === id ? { ...n, done: !n.done } : n)) });
    };

    const onSignature = useCallback(() => {
      rootRef.current?.querySelectorAll<HTMLElement>(".gpr-gate").forEach((g, i) => {
        anim(g, [{ transform: "translateY(5px)", opacity: 0.55 }, { transform: "none", opacity: 1 }], { duration: 250, delay: i * 50, easing: EASE.settle });
      });
    }, []);

    const headerTitle = isLive
      ? activePr
        ? `#${activePr.number} · ${activePr.title}`
        : repo || (fr ? "Pull requests" : "Pull requests")
      : demoTitle;
    const routeBadge = isLive
      ? activePr
        ? `${activePr.head} → ${activePr.base}`
        : `${data?.defaultBranch ?? "main"}`
      : demoRoute;
    const prUrl = activePr ? safeGhUrl(activePr.url) : safeGhUrl(data?.htmlUrl);
    if (prUrl && prUrl !== lastUrl) setLastUrl(prUrl);
    const demoLabel = loading ? (fr ? "Chargement GitHub…" : "Loading GitHub…") : (fr ? "Démo" : "Demo");
    if (!isLive && demoLabel !== lastDemo) setLastDemo(demoLabel);
    const updatedStr = activePr ? fmtGhDate(activePr.updatedAt, lang) : "";
    const showPrTabs = isLive && pulls.length > 1;
    const isEmptyLive = isLive && pulls.length === 0;

    return (
      <OutilFrame
        toolId="gh-pr"
        title={fr ? "Guichet de PR" : "Pull Request Gate"}
        ink="forest"
        collapsedLabel={`${headerTitle} · ${reviewTxt}`}
        selectedText={`${headerTitle} (${routeBadge}) · ${reviewTxt}`}
        onSignature={onSignature}
      >
        <div ref={rootRef} {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-gh-pr">
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <h3 className="ttl min-w-0 flex-1 leading-snug" data-ink="" title={headerTitle} style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {headerTitle}
              </h3>
            </div>
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center min-w-0 flex-1">
                <PresenceSlotX open={!isLive}>
                  <span className="gtm-sub truncate">{!isLive ? demoLabel : lastDemo}</span>
                </PresenceSlotX>
                <PresenceSlotX open={isLive && Boolean(activePr)}>
                  <span className="text-[12px] text-[var(--fg-muted)] truncate">
                    {activePr ? `@${activePr.author}${updatedStr ? ` · ${updatedStr}` : ""}${repo ? ` · ${repo}` : ""}` : ""}
                  </span>
                </PresenceSlotX>
              </div>
              <span className="gt-badge is-ink num max-w-[54%] truncate" title={routeBadge}>{routeBadge}</span>
            </div>
            <PresenceBlock open={showPrTabs} innerClassName="pt-2.5">
              <div className="gt-tabs forma-roving-host" {...rovingHostProps(prRoving)}>
                <RovingPill style={prRoving.pillStyle} />
                {pulls.slice(0, 6).map((p, i) => (
                  <button
                    key={p.number}
                    type="button"
                    className="gt-tab num"
                    aria-pressed={i === activeIdx}
                    onClick={() => commit({ ...model, selectedIdx: i })}
                  >
                    #{p.number}
                  </button>
                ))}
              </div>
            </PresenceBlock>
          </div>

          <div>
            <PresenceBlock open={isEmptyLive}>
              <div className="gcm-empty" data-sk="struct">
                {fr ? `Aucune PR ouverte sur ${repo || "ce dépôt"}` : `No open PRs on ${repo || "this repository"}`}
              </div>
            </PresenceBlock>
            <PresenceBlock open={!isEmptyLive}>
              <div className="gpr-gates">
                <div className="gpr-gate" data-sk="struct">
                  <span className="sec">{fr ? "Tests auto" : "Checks"}</span>
                  <span className={`gpr-val num${failCount > 0 ? " is-wait" : ""}`}>
                    <LiquidValue text={checksText} />
                  </span>
                </div>
                <div className="gpr-gate" data-sk="struct">
                  <span className="sec">{fr ? "Statut" : "Status"}</span>
                  <span className={`gpr-val${activePr?.draft ? " is-wait" : ""}`}>
                    {activePr?.draft ? (fr ? "Brouillon" : "Draft") : (fr ? "Ouverte" : "Open")}
                  </span>
                </div>
                <div className="gpr-gate" data-sk="struct">
                  <span className="sec">{fr ? "Relecture locale" : "Local prep"}</span>
                  <span className={`gpr-val num${ready ? "" : " is-wait"}`} data-role="reviewVal">
                    <LiquidValue text={reviewTxt} />
                  </span>
                </div>
              </div>
            </PresenceBlock>
          </div>

          <div>
            <PresenceBlock open={!isLive}>
              <div className="gpr-notes forma-roving-host" data-ink="" {...rovingHostProps(notesRoving)}>
                <RovingPill style={notesRoving.pillStyle} />
                {model.notes.map((n) => (
                  <div key={n.id} className={`gpr-note${n.done ? " is-done" : ""}`}>
                    <div className="gpr-note-txt">
                      <span className="gpr-who">{n.who}</span>
                      <span className="gpr-msg"><span className="gt-strike">{n.msg}</span></span>
                    </div>
                    <button type="button" className="chip gpr-check-btn" aria-pressed={n.done} onClick={() => toggleNote(n.id)}>
                      {n.done ? (fr ? "Fait" : "Done") : (fr ? "Cocher" : "Check")}
                    </button>
                  </div>
                ))}
              </div>
            </PresenceBlock>
            <PresenceBlock open={isLive && checks.length > 0}>
              <div className="gpr-notes" data-ink="">
                {checks.slice(0, 3).map((chk, idx) => (
                  <div key={`${chk.name}-${idx}`} className="gpr-note">
                    <div className="gpr-note-txt">
                      <span className="gpr-who">{chk.name}</span>
                      <span className="gpr-msg">{chk.conclusion || chk.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            </PresenceBlock>
            <GitErrorNotice error={error} />
          </div>

          <div className="gpr-foot">
            <button type="button" className="chip" disabled={loading} aria-busy={loading} onClick={refresh}>
              {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
            </button>
            <PresenceSlotX open={Boolean(prUrl)}>
              <a href={prUrl ?? lastUrl ?? "#"} target="_blank" rel="noopener noreferrer" className="btn-primary no-underline">
                {fr ? "Ouvrir sur GitHub ↗" : "Open on GitHub ↗"}
              </a>
            </PresenceSlotX>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
